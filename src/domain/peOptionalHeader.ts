import { BinaryReader, bufferView } from "./binaryContainer.js";
import { err, ok, type Result } from "./result.js";

/** The loader reads at most 16 directories, whatever NumberOfRvaAndSizes says. */
const MAX_DATA_DIRECTORIES = 16;
const SIZE_OF_HEADERS_OFFSET = 60;

/** One data-directory entry as stored. */
export interface PeDataDirectory {
  readonly address: number;
  readonly size: number;
  /** Byte offset of the entry within the optional header. */
  readonly offset: number;
}

export interface PeOptionalHeaderIdentity {
  readonly magic: 0x10b | 0x20b;
  readonly bits: 32 | 64;
  readonly format: "pe32" | "pe32-plus";
}

export interface PeOptionalHeaderFixedFields extends PeOptionalHeaderIdentity {
  readonly imageBase: bigint;
  readonly sectionAlignment: number;
  readonly fileAlignment: number;
  readonly sizeOfImage: number;
  readonly sizeOfHeaders: number;
  /** Null when the supplied header ends before this word (offset 70). */
  readonly dllCharacteristics: number | null;
  readonly directoryOffset: number;
  readonly directoryCountOffset: number;
}

export interface PeOptionalHeaderStructure extends PeOptionalHeaderFixedFields {
  readonly dllCharacteristics: number;
  /** NumberOfRvaAndSizes capped at 16: the directories the loader reads. */
  readonly directoryCount: number;
  /** NumberOfRvaAndSizes as stored. */
  readonly declaredDirectoryCount: number;
  readonly dataDirectories: readonly PeDataDirectory[];
}

export interface PeOptionalHeaderFailure {
  readonly kind: "malformed" | "unsupported";
  readonly reason:
    | "truncated-magic"
    | "unsupported-magic"
    | "truncated-fixed-fields"
    | "truncated-directory-table";
  readonly message: string;
}

const malformed = (
  reason: Exclude<PeOptionalHeaderFailure["reason"], "unsupported-magic">,
  message = "truncated PE optional header",
): Result<never, PeOptionalHeaderFailure> =>
  err({ kind: "malformed", reason, message });

const readIdentity = (
  reader: BinaryReader,
): Result<PeOptionalHeaderIdentity, PeOptionalHeaderFailure> => {
  if (reader.bytes.length < 2) return malformed("truncated-magic");
  const magic = reader.u16(0);
  return magic === 0x10b
    ? ok({ magic, bits: 32, format: "pe32" })
    : magic === 0x20b
      ? ok({ magic, bits: 64, format: "pe32-plus" })
      : err({
          kind: "unsupported",
          reason: "unsupported-magic",
          message: "Only PE32 and PE32+ image optional headers are supported",
        });
};

const readFixedFields = (
  reader: BinaryReader,
): Result<PeOptionalHeaderFixedFields, PeOptionalHeaderFailure> => {
  const identity = readIdentity(reader);
  if (!identity.ok) return identity;
  // A header that ends with SizeOfHeaders is enough for the mapping fields.
  if (reader.bytes.length < SIZE_OF_HEADERS_OFFSET + 4)
    return malformed("truncated-fixed-fields");
  const { bits } = identity.value;
  const directoryOffset = bits === 64 ? 112 : 96;
  return ok({
    ...identity.value,
    imageBase: reader.word(bits === 64 ? 24 : 28, bits),
    sectionAlignment: reader.u32(32),
    fileAlignment: reader.u32(36),
    sizeOfImage: reader.u32(56),
    sizeOfHeaders: reader.u32(SIZE_OF_HEADERS_OFFSET),
    dllCharacteristics: reader.bytes.length >= 72 ? reader.u16(70) : null,
    directoryOffset,
    directoryCountOffset: directoryOffset - 4,
  });
};

const optionalHeaderReader = (bytes: Uint8Array): BinaryReader =>
  new BinaryReader(bufferView(bytes), true, "pe");

/** The format the magic names; no other field is required. */
export const readPeOptionalHeaderIdentity = (
  bytes: Uint8Array,
): Result<PeOptionalHeaderIdentity, PeOptionalHeaderFailure> =>
  readIdentity(optionalHeaderReader(bytes));

/** The mapping fields; neither a directory count nor a table is required. */
export const readPeOptionalHeaderFixedFields = (
  bytes: Uint8Array,
): Result<PeOptionalHeaderFixedFields, PeOptionalHeaderFailure> =>
  readFixedFields(optionalHeaderReader(bytes));

/**
 * The fixed fields and the directories the loader reads. Neither the machine
 * nor a directory address is admitted, and bytes supplied past
 * SizeOfOptionalHeader are read as the same fixed layout.
 */
export const readPeOptionalHeaderStructure = (
  bytes: Uint8Array,
): Result<PeOptionalHeaderStructure, PeOptionalHeaderFailure> => {
  const reader = optionalHeaderReader(bytes);
  const fixed = readFixedFields(reader);
  if (!fixed.ok) return fixed;
  const { directoryOffset, directoryCountOffset } = fixed.value;
  if (bytes.byteLength < directoryOffset)
    return malformed("truncated-fixed-fields");
  const declaredDirectoryCount = reader.u32(directoryCountOffset);
  const directoryCount = Math.min(declaredDirectoryCount, MAX_DATA_DIRECTORIES);
  if (directoryCount > Math.floor((bytes.byteLength - directoryOffset) / 8))
    return malformed(
      "truncated-directory-table",
      "truncated PE data-directory table",
    );
  return ok({
    ...fixed.value,
    // The table starts at byte 96 or later, so this word is present.
    dllCharacteristics: reader.u16(70),
    directoryCount,
    declaredDirectoryCount,
    dataDirectories: Array.from({ length: directoryCount }, (_, index) => {
      const offset = directoryOffset + index * 8;
      return {
        address: reader.u32(offset),
        size: reader.u32(offset + 4),
        offset,
      };
    }),
  });
};
