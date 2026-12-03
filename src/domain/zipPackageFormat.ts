import { BinaryReader } from "./binaryContainer.js";
import {
  ZIP_EOCD_BYTES,
  ZIP_MAX_COMMENT_BYTES,
  zipEndOfCentralDirectoryCandidates,
} from "./zipEndOfCentralDirectory.js";

/** The generic ZIP container and the application packages it carries. */
export const ZIP_PACKAGE_FORMATS = [
  "zip",
  "ipa",
  "apk",
  "msix",
  "appx",
  "hap",
  "hsp",
  "app-pack",
] as const;
export type ZipPackageFormat = (typeof ZIP_PACKAGE_FORMATS)[number];

const CENTRAL_HEADER_BYTES = 46;
const LOCAL_HEADER_BYTES = 30;
const SATURATED_32 = 0xffffffff;

/**
 * Whether a single-volume classic ZIP ends the file after leading non-ZIP
 * bytes such as a self-extractor stub. The first directory entry and the local
 * header it names must fit their regions, with member offsets written either
 * before or after the leading bytes were prepended.
 *
 * @param read Returns at most `length` bytes at `position`; fewer means end of file.
 */
export const hasTrailingZipArchive = async (
  size: number,
  read: (position: number, length: number) => Promise<Uint8Array>,
): Promise<boolean> => {
  if (!Number.isSafeInteger(size) || size < ZIP_EOCD_BYTES) return false;
  const tailStart = Math.max(0, size - ZIP_EOCD_BYTES - ZIP_MAX_COMMENT_BYTES);
  const tail = Buffer.from(await read(tailStart, size - tailStart));
  if (tail.length !== size - tailStart) return false;
  const readerAt = async (position: number, length: number) =>
    new BinaryReader(Buffer.from(await read(position, length)), true, "zip");
  // A comment can hold bytes that look like an end record, so each candidate's directory is checked.
  for (const end of zipEndOfCentralDirectoryCandidates(tail)) {
    const directory = tailStart + end.offset - end.directorySize;
    // Offsets written before the leading bytes were prepended are low by this much.
    const shift = directory - end.directoryOffset;
    if (
      end.disk !== 0 ||
      end.directoryDisk !== 0 ||
      end.entriesOnDisk === 0 ||
      end.entriesOnDisk === 0xffff ||
      end.entriesOnDisk !== end.totalEntries ||
      end.directorySize < CENTRAL_HEADER_BYTES ||
      end.directorySize === SATURATED_32 ||
      end.directoryOffset === SATURATED_32 ||
      directory < 0 ||
      shift < 0
    )
      continue;
    const central = await readerAt(directory, CENTRAL_HEADER_BYTES);
    if (
      central.bytes.length < CENTRAL_HEADER_BYTES ||
      central.u32(0) !== 0x02014b50
    )
      continue;
    // File name, extra field and comment follow the fixed header.
    const entryEnd =
      CENTRAL_HEADER_BYTES + central.u16(28) + central.u16(30) + central.u16(32);
    const localOffset = central.u32(42) + shift;
    if (
      entryEnd > end.directorySize ||
      localOffset === 0 ||
      localOffset > directory - LOCAL_HEADER_BYTES
    )
      continue;
    const local = await readerAt(localOffset, LOCAL_HEADER_BYTES);
    if (
      local.bytes.length >= LOCAL_HEADER_BYTES &&
      local.u32(0) === 0x04034b50 &&
      localOffset + LOCAL_HEADER_BYTES + local.u16(26) + local.u16(28) <=
        directory
    )
      return true;
  }
  return false;
};

export const ZIP_NON_ENTRY_LIMITATION =
  "ZIP inventory lists central-directory entries only. Non-entry bytes, including leading bytes before the first entry such as a self-extractor stub, an APK Signing Block before the central directory or a ZIP comment after it, are not occurrences.";
