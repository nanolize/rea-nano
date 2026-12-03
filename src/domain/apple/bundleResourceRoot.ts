import { z } from "zod";

const path = z.string().min(1);

export const bundleResourceRootSchema = z.strictObject({
  caller_path: path,
  canonical_path: path,
  info_plist_path: path,
  layout: z.enum([
    "contents",
    "root",
    "versioned-framework",
    "flattened-framework",
  ]),
  /** Null: resource-root discovery opened and hashed no executable. */
  executable_sha256: z
    .string()
    .regex(/^[a-f0-9]{64}$/u)
    .nullable(),
});
