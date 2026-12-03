import type { FixedCeilingFacts } from "./fixedAllowanceRemediation.js";
import { decodeLimit, ParseFailureError } from "./parseFailure.js";
import type { PeDataDirectory } from "./peOptionalHeader.js";
import type { TruncatedExtent } from "./targetFailure.js";
import type { FileMapping, ZeroFillMapping } from "./virtualFileMapping.js";

const startsWith = (bytes: Uint8Array, magic: readonly number[]): boolean =>
  magic.every((byte, index) => bytes[index] === byte);

export const hasElfMagic = (bytes: Uint8Array): boolean =>
  startsWith(bytes, [0x7f, 0x45, 0x4c, 0x46]);

export const hasXarMagic = (bytes: Uint8Array): boolean =>
  startsWith(bytes, [0x78, 0x61, 0x72, 0x21]);

type FormatFailureKind = "malformed" | "truncated" | "unsupported";

/** A recognized binary that is corrupt, cut short, or outside parser coverage. */
export class BinaryFormatFailure extends ParseFailureError<FormatFailureKind> {
  constructor(
    kind: FormatFailureKind,
    message: string,
    facts: {
      /** The image holds the metadata in a form this reader cannot decode. */
      readonly undecodedContent?: boolean;
      /** Defaults to "native-binary". */
      readonly format?: string;
      readonly offset?: number;
      readonly field?: string;
      /** Kept only on a truncated failure. */
      readonly extent?: TruncatedExtent;
    } = {},
  ) {
    const {
      undecodedContent = false,
      format = "native-binary",
      extent,
      ...site
    } = facts;
    const common = { format, detail: message };
    super(
      kind === "unsupported"
        ? { kind, ...common, undecodedContent, ...site }
        : kind === "truncated" && extent !== undefined
          ? { kind, ...common, ...site, extent }
          : { kind, ...common, ...site },
    );
    this.name = "BinaryFormatFailure";
  }

  get undecodedContent(): boolean {
    return this.failure.kind === "unsupported" && this.failure.undecodedContent;
  }
}

/** A virtual span with no file bytes ("unmapped") or with disagreeing owners. */
export class BinaryMappingFailure extends BinaryFormatFailure {
  constructor(
    readonly reason: "unmapped" | "ambiguous",
    message: string,
  ) {
    super("malformed", message);
  }
}

export class BinaryResourceFailure extends ParseFailureError<"limit"> {
  /**
   * @param maximum_bytes The exceeded maximum counted in `unit`, which is
   *   entries for some producers despite the name.
   * @param allowance Limit name the failure reports.
   */
  constructor(
    readonly boundary: "build-info" | "structure" | "search",
    readonly maximum_bytes: number,
    message: string,
    allowance: string = boundary,
    readonly unit?: "bytes" | "entries",
    required?: number | bigint,
  ) {
    super({
      kind: "limit",
      format: "native-binary",
      detail: message,
      limit: {
        name: allowance,
        maximum: maximum_bytes,
        ...(required === undefined ? {} : { required }),
      },
    });
    this.name = "BinaryResourceFailure";
  }
}

/** Default `max_structure_bytes`: one native table read and its section names. */
export const DEFAULT_NATIVE_STRUCTURE_BYTES = 16 * 1024 * 1024;

export const NATIVE_STRUCTURE_LIMIT = "max_structure_bytes";

export const nativeStructureFailure = (
  what: string,
  requiredBytes: bigint | number,
  maximumBytes: number,
): BinaryResourceFailure =>
  new BinaryResourceFailure(
    "structure",
    maximumBytes,
    `${what} requires ${requiredBytes} bytes, above ${NATIVE_STRUCTURE_LIMIT} (${maximumBytes})`,
    NATIVE_STRUCTURE_LIMIT,
    "bytes",
    requiredBytes,
  );

export const isNativeStructureFailure = (
  cause: unknown,
): cause is BinaryResourceFailure =>
  cause instanceof BinaryResourceFailure &&
  cause.failure.limit.name === NATIVE_STRUCTURE_LIMIT;

export const binaryResourceCeiling = ({
  maximum_bytes: limit,
  unit,
}: BinaryResourceFailure): FixedCeilingFacts => ({
  limit,
  ...(unit === undefined ? {} : { unit }),
});

/** The failure's limit name when it is one of `allowances`, else null. */
export const binaryResourceAllowance = <Allowance extends string>(
  failure: BinaryResourceFailure,
  allowances: readonly Allowance[],
): Allowance | null =>
  allowances.find((name) => name === failure.failure.limit.name) ?? null;

