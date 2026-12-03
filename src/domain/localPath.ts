import { isAbsolute, relative, sep } from "node:path";
import { z } from "zod";

import { rejectUnpairedSurrogates } from "./stringPatterns.js";

/**
 * A string without NUL; empty and relative values pass. NUL is spelled `\x00`
 * because strict schema consumers reject the advertised `\0` and `\u0000`.
 */
export const nulFreeStringSchema = z
  .string()
  .regex(/^[^\x00]*$/u, "Local filesystem paths cannot contain NUL");

/** Nonempty, NUL-free and well-formed Unicode (the last enforced, not advertised). */
export const localPathStringSchema = rejectUnpairedSurrogates(
  nulFreeStringSchema.min(1),
  "Local filesystem paths must contain well-formed Unicode",
);

/**
 * Rooted, UNC or drive-qualified. It also admits every POSIX absolute path,
 * so it is the host-independent pattern to advertise. `\x5C` and `\x2F` are
 * backslash and slash, which `v` mode rejects unescaped in a class.
 */
export const windowsAbsolutePathPattern =
  /^(?:[\x5C\x2F]|[A-Za-z]:[\x5C\x2F])/u;

const NOT_ABSOLUTE = "must be an absolute local filesystem path";

/** Advertises the portable pattern; the running host's own rule is checked on top. */
export const absoluteLocalPathStringSchema = localPathStringSchema
  .regex(windowsAbsolutePathPattern, { message: NOT_ABSOLUTE, abort: true })
  .superRefine((value, context) => {
    if (isAbsolute(value)) return;
    context.addIssue({
      code: "invalid_format",
      format: "regex",
      message: NOT_ABSOLUTE,
      input: value,
    });
  });

/** Lexical containment on the host platform; symlinks must already be resolved. */
export function isPathWithinRoot(root: string, path: string): boolean {
  const fromRoot = relative(root, path);
  if (fromRoot === "") return true;
  const leavesRoot = fromRoot === ".." || fromRoot.startsWith(`..${sep}`);
  return !leavesRoot && !isAbsolute(fromRoot);
}
