import type {
  ArchitectureVariant,
  RawEntryIsaMode,
} from "./architectureVariant.js";
import type { DolHeader } from "./gamecubeDol.js";
import type { TargetFormat, TargetFormatsOfKind } from "./targetFormats.js";

/** CPU families a header or an explicit raw-binary selection can name. */
export const BINARY_ARCHITECTURES = [
  "x86",
  "x86_64",
  "arm",
  "arm64",
  "arm64_32",
  "mips",
  "6502",
  "riscv",
  "powerpc",
  "m68k",
  "hexagon",
  "xtensa",
] as const;
export type BinaryArchitecture = (typeof BINARY_ARCHITECTURES)[number];

/** Families only a raw-binary selection yields; header detection never does. */
export const RAW_ONLY_ARCHITECTURES = [
  "6502",
  "m68k",
] as const satisfies readonly BinaryArchitecture[];
export type RawOnlyArchitecture = (typeof RAW_ONLY_ARCHITECTURES)[number];

/** ELF header facts of a family whose name alone fixes neither ISA nor ABI. */
export interface ElfFamilyMetadata {
  readonly elfClass: 32 | 64;
  readonly byteOrder: "little" | "big";
  readonly type: number;
  readonly flags: number;
  readonly hasInterpreter?: boolean;
}

/** Admitted headerless load; addresses are canonical lowercase 0x-hex. */
export interface RawBinaryLoad {
  /** Address of file offset 0. */
  readonly baseAddress: string;
  readonly architectureVariant?: ArchitectureVariant;
  readonly entryPoint: string;
  readonly entryIsaMode?: RawEntryIsaMode;
  readonly entrySource: RawBinaryEntrySource;
}

export type RawBinaryEntrySource =
  | { readonly kind: "caller" }
  | Readonly<{
      kind: "vector-table";
      /** Address of word 0. */
      address: string;
      /** Word 1 as read, Thumb bit included. */
      resetVector: string;
      /** Word 0 as read; not validated. */
      initialStackPointer: string;
    }>;

/** Bytes read to map the CodeView RVA and to read either payload. */
export const PE_CODEVIEW_PREFIX_BYTES = 4096;

export type PeCodeViewPath =
  | Readonly<{ pdbPath: string; pdbFileName: string }>
  | Readonly<{
      pdbPath: null;
      pdbFileName: null;
      /** The bytes before the record's NUL; their text encoding is unknown. */
      pdbPathBytesHex: string;
    }>;

export type PeCodeViewRecord = PeCodeViewPath &
  Readonly<{ guid: string | null; age: number }>;

/** Families whose target carries `ElfFamilyMetadata`. */
export const ELF_METADATA_ARCHITECTURES = [
  "mips",
  "riscv",
  "powerpc",
] as const satisfies readonly BinaryArchitecture[];

/** Families with a target variant of their own instead of the generic one. */
export const HEADER_ARCHITECTURE_EXCLUSIONS = [
  ...ELF_METADATA_ARCHITECTURES,
  ...RAW_ONLY_ARCHITECTURES,
  "hexagon",
  "xtensa",
  "arm64_32",
] as const satisfies readonly BinaryArchitecture[];

export type HeaderArchitecture = Exclude<
  BinaryArchitecture,
  (typeof HEADER_ARCHITECTURE_EXCLUSIONS)[number]
>;

/** Consumers switch on `kind`; `message` is for display. */
export type MipsElfLimitation =
  | Readonly<{
      kind: "truncated_section_table";
      offset: number;
      examined: number;
      declared: number;
      message: string;
    }>
  | Readonly<{ kind: "unexamined_declarations"; message: string }>;

export const mipsLimitationMessages = (
  limitations: readonly MipsElfLimitation[] = [],
): readonly string[] => limitations.map(({ message }) => message);

/**
 * Whether the header is an ELF32 ET_EXEC for MIPS-I, MIPS32 or MIPS32r2 that
 * sets no ABI, ASE, machine, FP64, NAN2008, n32 or 32bitmode flag.
 */
export const isRecordlessLegacyMipsExecHeader = ({
  elfClass,
  type,
  flags,
}: ElfFamilyMetadata): boolean =>
  elfClass === 32 &&
  type === 2 &&
  [0, 5, 7].includes(flags >>> 28) &&
  (flags & 0x0ffff760) === 0;

