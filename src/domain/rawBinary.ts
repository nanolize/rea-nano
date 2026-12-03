import { z } from "zod";

import {
  ARCHITECTURE_VARIANT_NAMES,
  RAW_ENTRY_BASES,
  RAW_ENTRY_ISA_MODES,
  RAW_ENTRY_ROLES,
  architectureVariantRow,
  architectureVariantSchema,
} from "./architectureVariant.js";
import { BinaryReader, bufferView } from "./binaryContainer.js";
import type {
  BinaryArchitecture,
  HeaderArchitecture,
  RawBinaryLoad,
  RawOnlyArchitecture,
} from "./binaryTargetTypes.js";
import type { JsonValue } from "./jsonValue.js";
import { err, ok, type Result } from "./result.js";
import type { TARGET_FORMAT_HINTS } from "./targetFormats.js";

/** CPU families a caller may select for a headerless raw binary. */
export const binaryArchitectureSchema = z.enum([
  "x86",
  "x86_64",
  "arm",
  "arm64",
  "6502",
  "m68k",
] as const satisfies readonly BinaryArchitecture[]);

type RawArchitecture = z.infer<typeof binaryArchitectureSchema>;

/** A caller-spelled hexadecimal address of at most 64 bits. */
const HEX_ADDRESS = /^0x[0-9A-Fa-f]{1,16}$/u;

const addressProblem = (field: string): string =>
  `${field} must be a hexadecimal address of the form 0x…`;

const addressSchema = (field: string) =>
  z.string().regex(HEX_ADDRESS, { message: addressProblem(field) });

export const rawBinaryEntryPointSchema = addressSchema("entry_point");

const hexAddress = (value: bigint): string => `0x${value.toString(16)}`;

/** A caller-supplied address: as spelled, canonical lowercase hex, and its value. */
interface RawAddress {
  readonly source: string;
  readonly canonical: string;
  readonly value: bigint;
}

const parseAddress = (
  value: unknown,
  field: string,
): Result<RawAddress, string> => {
  if (typeof value !== "string" || !HEX_ADDRESS.test(value))
    return err(addressProblem(field));
  const parsed = BigInt(value);
  return ok({ source: value, canonical: hexAddress(parsed), value: parsed });
};

export const parseRawBinaryEntryPoint = (
  value: string,
): Result<RawAddress, string> => parseAddress(value, "entry_point");

/** A load selection refused before any file is read, naming the input to correct. */
export interface LoadSelectionIssue {
  readonly field:
    | "architecture"
    | "entry_point"
    | "base_address"
    | "architecture_variant"
    | "vector_table_address";
  readonly message: string;
}

export interface RawBinaryAdmission {
  readonly architecture: HeaderArchitecture | RawOnlyArchitecture;
  readonly load: RawBinaryLoad;
}

export interface RawBinaryAdmissionRejection {
  readonly reason: string;
  /** Whether the caller's selection or the target file itself is refused. */
  readonly constraint: "load_selection_rejected" | "file_format_rejected";
  /** The input to correct, when a single input is to blame. */
  readonly field?: LoadSelectionIssue["field"];
  readonly diagnostics?: Readonly<Record<string, JsonValue>>;
}

/** Admission that needs the first two vector-table words to finish. */
export interface RawBinaryVectorTableRead {
  /** File offset of vector-table word 0. */
  readonly fileOffset: number;
  readonly byteLength: number;
  /** Finish from the `byteLength` bytes read at `fileOffset`. */
  readonly admit: (
    words: Uint8Array,
  ) => Result<RawBinaryAdmission, RawBinaryAdmissionRejection>;
}

/**
 * Whether the load needs neither base_address nor architecture_variant: its
 * base is a caller-selected entry. Such a load keeps the identity it had
 * before those inputs existed.
 */
export const isLegacyRawLoad = (load: RawBinaryLoad): boolean =>
  load.architectureVariant === undefined &&
  load.entrySource.kind === "caller" &&
  load.baseAddress === load.entryPoint;

/**
 * Identity of a load that is not legacy-equivalent, in canonical values. Bump
 * `version` whenever the meaning of these values changes.
 */
export const rawLoadIdentitySchema = z.strictObject({
  version: z.literal(1),
  base_address: addressSchema("base_address"),
  architecture_variant: architectureVariantSchema.exactOptional(),
  vector_table_address: addressSchema("vector_table_address").exactOptional(),
  entries: z
    .array(
      z.strictObject({
        address: rawBinaryEntryPointSchema,
        isa_mode: z.enum(RAW_ENTRY_ISA_MODES).exactOptional(),
        role: z.enum(RAW_ENTRY_ROLES),
        basis: z.enum(RAW_ENTRY_BASES),
      }),
    )
    .min(1),
});

