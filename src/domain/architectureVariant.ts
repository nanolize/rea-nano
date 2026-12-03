import { z } from "zod";

/** An ARM M profile: Thumb-only code, with Reset in word 1 of the vector table. */
const mProfile = <const Label extends string>(label: Label) =>
  ({ architecture: "arm", label, isaMode: "thumb" }) as const;

/**
 * Profiles a caller may name for a headerless image; they are never inferred.
 * Raw-binary admission relies on every row being an M profile.
 */
export const ARCHITECTURE_VARIANTS = {
  "armv6-m": mProfile("ARMv6-M"),
  "armv7-m": mProfile("ARMv7-M"),
  "armv7e-m": mProfile("ARMv7E-M"),
  "armv8-m.base": mProfile("ARMv8-M Baseline"),
  "armv8-m.main": mProfile("ARMv8-M Mainline"),
  "armv8.1-m.main": mProfile("ARMv8.1-M Mainline"),
} as const;

export type ArchitectureVariant = keyof typeof ARCHITECTURE_VARIANTS;

export const ARCHITECTURE_VARIANT_NAMES = Object.keys(
  ARCHITECTURE_VARIANTS,
) as [ArchitectureVariant, ...ArchitectureVariant[]];

export const architectureVariantSchema = z.enum(ARCHITECTURE_VARIANT_NAMES);

export type RawEntryIsaMode =
  (typeof ARCHITECTURE_VARIANTS)[ArchitectureVariant]["isaMode"];

/** The named variant's row with its name, or undefined for any other value. */
export const architectureVariantRow = (name: unknown) => {
  const variant = architectureVariantSchema.safeParse(name);
  return variant.success
    ? { name: variant.data, ...ARCHITECTURE_VARIANTS[variant.data] }
    : undefined;
};

export const RAW_ENTRY_ISA_MODES = [
  "thumb",
] as const satisfies readonly RawEntryIsaMode[];

/** What an entry is: one the caller named, or the Reset handler. */
export const RAW_ENTRY_ROLES = ["entry", "reset"] as const;

/** How admission chose an entry. */
export const RAW_ENTRY_BASES = ["caller", "vector-table"] as const;
