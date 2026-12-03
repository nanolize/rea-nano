import { z } from "zod";

import { sha256Hex } from "../kernel/sha256Hex.js";
import type { BinaryTarget } from "./binaryTargetTypes.js";
import { canonicalJsonSerializer } from "./canonicalDigest.js";
import { digestSchema } from "./digests.js";
import {
  DIRECTORY_TREE_DIGEST_ALGORITHM,
  DIRECTORY_TREE_DIGEST_VERSION,
} from "./directoryTreeDigest.js";
import {
  rawBinaryEntryPointSchema,
  rawLoadIdentity,
  rawLoadIdentitySchema,
} from "./rawBinary.js";

const uint32 = z.number().int().min(0).max(0xffff_ffff);
const safeIntegerFrom = (minimum: number) =>
  z.number().int().min(minimum).max(Number.MAX_SAFE_INTEGER);
const text = z.string().min(1);

/** What an analysis selected inside a file's bytes, as persisted. */
export const fileTargetSelectionSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("entry-point"),
    entry_point: rawBinaryEntryPointSchema,
    // Only a raw load that is not legacy-equivalent carries its load identity.
    raw_load: rawLoadIdentitySchema.exactOptional(),
  }),
  z.strictObject({
    kind: z.literal("esp-flash"),
    flash_offset: uint32.nullable(),
    partition_table_offset: uint32.nullable(),
  }),
  z.strictObject({
    kind: z.literal("universal-slice"),
    offset: safeIntegerFrom(0),
    size: safeIntegerFrom(1),
    // Null when admission did not supply the validated FAT table.
    cpu_type: uint32.nullable(),
    cpu_subtype: uint32.nullable(),
  }),
]);

/** The same bytes under two selections are two targets. */
export type FileTargetSelection = z.infer<typeof fileTargetSelectionSchema>;

/**
 * A hashed local file without its path. The persistence format embedding the
 * identity validates format and architecture.
 */
export const fileTargetIdentitySchema = z.strictObject({
  kind: z.literal("file"),
  sha256: digestSchema,
  format: text,
  architecture: text.nullable(),
  selection: fileTargetSelectionSchema.nullable(),
});

export interface FileTargetIdentity {
  readonly kind: "file";
  readonly sha256: string;
  readonly format: string;
  readonly architecture: string | null;
  readonly selection: FileTargetSelection | null;
}

/**
 * A local directory without its path, named by the complete root digest of
 * its tree under one algorithm and version. A partial walk has no identity.
 */
export const directoryTargetIdentitySchema = z.strictObject({
  kind: z.literal("directory"),
  algorithm: z.literal(DIRECTORY_TREE_DIGEST_ALGORITHM),
  version: z.literal(DIRECTORY_TREE_DIGEST_VERSION),
  sha256: digestSchema,
});

export interface DirectoryTargetIdentity {
  readonly kind: "directory";
  readonly algorithm: typeof DIRECTORY_TREE_DIGEST_ALGORITHM;
  readonly version: typeof DIRECTORY_TREE_DIGEST_VERSION;
  readonly sha256: string;
}

export const unknownTargetIdentitySchema = z.strictObject({
  kind: z.literal("unknown"),
  reason: z.enum([
    "derived-from-linked-evidence",
    "not-observed",
    "unsupported-subject",
    "withheld-by-caller",
  ]),
});

export interface UnknownTargetIdentity {
  readonly kind: "unknown";
  readonly reason: z.infer<typeof unknownTargetIdentitySchema>["reason"];
}

export const unknownTarget = (
  reason: UnknownTargetIdentity["reason"],
): UnknownTargetIdentity => ({ kind: "unknown", reason });

/**
 * A live document's URL and origin. Userinfo is a transport credential, so a
 * URL that carries it is refused.
 */
export const urlTargetIdentitySchema = z
  .strictObject({
    kind: z.literal("url"),
    url: text,
    origin: text.nullable(),
  })
  .superRefine(({ url, origin }, context) => {
    const refuse = (path: "url" | "origin", message: string): void => {
      context.addIssue({ code: "custom", path: [path], message });
    };
    const parsed = URL.parse(url);
    if (parsed === null) {
      refuse("url", "A URL target identity must be a parseable URL");
      return;
    }
    if (parsed.username !== "" || parsed.password !== "")
      refuse("url", "A URL target identity must not carry userinfo");
    // An opaque origin serializes to "null".
    if ((parsed.origin === "null" ? null : parsed.origin) !== origin)
      refuse(
        "origin",
        "A URL target identity's origin must be its URL's origin",
      );
  });