/** The versioned identity; undefined for a legacy-equivalent load. */
export const rawLoadIdentity = (
  load: RawBinaryLoad,
): z.infer<typeof rawLoadIdentitySchema> | undefined => {
  if (isLegacyRawLoad(load)) return undefined;
  const { architectureVariant, entryIsaMode, entrySource } = load;
  const fromTable = entrySource.kind === "vector-table";
  return {
    version: 1,
    base_address: load.baseAddress,
    ...(architectureVariant === undefined
      ? {}
      : { architecture_variant: architectureVariant }),
    ...(fromTable ? { vector_table_address: entrySource.address } : {}),
    entries: [
      {
        address: load.entryPoint,
        ...(entryIsaMode === undefined ? {} : { isa_mode: entryIsaMode }),
        role: fromTable ? "reset" : "entry",
        basis: entrySource.kind,
      },
    ],
  };
};

const issue = (
  field: LoadSelectionIssue["field"],
  message: string,
): LoadSelectionIssue => ({ field, message });

interface RawSelectionInputs {
  readonly architecture?: unknown;
  readonly entryPoint?: unknown;
  readonly baseAddress?: unknown;
  readonly architectureVariant?: unknown;
  readonly vectorTableAddress?: unknown;
}

/**
 * How the variant, base and vector-table inputs of a raw-binary selection may
 * combine. Admission and the pairing check share these refusals.
 */
const variantSelectionIssue = (
  input: RawSelectionInputs,
): LoadSelectionIssue | undefined => {
  const variant = architectureVariantRow(input.architectureVariant);
  if (variant !== undefined && variant.architecture !== input.architecture)
    return issue(
      "architecture_variant",
      `architecture_variant ${variant.name} requires architecture ${variant.architecture}`,
    );
  const hasVariant = input.architectureVariant !== undefined;
  // Mapping a dump at its entry would put the vector table at Reset, so a
  // variant needs the base; only the M-profile lane takes a separate base.
  if (hasVariant !== (input.baseAddress !== undefined))
    return issue(
      "base_address",
      hasVariant
        ? "architecture_variant requires base_address, the address of file offset 0"
        : "base_address applies only with architecture_variant",
    );
  if (input.vectorTableAddress === undefined) return undefined;
  if (input.entryPoint !== undefined)
    return issue(
      "vector_table_address",
      "vector_table_address locates Reset only when entry_point is omitted",
    );
  return hasVariant
    ? undefined
    : issue(
        "entry_point",
        "entry_point may be omitted only with architecture_variant and base_address; Reset is then read from the vector table",
      );
};

const RAW_REQUIRES_BOTH =
  "format=raw-binary requires architecture and entry_point";

/** Check how the selected load inputs pair with the format, without any I/O. */
export const rawBinarySelectionError = (
  input: RawSelectionInputs & {
    readonly format?: (typeof TARGET_FORMAT_HINTS)[number];
  },
): LoadSelectionIssue | undefined => {
  const hasArchitecture = input.architecture !== undefined;
  const hasEntry = input.entryPoint !== undefined;
  const rawOnlyField =
    input.baseAddress !== undefined
      ? "base_address"
      : input.architectureVariant !== undefined
        ? "architecture_variant"
        : input.vectorTableAddress !== undefined
          ? "vector_table_address"
          : undefined;
  if (input.format === "raw-binary") {
    if (!hasArchitecture)
      return issue(
        "architecture",
        rawOnlyField === undefined
          ? RAW_REQUIRES_BOTH
          : "format=raw-binary requires architecture",
      );
    return (
      variantSelectionIssue(input) ??
      (hasEntry || rawOnlyField !== undefined
        ? undefined
        : issue("entry_point", RAW_REQUIRES_BOTH))
    );
  }
  if (input.format === "gamecube-dol") {
    // entry_point is checked against the DOL header at admission.
    if (hasArchitecture)
      return issue(
        "architecture",
        "format=gamecube-dol takes its architecture from the DOL header; omit architecture",
      );
  } else if (hasArchitecture || hasEntry)
    return issue(
      hasArchitecture ? "architecture" : "entry_point",
      "architecture and entry_point apply only with format=raw-binary",
    );
  return rawOnlyField === undefined
    ? undefined
    : issue(
        rawOnlyField,
        "base_address, architecture_variant and vector_table_address apply only with format=raw-binary",
      );
};

const rejected = (
  reason: string,
  field?: LoadSelectionIssue["field"],
  diagnostics?: Readonly<Record<string, JsonValue>>,
): Result<never, RawBinaryAdmissionRejection> =>
  err({
    reason,
    constraint: "load_selection_rejected",
    ...(field === undefined ? {} : { field }),
    ...(diagnostics === undefined ? {} : { diagnostics }),
  });

const fileRejected = (
  reason: string,
): Result<never, RawBinaryAdmissionRejection> =>
  err({ reason, constraint: "file_format_rejected" });

