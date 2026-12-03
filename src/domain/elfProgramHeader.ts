import { BinaryReader, bufferView } from "./binaryContainer.js";
import { err, ok } from "./result.js";

/** One ELF32 or ELF64 program header as declared; nothing is admitted. */
export const readElfProgramHeader = (
  bytes: Uint8Array,
  bits: 32 | 64,
  littleEndian: boolean,
) => {
  const wide = bits === 64;
  if (bytes.byteLength < (wide ? 56 : 32))
    return err({
      kind: "malformed" as const,
      message: "ELF program header is truncated",
    });
  const reader = new BinaryReader(bufferView(bytes), littleEndian, "elf");
  const word = (offset32: number, offset64: number): bigint =>
    reader.word(wide ? offset64 : offset32, bits);
  return ok({
    type: reader.u32(0),
    flags: reader.u32(wide ? 4 : 24),
    offset: word(4, 8),
    virtualAddress: word(8, 16),
    physicalAddress: word(12, 24),
    fileSize: word(16, 32),
    memorySize: word(20, 40),
    alignment: word(28, 48),
  });
};

/** Refuse a PT_LOAD whose file bytes exceed its memory or whose memory leaves the address space. */
export const admitElfLoadSegment = (
  segment: {
    readonly virtualAddress: bigint;
    readonly memorySize: bigint;
    readonly fileSize: bigint;
  },
  bits: 32 | 64,
) =>
  segment.fileSize > segment.memorySize ||
  segment.virtualAddress + segment.memorySize > 1n << BigInt(bits)
    ? err({
        kind: "malformed" as const,
        message: "ELF load segment sizes or addresses are invalid",
      })
    : ok(null);
