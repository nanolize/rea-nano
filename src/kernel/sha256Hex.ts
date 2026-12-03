import { createHash } from "node:crypto";

/** Lowercase hex SHA-256; a string is hashed as UTF-8 unless `encoding` is given. */
export function sha256Hex(
  data: string | NodeJS.ArrayBufferView,
  encoding?: BufferEncoding,
): string {
  const hash = createHash("sha256");
  if (typeof data === "string" && encoding !== undefined)
    hash.update(data, encoding);
  else hash.update(data);
  return hash.digest("hex");
}