const lastAddress = (architecture: RawArchitecture): bigint =>
  architecture === "6502"
    ? 0xffffn
    : architecture === "x86_64" || architecture === "arm64"
      ? 0xffff_ffff_ffff_ffffn
      : 0xffff_ffffn;

/** VTOR.TBLOFF is address bits 31:7, so a vector table is 128-byte aligned. */
const VECTOR_TABLE_ALIGNMENT = 128n;
/** Word 0, the initial stack pointer, and word 1, Reset. */
const VECTOR_TABLE_READ_BYTES = 8;

/** A 32-bit word as read: full width, unlike a canonical address. */
const hexWord = (value: number): string =>
  `0x${value.toString(16).padStart(8, "0")}`;

/** What an odd entry means for the alignment its architecture needs, or undefined when aligned. */
const misalignedEntry = (
  architecture: RawArchitecture,
  { value, canonical, source }: RawAddress,
): Result<never, RawBinaryAdmissionRejection> | undefined => {
  const odd = value % 2n !== 0n;
  const aligned = (bytes: number): string =>
    `raw-binary ${architecture} entry_point ${canonical} must be ${bytes}-byte aligned`;
  if (architecture === "m68k")
    // 68000-family instruction words are fetched from even addresses.
    return odd ? rejected(aligned(2), "entry_point") : undefined;
  if ((architecture !== "arm" && architecture !== "arm64") || value % 4n === 0n)
    return undefined;
  // The raw ARM lane decodes ARM state only; the entry is never adjusted.
  return architecture === "arm" && odd
    ? rejected(
        `${aligned(4)}; an odd address can be a Thumb function pointer with bit 0 set, but raw-binary arm without architecture_variant decodes ARM state only, so the entry was not adjusted`,
        "entry_point",
        {
          entry_point: source,
          suggestion:
            "An odd ARM entry is usually a Thumb address. For Cortex-M code, give architecture_variant and base_address, and omit entry_point to read Reset from the vector table.",
        },
      )
    : rejected(aligned(4), "entry_point");
};

/**
 * Admit a headerless load: the family, variant, base and entry must be valid
 * and the mapped image must fit the CPU's address width. Without an entry, an
 * M-profile load returns the vector-table read that finishes admission.
 */
export const admitRawBinary = (input: {
  readonly architecture: unknown;
  readonly entryPoint: unknown;
  readonly baseAddress?: unknown;
  readonly architectureVariant?: unknown;
  readonly vectorTableAddress?: unknown;
  readonly fileBytes: number;
}): Result<
  RawBinaryAdmission | RawBinaryVectorTableRead,
  RawBinaryAdmissionRejection