export interface MipsElfMetadata extends ElfFamilyMetadata {
  /** Undefined until inspected; null when no ABI flags record was observed. */
  readonly abiFlags?: MipsAbiFlags | null;
  /** Undefined until inspected; null when no GNU attribute section was observed. */
  readonly gnuAttributes?: MipsGnuAttributes | null;
  /** Declaration sources that could not be read; their records stay unknown. */
  readonly limitations?: readonly MipsElfLimitation[];
  readonly sharedLoad?:
    | Readonly<{
        status: "complete";
        relocationCount: number;
        /** The dynamic table declares DF_1_PIE. */
        declaresPie?: true;
        relocationTypes: readonly number[];
        symbolRelativeCount: number;
        /** Every PT_LOAD, in program-header order. */
        loadAddresses: readonly Readonly<{
          headerIndex: number;
          virtualAddress: number;
        }>[];
        /** Android prelink trailer base; null without a trailer. */
        prelinkBase: number | null;
      }>
    | Readonly<{ status: "unavailable"; reason: string }>;
}

export interface RiscvElfMetadata extends ElfFamilyMetadata {
  /** Undefined until `.riscv.attributes` is inspected. */
  readonly isa?: RiscvIsaDeclaration;
  /** Undefined until the section table is inspected. */
  readonly sectionOverlap?: ElfSectionOverlap;
}

/** An allocated section as declared; address and size are lowercase 0x-hex. */
export interface ElfSectionExtent {
  readonly index: number;
  /** Null when the section-name table was not read. */
  readonly name: string | null;
  readonly address: string;
  readonly size: string;
}

export interface ElfSectionWitness extends ElfSectionExtent {
  readonly nobits: boolean;
  readonly executable: boolean;
}

/**
 * Address ranges an executable section of a fixed-address image shares with
 * another section. `code-reservation` is a NOBITS section that starts with an
 * executable PROGBITS section and covers it, with no other overlap of either.
 */
export type ElfSectionOverlap =
  | { readonly status: "none" }
  | Readonly<{
      status: "code-reservation";
      code: ElfSectionExtent & { readonly offset: string };
      reservation: ElfSectionExtent;
    }>
  | Readonly<{
      status: "unsupported";
      witnesses: readonly [ElfSectionWitness, ElfSectionWitness];
    }>
  | Readonly<{ status: "unavailable"; reason: string }>;

export type RiscvIsaDeclaration =
  | Readonly<{
      status: "declared";
      /** `Tag_RISCV_arch` as declared. */
      arch: string;
      xlen: 32 | 64;
      base: "i" | "e";
      /** In declaration order, without versions. */
      extensions: readonly string[];
    }>
  /** Every section header was examined and none declares the tag. */
  | { readonly status: "absent" }
  | Readonly<{
      status: "unavailable";
      reason: string;
      /** The declared string, when it was read but not understood. */
      arch?: string;
    }>;

/** The 24-byte MIPS ABI flags record as declared. */
export interface MipsAbiFlags {
  readonly version: number;
  readonly isaLevel: number;
  readonly isaRevision: number;
  readonly gprSize: number;
  readonly cpr1Size: number;
  readonly cpr2Size: number;
  readonly fpAbi: number;
  readonly isaExtension: number;
  readonly ases: number;
  readonly flags1: number;
  readonly flags2: number;
}

/** File-scope GNU attributes; null marks a tag the file does not declare. */
export interface MipsGnuAttributes {
  readonly fpAbi: number | null;
  readonly msa: number | null;
}

/** Byte range of a slice inside its universal Mach-O. */
export interface UniversalMachOSlice {
  readonly offset: number;
  readonly size: number;
}

export interface UniversalMachOSliceIdentity extends UniversalMachOSlice {
  readonly cpuType: number;
  readonly cpuSubtype: number;
}

export interface EspFlashTargetSelection {
  /** The caller named the format, so the table scan needs no bootloader. */
  readonly selected: boolean;
  /** Flash address of the dump's first byte; null takes the default. */
  readonly flashOffset: number | null;
  /** Flash address of the partition table; null takes the default. */
  readonly partitionTableOffset: number | null;
}