const STRING_READ_LIMIT = "string-read-bytes";

/** A string read that stopped at its allowance; the text is not shown invalid. */
export type BinaryStringReadLimit = ParseFailureError<"limit">;

export const binaryStringReadLimit = (
  maximumBytes: number,
): BinaryStringReadLimit =>
  decodeLimit(
    "native-binary",
    `String termination was not established within its ${maximumBytes}-byte read allowance`,
    { name: STRING_READ_LIMIT, maximum: maximumBytes },
  );

export const isBinaryStringReadLimit = (
  cause: unknown,
): cause is BinaryStringReadLimit =>
  cause instanceof ParseFailureError &&
  cause.failure.kind === "limit" &&
  cause.failure.limit.name === STRING_READ_LIMIT;

export const isBinaryFormatOrStringLimitFailure = (
  cause: unknown,
): cause is BinaryFormatFailure | BinaryStringReadLimit =>
  cause instanceof BinaryFormatFailure || isBinaryStringReadLimit(cause);

export interface LoadRegion {
  readonly mapping: FileMapping;
  readonly memory_size: bigint;
  readonly read: boolean;
  readonly write: boolean;
  readonly execute: boolean;
  /** Raw Mach-O VM_PROT masks, which hold bits the booleans drop. */
  readonly protection_masks?: Readonly<{ current: number; maximum: number }>;
}

type DeclaredRange = Readonly<{ offset: bigint; size: bigint }>;

export type ImageSection = Readonly<{
  offset: number;
  size: number;
  file_backed: boolean;
  read_only: boolean;
  compressed: boolean;
}> &
  (
    | Readonly<{
        format: "elf";
        /** Null when the name table or this name could not be read. */
        name: string | null;
        type: number;
        flags: bigint;
        address: bigint;
        declared_range: DeclaredRange;
      }>
    | Readonly<{
        format: "pe";
        name: string;
        virtual_address: number;
        virtual_size: number;
        raw_size: number;
        file_alignment: number;
        characteristics: number;
      }>
    | Readonly<{
        format: "macho";
        name: string;
        section_name: string;
        type: number;
        flags: number;
        address: bigint;
        declared_range: DeclaredRange;
        segment_mapping: FileMapping | null;
        segment_unmapped: boolean;
        /** Not zero-fill, and inside both the file and the segment's file range. */
        on_disk: boolean;
        /** Declared `reloff` and `nreloc`; only object files populate them. */
        relocations: Readonly<{ offset: number; count: number }>;
      }>
  );

/** A PT_DYNAMIC segment as declared. */
export interface ElfDynamicSegment {
  readonly offset: bigint;
  readonly size: bigint;
  readonly virtual_address: bigint;
}

export type BinaryContainer = Readonly<{
  architecture: string;
  bits: 32 | 64;
  byte_order: "little" | "big";
  /** PE preferred base. */
  image_base?: bigint;
  /** PE headers the loader maps at the image base; not among `mappings`. */
  pe_header_mapping?: FileMapping;
  pe_data_directories?: readonly PeDataDirectory[];
  macho_chained_fixups?: boolean;
  /** Set when section names are incomplete, so a missing name proves nothing. */
  section_names_limitation?: string;
  mappings: readonly FileMapping[];
  load_regions?: readonly LoadRegion[];
  executable_mappings?: readonly FileMapping[];
  zero_fills: readonly ZeroFillMapping[];
  sections: readonly ImageSection[];
}> &
  (
    | Readonly<{
        format: "elf";
        elf: Readonly<{
          machine: number;
          type: number;
          dynamicSegments: readonly ElfDynamicSegment[];
        }>;
      }>
    | { readonly format: "pe" }
    | Readonly<{ format: "macho"; macho_cpu_type: number }>
  );

/** Every file-backed range of the image, PE headers included. */
export const imageFileMappings = ({
  pe_header_mapping: headers,
  mappings,
}: BinaryContainer): readonly FileMapping[] =>
  headers === undefined ? mappings : [headers, ...mappings];

// The readXAt helpers decode at an offset the caller has already bounds-checked.

export const readUint16At = (
  bytes: Uint8Array,
  offset: number,
  little: boolean,
): number =>
  (bytes[offset + (little ? 1 : 0)]! << 8) | bytes[offset + (little ? 0 : 1)]!;

export const readInt32At = (
  bytes: Uint8Array,
  offset: number,
  little: boolean,
): number =>
  (readUint16At(bytes, offset + (little ? 2 : 0), little) << 16) |
  readUint16At(bytes, offset + (little ? 0 : 2), little);

