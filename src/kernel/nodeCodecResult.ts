const member = (value: unknown, key: string): unknown =>
  typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)[key]
    : undefined;

/** Reads the result of a Node codec called with `info: true`. */
export function nodeCodecResult(value: unknown): {
  readonly buffer: Buffer;
  readonly consumedBytes: number;
} {
  const buffer = member(value, "buffer");
  const consumedBytes = member(member(value, "engine"), "bytesWritten");
  if (!Buffer.isBuffer(buffer) || typeof consumedBytes !== "number")
    throw new Error(
      "Built-in decoder omitted its buffer or consumed-input accounting",
    );
  return { buffer, consumedBytes };
}
