import { BinaryReader } from "./binaryContainer.js";

/** Size of the classic end-of-central-directory record without its comment. */
export const ZIP_EOCD_BYTES = 22;
export const ZIP_MAX_COMMENT_BYTES = 0xffff;

const SIGNATURE = Buffer.from("PK\x05\x06", "latin1");

export interface ZipEndOfCentralDirectory {
  /** Offset in the supplied bytes, which end where the archive ends. */
  readonly offset: number;
  readonly disk: number;
  readonly directoryDisk: number;
  readonly entriesOnDisk: number;
  readonly totalEntries: number;
  readonly directorySize: number;
  readonly directoryOffset: number;
  readonly commentLength: number;
}

/**
 * Classic end records whose declared comment ends the bytes, latest first.
 * The fields are reported as stored; nothing about the directory is validated.
 */
export function* zipEndOfCentralDirectoryCandidates(
  bytes: Uint8Array,
): Generator<ZipEndOfCentralDirectory> {
  const earliest = Math.max(
    0,
    bytes.byteLength - ZIP_EOCD_BYTES - ZIP_MAX_COMMENT_BYTES,
  );
  const tail = Buffer.from(
    bytes.buffer,
    bytes.byteOffset + earliest,
    bytes.byteLength - earliest,
  );
  const reader = new BinaryReader(tail, true, "zip");
  let latest = tail.length - ZIP_EOCD_BYTES;
  while (latest >= 0) {
    const record = tail.lastIndexOf(SIGNATURE, latest);
    if (record < 0) return;
    latest = record - 1;
    const commentLength = reader.u16(record + 20);
    if (record + ZIP_EOCD_BYTES + commentLength === tail.length)
      yield {
        offset: earliest + record,
        disk: reader.u16(record + 4),
        directoryDisk: reader.u16(record + 6),
        entriesOnDisk: reader.u16(record + 8),
        totalEntries: reader.u16(record + 10),
        directorySize: reader.u32(record + 12),
        directoryOffset: reader.u32(record + 16),
        commentLength,
      };
  }
}