export const readUint32At = (
  bytes: Uint8Array,
  offset: number,
  little: boolean,
): number => readInt32At(bytes, offset, little) >>> 0;

const read64 = (
  bytes: Uint8Array,
  offset: number,
  little: boolean,
  readHigh: typeof readInt32At,
): bigint =>
  (BigInt(readHigh(bytes, offset + (little ? 4 : 0), little)) << 32n) |
  BigInt(readUint32At(bytes, offset + (little ? 0 : 4), little));

export const readUint64At = (
  bytes: Uint8Array,
  offset: number,
  little: boolean,
): bigint => read64(bytes, offset, little, readUint32At);

export const readInt64At = (
  bytes: Uint8Array,
  offset: number,
  little: boolean,
): bigint => read64(bytes, offset, little, readInt32At);

export const bufferView = (bytes: Uint8Array): Buffer =>
  Buffer.isBuffer(bytes)
    ? bytes
    : Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);

/** Reader that bounds-checks every range and throws `BinaryFormatFailure`. */
export class BinaryReader {
  #view: DataView | undefined;

  constructor(
    readonly bytes: Buffer,
    readonly little: boolean,
    /** Native format named in every failure. */
    readonly format: string,
  ) {}

  /** Throws unless `[offset, offset + size)` lies inside the bytes. */
  #require(offset: number, size: number, label?: string): void {
    const whole = Number.isSafeInteger(offset);
    const { length } = this.bytes;
    const kind =
      !whole ||
      !Number.isSafeInteger(size) ||
      offset < 0 ||
      size < 0 ||
      offset > length
        ? "malformed"
        : size > length - offset
          ? "truncated"
          : undefined;
    if (kind === undefined) return;
    const field = label ?? `${size * 8}-bit field`;
    const { format } = this;
    throw new BinaryFormatFailure(
      kind,
      `${field} range is truncated or outside the file`,
      kind === "truncated"
        ? { format, offset, field }
        : { format, field, ...(whole ? { offset } : {}) },
    );
  }

  /** The view to read a `size`-byte field at `offset`; the bytes are first inspected here. */
  #field(offset: number, size: number): DataView {
    this.#require(offset, size);
    const { buffer, byteOffset, byteLength } = this.bytes;
    return (this.#view ??= new DataView(buffer, byteOffset, byteLength));
  }

  range(offset: number, size: number, label: string): Buffer {
    this.#require(offset, size, label);
    return this.bytes.subarray(offset, offset + size);
  }

  u8(offset: number): number {
    return this.#field(offset, 1).getUint8(offset);
  }

  i8(offset: number): number {
    return this.#field(offset, 1).getInt8(offset);
  }

  u16(offset: number): number {
    return this.#field(offset, 2).getUint16(offset, this.little);
  }

  i16(offset: number): number {
    return this.#field(offset, 2).getInt16(offset, this.little);
  }

  u32(offset: number): number {
    return this.#field(offset, 4).getUint32(offset, this.little);
  }

  i32(offset: number): number {
    return this.#field(offset, 4).getInt32(offset, this.little);
  }

  i64(offset: number): bigint {
    return this.#field(offset, 8).getBigInt64(offset, this.little);
  }

  f32(offset: number): number {
    return this.#field(offset, 4).getFloat32(offset, this.little);
  }

  f64(offset: number): number {
    return this.#field(offset, 8).getFloat64(offset, this.little);
  }

  /** An unsigned address-sized word. */
  word(offset: number, bits: 32 | 64): bigint {
    return bits === 32
      ? BigInt(this.u32(offset))
      : this.#field(offset, 8).getBigUint64(offset, this.little);
  }

  /** Admit a declared file span; the result's `address` is always 0n. */
  fileRange(offset: bigint, size: bigint, label: string): FileMapping {
    const length = BigInt(this.bytes.length);
    const start = Number(offset);
    const detail = `${label} range is outside the file`;
    const { format } = this;
    if (offset < 0n || offset > length)
      throw new BinaryFormatFailure("malformed", detail, {
        format,
        field: label,
        ...(Number.isSafeInteger(start) ? { offset: start } : {}),
      });
    if (size > length - offset)
      throw new BinaryFormatFailure("truncated", detail, {
        format,
        offset: start,
        field: label,
      });
    const span = Number(size);
    this.#require(start, span, label);
    return { address: 0n, offset: start, size: span };
  }

  /** File offset of a table of `count` records of `width` bytes within budget. */
  table(
    offset: bigint,
    count: number,
    width: number,
    label: string,
    structureBytes: number = DEFAULT_NATIVE_STRUCTURE_BYTES,
  ): number {
    const size = BigInt(count) * BigInt(width);
    const range = this.fileRange(offset, size, label);
    requireBinaryTableBudget(size, label, structureBytes);
    return range.offset;
  }
}

