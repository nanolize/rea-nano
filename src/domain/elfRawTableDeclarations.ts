import { BinaryReader, bufferView } from "./binaryContainer.js";
import { elfFixedHeaderWidth } from "./elfFixedHeader.js";
import { err, ok } from "./result.js";

/**
 * Program and section table words of the fixed header as stored: extended
 * numbering is not resolved and no file range is admitted.
 */
export const readElfRawTableDeclarations = (
  bytes: Uint8Array,
  {
    elfClass,
    byteOrder,
  }: { readonly elfClass: 32 | 64; readonly byteOrder: "little" | "big" },
) => {
  if (bytes.byteLength < elfFixedHeaderWidth(elfClass))
    return err({
      kind: "malformed" as const,
      message: "ELF table declarations are truncated",
    });
  const reader = new BinaryReader(
    bufferView(bytes),
    byteOrder === "little",
    "elf",
  );
  // The 64-bit header's two table offsets are 4 bytes wider each.
  const shift = elfClass === 64 ? 12 : 0;
  return ok({
    programs: {
      offset: reader.word(elfClass === 64 ? 32 : 28, elfClass),
      width: reader.u16(42 + shift),
      count: reader.u16(44 + shift),
    },
    sections: {
      offset: reader.word(elfClass === 64 ? 40 : 32, elfClass),
      width: reader.u16(46 + shift),
      count: reader.u16(48 + shift),
      namesIndex: reader.u16(50 + shift),
    },
  });
};
