import { BinaryReader } from "./binaryContainer.js";
import { err, ok, type Result } from "./result.js";

const HEADER_BYTES = 0x100;
/** Sections and BSS load inside 24 MiB of cached RAM (GameCube, Wii MEM1). */
const RAM_START = 0x8000_0000;
const RAM_END = 0x8180_0000;

/** A used section; `index` is its slot among the sections of its kind. */
export interface DolSection {
  readonly kind: "text" | "data";
  readonly index: number;
  readonly fileOffset: number;
  readonly address: number;
  readonly size: number;
}

export interface DolHeader {
  /** Used sections: text slots, then data slots. */
  readonly sections: readonly DolSection[];
  readonly bss: { readonly address: number; readonly size: number };
  /** The parts of BSS that no data section occupies, by address. */
  readonly bssGaps: readonly DolHeader["bss"][];
  /** Slot indexes of the data sections BSS overlaps, as `.sdata` and `.sdata2` do. */
  readonly bssOverlaps: readonly number[];
  readonly entryPoint: number;
}

const hex = (value: number): string => `0x${value.toString(16)}`;

const intersect = (
  start: number,
  size: number,
  otherStart: number,
  otherSize: number,
): boolean => start < otherStart + otherSize && otherStart < start + size;

const outsideRam = (
  name: string,
  address: number,
  size: number,
): string | undefined =>
  address < RAM_START
    ? `${name}: load address ${hex(address)} is below ${hex(RAM_START)}`
    : address + size > RAM_END
      ? `${name}: load range ${hex(address)}..${hex(address + size)} exceeds ${hex(RAM_END)}`
      : undefined;

/**
 * Validate the 256-byte DOL header without reading section contents.
 *
 * @param bytes At least the header bytes.
 * @param fileSize Size of the whole file, which bounds section file ranges.
 */
export const parseDolHeader = (
  bytes: Uint8Array,
  fileSize: number = bytes.length,
): Result<DolHeader, string> => {
  if (!Number.isSafeInteger(fileSize) || fileSize < 0)
    return err("invalid DOL file extent: expected a nonnegative safe integer");
  if (fileSize < HEADER_BYTES)
    return err(
      `DOL header is truncated: needs ${HEADER_BYTES} bytes; the file has ${fileSize}`,
    );
  if (bytes.length < HEADER_BYTES)
    return err(
      `DOL header bytes are incomplete: needs ${HEADER_BYTES} bytes; ${bytes.length} were supplied`,
    );
  const reader = new BinaryReader(
    Buffer.from(bytes.buffer, bytes.byteOffset, HEADER_BYTES),
    false,
    "gamecube-dol",
  );
  /** Slots of one kind, from its tables of file offsets, addresses and sizes. */
  const slots = (
    kind: DolSection["kind"],
    count: number,
    ...tables: readonly [number, number, number]
  ): DolSection[] =>
    Array.from({ length: count }, (_, index) => {
      const [fileOffset, address, size] = tables.map((table) =>
        reader.u32(table + index * 4),
      ) as [number, number, number];
      return { kind, index, fileOffset, address, size };
    });
  // A slot of size zero is unused, whatever its offset and address hold.
  const used = [
    ...slots("text", 7, 0x00, 0x48, 0x90),
    ...slots("data", 11, 0x1c, 0x64, 0xac),
  ].filter(({ size }) => size > 0);
  const name = ({ kind, index }: DolSection): string => `${kind} ${index}`;

  for (const slot of used) {
    const { fileOffset } = slot;
    const fileEnd = fileOffset + slot.size;
    if (fileOffset < HEADER_BYTES)
      return err(
        `${name(slot)}: file offset ${hex(fileOffset)} overlaps the ${HEADER_BYTES}-byte DOL header`,
      );
    if (fileEnd > fileSize)
      return err(
        `${name(slot)}: file range ${hex(fileOffset)}..${hex(fileEnd)} exceeds the ${fileSize}-byte file`,
      );
    const outside = outsideRam(name(slot), slot.address, slot.size);
    if (outside !== undefined) return err(outside);
  }

  const text = used.filter(({ kind }) => kind === "text");
  // The PowerPC core needs 4-byte alignment for code only.
  for (const slot of text)
    for (const [field, value] of [
      ["file offset", slot.fileOffset],
      ["load address", slot.address],
      ["size", slot.size],
    ] as const)
      if (value % 4 !== 0)
        return err(
          `${name(slot)}: ${field} ${hex(value)} must be 4-byte aligned`,
        );
  if (text.length === 0) return err("DOL has no used text section");

  for (const [position, slot] of used.entries())
    for (const later of used.slice(position + 1)) {
      const pair = `${name(slot)} and ${name(later)} overlap in`;
      if (intersect(slot.address, slot.size, later.address, later.size))
        return err(`${pair} load address range`);
      if (intersect(slot.fileOffset, slot.size, later.fileOffset, later.size))
        return err(`${pair} file range`);
    }

  const entryPoint = reader.u32(0xe0);
  if (entryPoint % 4 !== 0)
    return err(`entry point ${hex(entryPoint)} must be 4-byte aligned`);
  if (!text.some((slot) => intersect(entryPoint, 1, slot.address, slot.size)))
    return err(
      `entry point ${hex(entryPoint)} is outside every used text section`,
    );

  // All addresses are below 2^32 and checked against RAM_END, so the sums cannot wrap.
  const bss = { address: reader.u32(0xd8), size: reader.u32(0xdc) };
  const bssEnd = bss.address + bss.size;
  const shadowed: DolSection[] = [];
  if (bss.size > 0) {
    const outside = outsideRam("bss", bss.address, bss.size);
    if (outside !== undefined) return err(outside);
    for (const slot of used) {
      if (!intersect(bss.address, bss.size, slot.address, slot.size)) continue;
      if (slot.kind === "text")
        return err(`bss and ${name(slot)} overlap in load address range`);
      shadowed.push(slot);
    }
  }
  const bssOverlaps = shadowed.map(({ index }) => index);
  const bssGaps: DolHeader["bss"][] = [];
  let cursor = bss.address;
  for (const { address, size } of shadowed.sort(
    (left, right) => left.address - right.address,
  )) {
    if (cursor < address)
      bssGaps.push({ address: cursor, size: address - cursor });
    cursor = Math.min(bssEnd, address + size);
  }
  if (cursor < bssEnd) bssGaps.push({ address: cursor, size: bssEnd - cursor });

  return ok({ sections: used, bss, bssGaps, bssOverlaps, entryPoint });
};