/** One reader per byte view, for a fixed byte order and format. */
export const createBinaryReaderCache = (little: boolean, format: string) => {
  const readers = new WeakMap<Uint8Array, BinaryReader>();
  return (bytes: Uint8Array): BinaryReader => {
    const cached = readers.get(bytes);
    if (cached !== undefined) return cached;
    const reader = new BinaryReader(bufferView(bytes), little, format);
    readers.set(bytes, reader);
    return reader;
  };
};

/** Throw when a table of `size` bytes is above `max_structure_bytes`. */
export const requireBinaryTableBudget = (
  size: bigint,
  label: string,
  structureBytes: number = DEFAULT_NATIVE_STRUCTURE_BYTES,
): void => {
  if (size > BigInt(structureBytes))
    throw nativeStructureFailure(label, size, structureBytes);
};

/** A declared span as file offsets, or the empty unbacked span when it leaves the file. */
export const declaredFileRange = (
  fileBytes: number,
  offset: bigint,
  size: bigint,
): {
  readonly offset: number;
  readonly size: number;
  readonly file_backed: boolean;
} => {
  const safe = BigInt(Number.MAX_SAFE_INTEGER);
  const end = BigInt(fileBytes);
  return offset < 0n ||
    size < 0n ||
    offset > safe ||
    size > safe ||
    offset > end ||
    size > end - offset
    ? { offset: 0, size: 0, file_backed: false }
    : { offset: Number(offset), size: Number(size), file_backed: size > 0n };
};

const UNMAPPED = "Virtual address or string range is not file mapped";
const SPLIT = "Virtual span has ambiguous or noncontiguous file mappings";
const ZERO_FILL_ALIAS =
  "Virtual address has ambiguous file and zero-fill mappings";

const ambiguous = (message: string): BinaryMappingFailure =>
  new BinaryMappingFailure("ambiguous", message);

const unmapped = (): BinaryMappingFailure =>
  new BinaryMappingFailure("unmapped", UNMAPPED);

const compareBigInt = (left: bigint, right: bigint): number =>
  left < right ? -1 : left > right ? 1 : 0;

const overlaps = (
  start: bigint,
  end: bigint,
  { address, size }: ZeroFillMapping,
): boolean =>
  end > start && size > 0n && start < address + size && address < end;

/**
 * File offset of the virtual span `[address, address + size)`. The span must
 * be covered by mappings that agree on one translation and touch no zero-fill.
 */
export const mappedFileOffset = (
  mappings: readonly FileMapping[],
  address: bigint,
  size: number,
  zeroFills: readonly ZeroFillMapping[] = [],
): number => {
  if (!Number.isSafeInteger(size) || size < 0)
    throw new BinaryFormatFailure("malformed", "Virtual span size is invalid");
  const end = address + BigInt(size);
  let origin: number | undefined;
  let whole = size === 0;
  const pieces: (readonly [bigint, bigint])[] = [];
  for (const mapping of mappings) {
    const mappingEnd = mapping.address + BigInt(mapping.size);
    const from = address > mapping.address ? address : mapping.address;
    const to = end < mappingEnd ? end : mappingEnd;
    // An empty span may sit at either edge of a mapping.
    if (
      size === 0
        ? address < mapping.address || address > mappingEnd
        : from >= to
    )
      continue;
    const candidate = mapping.offset + Number(address - mapping.address);
    if (origin !== undefined && origin !== candidate) throw ambiguous(SPLIT);
    origin = candidate;
    if (from === address && to === end) whole = true;
    else pieces.push([from, to]);
  }
  if (origin === undefined) throw unmapped();
  if (!whole) {
    let covered = address;
    for (const [from, to] of pieces.sort((left, right) =>
      compareBigInt(left[0], right[0]),
    )) {
      if (from > covered) break;
      if (to > covered) covered = to;
    }
    if (covered < end) throw unmapped();
  }
  if (zeroFills.some((zeroFill) => overlaps(address, end, zeroFill)))
    throw ambiguous(ZERO_FILL_ALIAS);
  return origin;
};

