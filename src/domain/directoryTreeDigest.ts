import { createHash } from "node:crypto";
import { z } from "zod";

import { digestSchema } from "./digests.js";

/*
 * Version 1 is the SHA-256 of one byte serialization of every member below
 * the root (the root has no record):
 *
 *   "rea-directory-tree" NUL  u32be(version)  u64be(record count)  record*
 *   record = u8(kind tag)  field(path)  kind-specific fields
 *   field(bytes) = u64be(byte length)  bytes
 *
 * `path` is relative to the root, the exact name bytes joined by "/", never
 * Unicode-normalized. A file adds its 32 raw content digest bytes, a symlink
 * adds field(target bytes), every other kind adds nothing. Records are sorted
 * by path bytes.
 */
export const DIRECTORY_TREE_DIGEST_ALGORITHM = "rea-directory-tree";
export const DIRECTORY_TREE_DIGEST_VERSION = 1;

const KIND_TAGS = {
  file: 1,
  directory: 2,
  symlink: 3,
  fifo: 4,
  socket: 5,
  "block-device": 6,
  "character-device": 7,
} as const;

export type DirectoryTreeMemberKind = keyof typeof KIND_TAGS;

export type DirectoryTreeRecord =
  | { readonly kind: "file"; readonly path: string; readonly sha256: string }
  | {
      readonly kind: "symlink";
      readonly path: string;
      /** The stored target bytes, hex-encoded. */
      readonly targetHex: string;
    }
  | {
      readonly kind: Exclude<DirectoryTreeMemberKind, "file" | "symlink">;
      readonly path: string;
    };

const algorithmFields = {
  algorithm: z.literal(DIRECTORY_TREE_DIGEST_ALGORITHM),
  version: z.literal(DIRECTORY_TREE_DIGEST_VERSION),
};

/** Only a walk that examined every member has a digest; a partial one names why. */
export const directoryRootDigestSchema = z.discriminatedUnion("status", [
  z.strictObject({
    ...algorithmFields,
    status: z.literal("complete"),
    sha256: digestSchema,
    member_count: z.int().min(0).max(Number.MAX_SAFE_INTEGER),
  }),
  z.strictObject({
    ...algorithmFields,
    status: z.literal("partial"),
    limitations: z.array(z.string().min(1)).min(1),
  }),
]);

export type DirectoryRootDigest = z.infer<typeof directoryRootDigestSchema>;

function u64(value: number): Buffer {
  const bytes = Buffer.alloc(8);
  bytes.writeBigUInt64BE(BigInt(value));
  return bytes;
}

const field = (bytes: Buffer): Buffer[] => [u64(bytes.length), bytes];

function pathBytes(path: string): Buffer {
  const bytes = Buffer.from(path, "utf8");
  const exact =
    // A lone surrogate does not survive UTF-8, so it would be encoded lossily.
    bytes.toString("utf8") === path &&
    !path.includes("\0") &&
    path.split("/").every((name) => name !== "" && name !== "." && name !== "..");
  if (!exact)
    throw new TypeError(
      `Directory tree member path is not an exact relative path: ${JSON.stringify(path)}`,
    );
  return bytes;
}

function kindFields(record: DirectoryTreeRecord): Buffer[] {
  if (record.kind === "file") {
    if (!/^[a-f0-9]{64}$/u.test(record.sha256))
      throw new TypeError("Directory tree file digest is not a SHA-256");
    return [Buffer.from(record.sha256, "hex")];
  }
  if (record.kind === "symlink") {
    if (!/^(?:[a-f0-9]{2})*$/u.test(record.targetHex))
      throw new TypeError("Directory tree symlink target is not hex");
    return field(Buffer.from(record.targetHex, "hex"));
  }
  return [];
}

/** Hashes a complete member set; input order does not matter. */
export function directoryTreeDigest(
  records: readonly DirectoryTreeRecord[],
): string {
  const encoded = records.map((record) => {
    const path = pathBytes(record.path);
    const bytes = Buffer.concat([
      Buffer.of(KIND_TAGS[record.kind]),
      ...field(path),
      ...kindFields(record),
    ]);
    return { path, bytes };
  });
  encoded.sort(
    (left, right) =>
      left.path.compare(right.path) || left.bytes.compare(right.bytes),
  );
  const version = Buffer.alloc(4);
  version.writeUInt32BE(DIRECTORY_TREE_DIGEST_VERSION);
  const hash = createHash("sha256")
    .update(Buffer.from(`${DIRECTORY_TREE_DIGEST_ALGORITHM}\0`, "utf8"))
    .update(version)
    .update(u64(encoded.length));
  for (const { bytes } of encoded) hash.update(bytes);
  return hash.digest("hex");
}

export class DirectoryTreeDigestBuilder {
  readonly #records: DirectoryTreeRecord[] = [];
  readonly #limitations = new Set<string>();

  add(record: DirectoryTreeRecord): void {
    this.#records.push(record);
  }

  /** Records why the walk did not examine every member. */
  incomplete(limitation: string): void {
    this.#limitations.add(limitation);
  }

  finish(): DirectoryRootDigest {
    const algorithm = {
      algorithm: DIRECTORY_TREE_DIGEST_ALGORITHM,
      version: DIRECTORY_TREE_DIGEST_VERSION,
    } as const;
    return this.#limitations.size > 0
      ? { ...algorithm, status: "partial", limitations: [...this.#limitations] }
      : {
          ...algorithm,
          status: "complete",
          sha256: directoryTreeDigest(this.#records),
          member_count: this.#records.length,
        };
  }
}