> => {
  const family = binaryArchitectureSchema.safeParse(input.architecture);
  if (!family.success)
    return rejected(
      "raw-binary format requires architecture (x86, x86_64, arm, arm64, 6502, or m68k)",
      "architecture",
    );
  const architecture = family.data;
  const variant = architectureVariantRow(input.architectureVariant);
  if (input.architectureVariant !== undefined && variant === undefined)
    return rejected(
      `architecture_variant must be one of ${ARCHITECTURE_VARIANT_NAMES.join(", ")}`,
      "architecture_variant",
    );
  const conflict = variantSelectionIssue({ ...input, architecture });
  if (conflict !== undefined) return rejected(conflict.message, conflict.field);

  let entry: RawAddress | undefined;
  // The rules above leave the entry out only with a variant and a base.
  if (input.entryPoint !== undefined || variant === undefined) {
    if (typeof input.entryPoint !== "string")
      return rejected(
        "raw-binary format requires entry_point as a hexadecimal address of the form 0x…",
        "entry_point",
      );
    const parsed = parseRawBinaryEntryPoint(input.entryPoint);
    if (!parsed.ok) return rejected(parsed.error, "entry_point");
    entry = parsed.value;
  }
  let base: RawAddress | undefined;
  if (input.baseAddress !== undefined) {
    const parsed = parseAddress(input.baseAddress, "base_address");
    if (!parsed.ok) return rejected(parsed.error, "base_address");
    base = parsed.value;
  }
  if (entry !== undefined && variant !== undefined) {
    // M-profile code runs in Thumb state, so an odd value is an interworking address.
    if (entry.value % 2n !== 0n) {
      const codeAddress = hexAddress(entry.value - 1n);
      return rejected(
        `raw-binary ${variant.name} entry_point ${entry.canonical} is a Thumb interworking address with bit 0 set; its code address is ${codeAddress}`,
        "entry_point",
        {
          entry_point: entry.source,
          code_address: codeAddress,
          isa_mode: variant.isaMode,
          suggestion:
            "Omit entry_point to read Reset from the vector table, or pass code_address as entry_point.",
        },
      );
    }
  } else if (entry !== undefined) {
    const misaligned = misalignedEntry(architecture, entry);
    if (misaligned !== undefined) return misaligned;
  }
  if (!Number.isSafeInteger(input.fileBytes) || input.fileBytes < 1)
    return fileRejected("raw-binary requires at least one file byte");

  // Without a base, file offset 0 maps at the entry.
  const start = base ?? entry;
  if (start === undefined)
    throw new Error("raw-binary admission lost both base and entry");
  const last = start.value + BigInt(input.fileBytes) - 1n;
  if (last > lastAddress(architecture))
    return rejected(
      `raw-binary mapping from ${start.canonical} must fit in the ${architecture} address width`,
      base === undefined ? "entry_point" : "base_address",
    );
  const inImage = (address: bigint): boolean =>
    address >= start.value && address <= last;
  const mapped = `${start.canonical}..${hexAddress(last)}`;
  const shared = {
    baseAddress: start.canonical,
    ...(variant === undefined
      ? {}
      : { architectureVariant: variant.name, entryIsaMode: variant.isaMode }),
  };
  if (entry !== undefined)
    return inImage(entry.value)
      ? ok({
          architecture,
          load: {
            ...shared,
            entryPoint: entry.canonical,
            entrySource: { kind: "caller" },
          },
        })
      : rejected(
          `raw-binary entry_point ${entry.canonical} must lie inside the image mapped at ${mapped}`,
          "entry_point",
        );
  if (variant === undefined)
    throw new Error("raw-binary admission derived an entry without a variant");

  // The table is at the base unless the caller names it.
  const named = input.vectorTableAddress !== undefined;
  const tableField = named ? "vector_table_address" : "base_address";
  let table = start;
  if (named) {
    const parsed = parseAddress(input.vectorTableAddress, tableField);
    if (!parsed.ok) return rejected(parsed.error, tableField);
    table = parsed.value;
  }
  const tableAt = `raw-binary vector table at ${table.canonical}`;
  // Less alignment would admit a table named at its Reset slot, which reads NMI as Reset.
  if (table.value % VECTOR_TABLE_ALIGNMENT !== 0n)
    return rejected(
      `${tableAt} must be ${VECTOR_TABLE_ALIGNMENT}-byte aligned, as VTOR requires${
        named
          ? ""
          : "; it is at base_address unless vector_table_address is given"
      }`,
      tableField,
    );
  if (!inImage(table.value))
    return rejected(
      `${tableAt} must lie inside the image mapped at ${mapped}`,
      tableField,
    );
  const resetAt = hexAddress(table.value + 4n);
  const tableLast = table.value + BigInt(VECTOR_TABLE_READ_BYTES - 1);
  if (tableLast > last)
    return rejected(
      `raw-binary file ends before the Reset vector at ${resetAt}; the vector table at ${table.canonical} needs ${VECTOR_TABLE_READ_BYTES} bytes`,
      // No base moves a table at file offset 0 further from the end.
      named ? tableField : undefined,
    );
  return ok({
    fileOffset: Number(table.value - start.value),
    byteLength: VECTOR_TABLE_READ_BYTES,
    admit: (words) => {
      if (words.byteLength !== VECTOR_TABLE_READ_BYTES)
        return fileRejected(`${tableAt} could not be read in full`);
      // M-profile vector-table words are little-endian.
      const reader = new BinaryReader(bufferView(words), true, "raw-binary");
      const initialStackPointer = hexWord(reader.u32(0));
      const resetWord = reader.u32(4);
      const resetVector = hexWord(resetWord);
      // A raw dump has no format these words can violate: a bad Reset word
      // almost always means a wrong base, table or variant. So each refusal
      // is a load selection that reports the words and blames no one input.
      const refuse = (problem: string) =>
        rejected(
          `raw-binary Reset vector ${resetVector} ${problem}`,
          undefined,
          {
            vector_table_address: table.canonical,
            initial_stack_pointer: initialStackPointer,
            reset_vector: resetVector,
          },
        );
      if (resetWord % 2 === 0)
        return refuse(
          `at ${resetAt} is even; an M-profile Reset handler runs in Thumb state, so bit 0 must be set`,
        );
      const code = BigInt(resetWord - 1);
      const pointsTo = `points to ${hexAddress(code)},`;
      if (!inImage(code))
        return refuse(`${pointsTo} outside the image mapped at ${mapped}`);
      if (code >= table.value && code <= tableLast)
        return refuse(
          `${pointsTo} inside the vector-table words read at ${table.canonical}`,
        );
      return ok({
        architecture,
        load: {
          ...shared,
          entryPoint: hexAddress(code),
          entrySource: {
            kind: "vector-table",
            address: table.canonical,
            resetVector,
            initialStackPointer,
          },
        },
      });
    },
  });
};