/** Index of the last value of an ascending list that is at most `value`, or -1. */
const lastAtOrBelow = (ascending: readonly bigint[], value: bigint): number => {
  let below = -1;
  let above = ascending.length;
  while (above - below > 1) {
    const probe = (below + above) >> 1;
    if (ascending[probe]! > value) above = probe;
    else below = probe;
  }
  return below;
};

export interface FileMappingIndex {
  readonly offset: (address: bigint, size: number) => number;
  /** `offset` that returns undefined for an unmapped span; ambiguity still throws. */
  readonly tryOffset: (address: bigint, size: number) => number | undefined;
  /** Longest file-backed run from `address`, up to `maximumBytes`, with one translation. */
  readonly prefix: (
    address: bigint,
    maximumBytes: number,
  ) => FileMapping | null;
  /** The bytes before the NUL that ends the string at `address`. */
  readonly readCString: (
    bytes: Buffer,
    address: bigint,
    maximumBytes: number,
  ) => Buffer;
  /** `readPrefix` returns 1 to `maximum` bytes found at the file offset. */
  readonly readCStringFromReader: (
    readPrefix: (offset: number, maximum: number) => Promise<Buffer>,
    address: bigint,
    maximumBytes: number,
  ) => Promise<Buffer>;
}

/**
 * `mappedFileOffset` with O(log n) lookups after an O(n log n) build. It
 * resolves and refuses the same spans; a span that is both a conflicting alias
 * and a zero-fill overlap may report either ambiguity message.
 */