interface TargetFile {
  readonly path: string;
  readonly sourcePath?: string;
  /** Verbatim selected spelling, when it differs from `path`. */
  readonly callerInputPath?: string;
  /** Selected artifact spelling, which decides name-based hints and companions. */
  readonly artifactSelectedPath?: string;
  /** Info.plist of the Apple bundle the target was resolved from. */
  readonly bundleInfoPlist?: string;
  readonly bundleExecutableSelection?: {
    canonical_path: string;
    layout: "contents" | "root" | "versioned-framework" | "flattened-framework";
    info_plist_sha256: string;
    declared_executable: string;
    version_directory?: string;
    framework?: {
      directory_name: string;
      matches_declared_executable: boolean;
    };
  };
  readonly sha256: string;
}

type Executable<
  Format extends TargetFormat,
  Architecture extends BinaryArchitecture,
  Facts,
> = TargetFile &
  Readonly<{
    kind: "executable";
    format: Format;
    architecture: Architecture;
    availableArchitectures: readonly Architecture[];
  }> &
  Facts;

/** Only a PE has a role or a managed flag. */
type Plain = { readonly executableRole?: never; readonly managed?: never };
type Thin = Plain & { readonly universalSlice?: never };

type NonExecutable<Kind extends string, Format extends TargetFormat> =
  TargetFile & {
    readonly [Key in
      | "architecture"
      | "availableArchitectures"
      | keyof Plain]?: never;
  } & Readonly<{ kind: Kind; format: Format }>;

/** A resolved local target; each variant carries only what its file kind establishes. */
export type BinaryTarget =
  | Executable<"elf", "mips", Plain & { readonly mips: MipsElfMetadata }>
  | Executable<"elf", "riscv", Plain & { readonly riscv: RiscvElfMetadata }>
  | Executable<
      "elf",
      "powerpc",
      Plain & { readonly powerpc: ElfFamilyMetadata }
    >
  | Executable<"elf", "hexagon", Plain>
  | Executable<"elf", "xtensa", Plain>
  | Executable<"mach-o", "arm64_32", Thin>
  | Executable<
      "mach-o" | "elf" | "dos-mz" | "dos-com",
      HeaderArchitecture,
      Thin
    >
  | Executable<
      "mach-o-universal",
      HeaderArchitecture,
      Plain &
        Readonly<{
          /** The range a provider analyzes instead of the container. */
          universalSlice: UniversalMachOSlice;
          /** Validated FAT declarations, when admission supplied them. */
          universalSlices?: readonly UniversalMachOSliceIdentity[];
          universalContainerKind?: "fat32" | "fat64";
        }>
    >
  | Executable<
      "raw-binary",
      HeaderArchitecture | RawOnlyArchitecture,
      Plain & { readonly rawLoad: RawBinaryLoad }
    >
  | (TargetFile &
      Plain &
      Readonly<{
        kind: "executable";
        format: "gamecube-dol";
        /** Fixed by the format; a DOL header names no CPU family. */
        architecture: "powerpc";
        availableArchitectures: readonly ["powerpc"];
        byteOrder: "big";
        bits: 32;
        /** Canonical hex entry from the DOL header. */
        entryPoint: string;
        entryPointSource: "dol-header";
        dol: DolHeader;
      }>)
  | Executable<
      "pe",
      HeaderArchitecture,
      Readonly<{
        /** COFF machine as stored; undefined when unavailable. */
        peMachine?: number;
        executableRole: "application" | "shared-library" | "non-executable";
        /** The PE declares a non-empty CLI header directory. */
        managed: boolean;
        codeView?: PeCodeViewRecord;
      }>
    >
  | (NonExecutable<"database", "analysis-database"> & {
      /** Null when admission could not identify the engine. */
      readonly databaseEngine: "ida" | "hopper" | null;
    })
  | NonExecutable<
      "archive",
      Exclude<TargetFormatsOfKind<"archive">, "esp-flash-image">
    >
  | (NonExecutable<"archive", "esp-flash-image"> & {
      readonly espFlash: EspFlashTargetSelection;
    })
  | NonExecutable<"artifact", TargetFormatsOfKind<"artifact">>;

export const isMachOFormat = (
  format: unknown,
): format is "mach-o" | "mach-o-universal" =>
  format === "mach-o" || format === "mach-o-universal";

/** The selected spelling that decides results; `target.path` stays the identity. */
export const artifactTargetSelectedPath = (target: BinaryTarget): string =>
  (target.kind === "archive" || target.kind === "artifact"
    ? target.artifactSelectedPath
    : undefined) ??
  target.sourcePath ??
  target.path;