export interface UrlTargetIdentity {
  readonly kind: "url";
  readonly url: string;
  readonly origin: string | null;
}

/**
 * A live process. A PID is reused after exit, so the start identity read for
 * it is required.
 */
const processTargetIdentitySchema = z.strictObject({
  kind: z.literal("process"),
  pid: z.int().positive(),
  start_time: text,
  // Null when the executable could not be read stably across launch.
  executable_sha256: digestSchema.nullable(),
});

interface ProcessTargetIdentity {
  readonly kind: "process";
  readonly pid: number;
  /** Opaque platform value, compared only for equality. */
  readonly start_time: string;
  readonly executable_sha256: string | null;
}

/**
 * A debugger session REA minted, bound for good to its launch file as hashed
 * at session start, or to an unknown target when REA did not observe one.
 */
export const sessionTargetIdentitySchema = z.strictObject({
  kind: z.literal("session"),
  session_kind: z.enum(["rizin", "gdb"]),
  id: text,
  target: z.discriminatedUnion("kind", [
    fileTargetIdentitySchema,
    unknownTargetIdentitySchema,
  ]),
});

interface SessionTargetIdentity {
  readonly kind: "session";
  readonly session_kind: z.infer<
    typeof sessionTargetIdentitySchema
  >["session_kind"];
  readonly id: string;
  readonly target: FileTargetIdentity | UnknownTargetIdentity;
}

export type TargetIdentity =
  | FileTargetIdentity
  | DirectoryTargetIdentity
  | UrlTargetIdentity
  | ProcessTargetIdentity
  | SessionTargetIdentity
  | UnknownTargetIdentity;

/** An identity that names no local path. */
export type NonFileTargetIdentity = Exclude<
  TargetIdentity,
  FileTargetIdentity | DirectoryTargetIdentity
>;

/** The pathless identities that nest no target; a session nests one. */
export const nonFileTargetIdentitySchema = z.discriminatedUnion("kind", [
  unknownTargetIdentitySchema,
  urlTargetIdentitySchema,
  processTargetIdentitySchema,
]);

const selectionOf = (target: BinaryTarget): FileTargetSelection | null => {
  switch (target.format) {
    case "raw-binary": {
      const load = rawLoadIdentity(target.rawLoad);
      return {
        kind: "entry-point",
        entry_point: target.rawLoad.entryPoint,
        ...(load === undefined ? {} : { raw_load: load }),
      };
    }
    case "gamecube-dol":
      return { kind: "entry-point", entry_point: target.entryPoint };
    case "esp-flash-image":
      return {
        kind: "esp-flash",
        flash_offset: target.espFlash.flashOffset,
        partition_table_offset: target.espFlash.partitionTableOffset,
      };
    case "mach-o-universal": {
      const { offset, size } = target.universalSlice;
      const declared = target.universalSlices?.find(
        (slice) => slice.offset === offset && slice.size === size,
      );
      return {
        kind: "universal-slice",
        offset,
        size,
        cpu_type: declared?.cpuType ?? null,
        cpu_subtype: declared?.cpuSubtype ?? null,
      };
    }
    default:
      return null;
  }
};

export const binaryTargetIdentity = (
  target: BinaryTarget,
): FileTargetIdentity => ({
  kind: "file",
  sha256: target.sha256,
  format: target.format,
  architecture: target.architecture ?? null,
  selection: selectionOf(target),
});

const serializeIdentity = canonicalJsonSerializer(
  "RFC 8785 canonicalization rejected a target identity",
);

/** `target_` and the SHA-256 of the identity's RFC 8785 canonical JSON. */
export const targetIdentityKey = (identity: TargetIdentity): string =>
  `target_${sha256Hex(serializeIdentity(identity))}`;

export const sameTargetIdentity = (
  left: TargetIdentity,
  right: TargetIdentity,
): boolean => targetIdentityKey(left) === targetIdentityKey(right);
