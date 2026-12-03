import { z } from "zod";

import {
  BINARY_ARCHITECTURES,
  RAW_ONLY_ARCHITECTURES,
} from "./binaryTargetTypes.js";
import {
  BINARY_TARGET_FORMAT_KINDS,
  BINARY_TARGET_FORMATS,
  targetFormatsOfKind,
} from "./targetFormats.js";

const resolvedFormats = BINARY_TARGET_FORMATS.filter(
  (format) =>
    format !== "mach-o-universal" &&
    BINARY_TARGET_FORMAT_KINDS[format] !== "artifact",
);
const lateArchives = resolvedFormats.indexOf("intel-hex");

/**
 * The catalog keeps its historical order: artifact formats, universal Mach-O
 * and the Evidence-only values sit between the resolved formats that precede
 * intel-hex and the later ones.
 */
export const evidenceSubjectFormatSchema = z.enum([
  "hopper",
  ...resolvedFormats.slice(0, lateArchives),
  ...targetFormatsOfKind("artifact"),
  "directory",
  "file",
  "unknown",
  "mach-o-universal",
  "javascript-bundle",
  "entitlements",
  "pyinstaller",
  "node-sea",
  "dotnet-bundle",
  "bun-standalone",
  "deno-standalone",
  ...resolvedFormats.slice(lateArchives),
]);

const architecture = z.enum(BINARY_ARCHITECTURES);

/** The architectures each format may declare; header detection never yields a raw-only family. */
const declarations = {
  detected: {
    format: evidenceSubjectFormatSchema.exclude(["raw-binary", "gamecube-dol"]),
    architecture: architecture.exclude([...RAW_ONLY_ARCHITECTURES]).nullable(),
  },
  raw: {
    format: z.literal("raw-binary"),
    architecture: architecture.nullable(),
  },
  gamecube: {
    format: z.literal("gamecube-dol"),
    architecture: z.literal("powerpc"),
  },
};

/** Add the format and architecture declaration to a persistence envelope. */
export const withEvidenceSubjectDeclaration = <
  Shape extends z.ZodRawShape,
  Config extends z.core.$ZodObjectConfig,
>(
  base: z.ZodObject<Shape, Config>,
) =>
  z.discriminatedUnion("format", [
    base.extend(declarations.detected),
    base.extend(declarations.raw),
    base.extend(declarations.gamecube),
  ]);