export const createFileMappingIndex = (
  mappings: readonly FileMapping[],
  zeroFills: readonly ZeroFillMapping[] = [],
): FileMappingIndex => {
  // Per boundary address, the net number of mappings opened per translation
  // (file offset minus virtual address).
  const deltas = new Map<bigint, Map<bigint, number>>();
  const count = (at: bigint, translation: bigint, by: number): void => {
    const changes = deltas.get(at) ?? new Map<bigint, number>();
    changes.set(translation, (changes.get(translation) ?? 0) + by);
    deltas.set(at, changes);
  };
  for (const { address, offset, size } of mappings) {
    if (!(size > 0)) continue;
    const translation = BigInt(offset) - address;
    count(address, translation, 1);
    count(address + BigInt(size), translation, -1);
  }
  const boundaries = [...deltas.keys()].sort(compareBigInt);
  const live = new Map<bigint, number>();
  // translations[i] covers [boundaries[i], boundaries[i + 1]): its one
  // translation, null when mappings disagree, undefined in a gap.
  const translations = boundaries.map((boundary) => {
    for (const [translation, by] of deltas.get(boundary) ?? []) {
      const owners = (live.get(translation) ?? 0) + by;
      if (owners === 0) live.delete(translation);
      else live.set(translation, owners);
    }
    return live.size > 1 ? null : live.keys().next().value;
  });
  // ends[i]: where the run of intervals sharing interval i's translation stops.
  const ends = [...boundaries];
  for (let index = ends.length - 2; index >= 0; index--) {
    const translation = translations[index];
    ends[index] =
      typeof translation === "bigint" && translations[index + 1] === translation
        ? ends[index + 1]!
        : boundaries[index + 1]!;
  }
  // rivals[i]: the latest interval up to i that conflicts with one up to i: an
  // interval whose mappings disagree, or a mapped interval whose translation
  // the next mapped interval does not share. -1 when there is none.
  let rival = -1;
  let mapped = -1;
  const rivals = translations.map((translation, index) => {
    if (translation === null) rival = index;
    else if (translation !== undefined) {
      if (mapped > rival && translations[mapped] !== translation)
        rival = mapped;
      mapped = index;
    }
    return rival;
  });
  const zeroSpans = zeroFills
    .filter(({ size }) => size > 0n)
    .map(({ address, size }) => [address, address + size] as const)
    .sort((left, right) => compareBigInt(left[0], right[0]));
  const zeroStarts = zeroSpans.map(([start]) => start);
  // zeroReach[i]: furthest end of the zero-fills starting at or before zeroStarts[i].
  let furthest = -1n;
  const zeroReach = zeroSpans.map(([, end]) => {
    if (end > furthest) furthest = end;
    return furthest;
  });
  const zeroFillTouching = (address: bigint, last: bigint): boolean => {
    const zeroFill = lastAtOrBelow(zeroStarts, last);
    return zeroFill >= 0 && zeroReach[zeroFill]! > address;
  };

  const tryOffset = (address: bigint, size: number): number | undefined => {
    if (!Number.isSafeInteger(size) || size <= 0)
      return mappedFileOffset(mappings, address, size, zeroFills);
    const end = address + BigInt(size);
    const interval = lastAtOrBelow(boundaries, address);
    // As in the scan, a conflict anywhere in the span wins over a gap.
    if (
      (rivals[lastAtOrBelow(boundaries, end - 1n)] ?? -1) >=
      Math.max(0, interval)
    )
      throw ambiguous(SPLIT);
    const translation = translations[interval];
    if (typeof translation !== "bigint" || ends[interval]! < end)
      return undefined;
    if (zeroFillTouching(address, end - 1n)) throw ambiguous(ZERO_FILL_ALIAS);
    return Number(address + translation);
  };
  const offset = (address: bigint, size: number): number => {
    const resolved = tryOffset(address, size);
    if (resolved === undefined) throw unmapped();
    return resolved;
  };
  /** The file range to read next for a string continuing at `address`. */
  const rangeAt = (address: bigint, maximum: number) => ({
    offset: offset(address, 1),
    size: Math.min(
      maximum,
      Number(ends[lastAtOrBelow(boundaries, address)]! - address),
    ),
  });
  /** Yields file ranges to read; takes each chunk with the byte count it stands for. */
  function* cString(
    address: bigint,
    maximumBytes: number,
  ): Generator<
    Pick<FileMapping, "offset" | "size">,
    Buffer,
    { readonly chunk: Buffer; readonly span: number }
  > {
    const chunks: Buffer[] = [];
    for (let length = 0; length <= maximumBytes; ) {
      const cursor = address + BigInt(length);
      const { chunk, span } = yield rangeAt(
        cursor,
        maximumBytes + 1 - length,
      );
      const terminator = chunk.indexOf(0);
      offset(cursor, terminator < 0 ? span : terminator + 1);
      if (terminator >= 0) {
        const tail = chunk.subarray(0, terminator);
        return chunks.length === 0
          ? tail
          : Buffer.concat([...chunks, tail], length + terminator);
      }
      chunks.push(chunk);
      length += span;
    }
    throw binaryStringReadLimit(maximumBytes);
  }

  return {
    offset,
    tryOffset,
    prefix: (address, maximumBytes) => {
      if (!Number.isSafeInteger(maximumBytes) || maximumBytes < 1) return null;
      const interval = lastAtOrBelow(boundaries, address);
      const translation = translations[interval];
      if (typeof translation !== "bigint" || zeroFillTouching(address, address))
        return null;
      const stops = [ends[interval]!, address + BigInt(maximumBytes)];
      const zeroFill = zeroStarts[lastAtOrBelow(zeroStarts, address) + 1];
      if (zeroFill !== undefined) stops.push(zeroFill);
      const end = stops.reduce((least, stop) => (stop < least ? stop : least));
      return {
        address,
        offset: Number(address + translation),
        size: Number(end - address),
      };
    },
    readCString: (bytes, address, maximumBytes) => {
      const steps = cString(address, maximumBytes);
      let step = steps.next();
      while (!step.done) {
        const { offset: start, size } = step.value;
        step = steps.next({
          chunk: bytes.subarray(start, start + size),
          span: size,
        });
      }
      return step.value;
    },
    readCStringFromReader: async (readPrefix, address, maximumBytes) => {
      const steps = cString(address, maximumBytes);
      let step = steps.next();
      while (!step.done) {
        const { offset: start, size } = step.value;
        const chunk = await readPrefix(start, size);
        if (chunk.length === 0 || chunk.length > size)
          throw new BinaryFormatFailure(
            "truncated",
            "Mapped string reader did not supply an admitted byte prefix",
          );
        step = steps.next({ chunk, span: chunk.length });
      }
      return step.value;
    },
  };
};

/**
 * Whether one zero-fill holds the whole span. Throws when file mappings
 * overlap such a span.
 */
export const isZeroFilledSpan = (
  mappings: readonly FileMapping[],
  zeroFills: readonly ZeroFillMapping[],
  address: bigint,
  size: number,
): boolean => {
  const end = address + BigInt(size);
  if (
    !zeroFills.some(
      (zeroFill) =>
        address >= zeroFill.address && end <= zeroFill.address + zeroFill.size,
    )
  )
    return false;
  if (
    mappings.some((mapping) =>
      overlaps(address, end, {
        address: mapping.address,
        size: BigInt(mapping.size),
      }),
    )
  )
    throw ambiguous(ZERO_FILL_ALIAS);
  return true;
};
