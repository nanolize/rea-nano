import { z } from "zod";

import { sha256Hex } from "../kernel/sha256Hex.js";

const utf8Facts = (text: string) => ({
  sha256: sha256Hex(text),
  bytes: Buffer.byteLength(text),
});

/** Text with its UTF-8 byte count and digest, both checked against the text. */
export const webTextArtifactSchema = z
  .object({
    sha256: z.string().regex(/^[a-f0-9]{64}$/u),
    bytes: z.int().min(0),
    media_type: z.string().min(1),
    charset: z.literal("utf-8"),
    text: z.string(),
  })
  .superRefine((artifact, context) => {
    const facts = utf8Facts(artifact.text);
    for (const [member, message] of [
      ["bytes", "Byte count mismatch"],
      ["sha256", "Digest mismatch"],
    ] as const)
      if (artifact[member] !== facts[member])
        context.addIssue({ code: "custom", path: [member], message });
  });

export const createWebTextArtifact = (
  text: string,
  mediaType: string,
): z.infer<typeof webTextArtifactSchema> => ({
  ...utf8Facts(text),
  media_type: mediaType,
  charset: "utf-8",
  text,
});
