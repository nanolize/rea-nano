import { z } from "zod";

export const SHA256_PATTERN = /^[a-f0-9]{64}$/u;

export const digestSchema = z.string().regex(SHA256_PATTERN);

/** `<prefix>_<64 lowercase hex>`: an identifier that only validates in its own family. */
export function prefixedDigestSchema(prefix: string): z.ZodString {
  const pattern = new RegExp(`^${prefix}_[a-f0-9]{64}$`, "u");
  return z
    .string()
    .regex(pattern, `Expected a ${prefix}_ prefixed lowercase sha256 digest`);
}

export function isDigest(value: unknown): value is string {
  return typeof value === "string" && SHA256_PATTERN.test(value);
}
