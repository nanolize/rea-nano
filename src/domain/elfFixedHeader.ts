import { BinaryReader, hasElfMagic } from "./binaryContainer.js";
import type {
  BinaryArchitecture,
  RawOnlyArchitecture,
} from "./binaryTargetTypes.js";
import { err, ok, type Result } from "./result.js";

/** Families an e_machine can name; arm64_32 exists only as a Mach-O CPU type. */
type ElfArchitecture = Exclude<
  BinaryArchitecture,
  RawOnlyArchitecture | "arm64_32"
>;

/** Fixed header fields as declared, before any admission. */
export interface ElfHeaderFacts {
  readonly elfClass: 32 | 64;
  readonly byteOrder: "little" | "big";
  readonly headerSize: number;
  readonly machine: number;
  readonly type: number;
  readonly flags: number;
  readonly osAbi: number;
  readonly version: number;
  readonly abiVersion: number;
}

export type ElfFixedHeader = Omit<ElfHeaderFacts, "version"> & {
  readonly architecture: ElfArchitecture | null;
};

export const elfFixedHeaderWidth = (elfClass: 32 | 64): 52 | 64 =>
  elfClass === 64 ? 64 : 52;

/**
 * Decode ELF identification and fixed fields without admitting the version or
 * the declared header size.
 *
 * @param bytes A prefix of the file that holds at least the fixed header.
 * @param totalBytes Size of the whole file.
 */
export const readElfHeaderFacts = (
  bytes: Buffer,
  totalBytes = bytes.length,
): Result<ElfHeaderFacts, string> => {
  if (bytes.length >= 4 && !hasElfMagic(bytes)) return err("not an ELF image");
  if (bytes.length < 16) return err("ELF identification is truncated");
  const [classByte, dataByte, identVersion, osAbi, abiVersion] = bytes.subarray(
    4,
    9,
  );
  if (classByte !== 1 && classByte !== 2) return err("unsupported ELF class");
  if (dataByte !== 1 && dataByte !== 2)
    return err("unsupported ELF endianness");
  if (identVersion !== 1) return err("unsupported ELF identification version");
  const wide = classByte === 2;
  const elfClass = wide ? 64 : 32;
  const width = elfFixedHeaderWidth(elfClass);
  if (
    !Number.isSafeInteger(totalBytes) ||
    totalBytes < bytes.length ||
    Math.min(totalBytes, bytes.length) < width
  )
    return err(
      `truncated ELF header: an ELF${elfClass} header needs ${width} bytes; the file has ${totalBytes}`,
    );
  const reader = new BinaryReader(bytes, dataByte === 1, "elf");
  return ok({
    elfClass,
    byteOrder: reader.little ? "little" : "big",
    headerSize: reader.u16(wide ? 52 : 40),
    machine: reader.u16(18),
    type: reader.u16(16),
    flags: reader.u32(wide ? 48 : 36),
    osAbi: osAbi!,
    version: reader.u32(20),
    abiVersion: abiVersion!,
  });
};

/** `readElfHeaderFacts`, then admit the ELF version and the declared header size. */
export const readElfFixedHeader = (
  bytes: Buffer,
  totalBytes = bytes.length,
): Result<ElfFixedHeader, string> => {
  const parsed = readElfHeaderFacts(bytes, totalBytes);
  if (!parsed.ok) return parsed;
  const { version, ...facts } = parsed.value;
  // NVIDIA CUBIN (EM_CUDA, ELFOSABI_CUDA) stores a vendor ABI version in e_version.
  if (version !== 1 && !(facts.machine === 190 && facts.osAbi === 0x33))
    return err("unsupported ELF header version");
  if (
    facts.headerSize < elfFixedHeaderWidth(facts.elfClass) ||
    facts.headerSize > totalBytes
  )
    return err("invalid ELF header size");
  return ok({
    ...facts,
    architecture: elfArchitecture(facts.machine, facts.elfClass) ?? null,
  });
};

const ELF_MACHINES = new Map<number, ElfArchitecture>([
  [3, "x86"],
  [8, "mips"],
  [40, "arm"],
  [62, "x86_64"],
  [94, "xtensa"],
  [164, "hexagon"],
  [183, "arm64"],
  [243, "riscv"],
]);

/**
 * The CPU family an e_machine names. EM_PPC (20) is refused only for ELF64
 * and EM_PPC64 (21) is admitted only for ELF64, so a caller that passes no
 * class still learns the family of a 32-bit PowerPC machine.
 */
export const elfArchitecture = (
  machine: number,
  elfClass?: 32 | 64,
): ElfArchitecture | undefined =>
  machine === 20 || machine === 21
    ? (machine === 21) === (elfClass === 64)
      ? "powerpc"
      : undefined
    : ELF_MACHINES.get(machine);
