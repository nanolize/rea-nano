import { ZIP_PACKAGE_FORMATS } from "./zipPackageFormat.js";

const ofKind = <Kind extends string, Format extends string>(
  kind: Kind,
  formats: readonly Format[],
) =>
  Object.fromEntries(formats.map((format) => [format, kind])) as {
    readonly [Key in Format]: Kind;
  };

/** Every resolved target format with its kind; key order is the catalog order. */
export const BINARY_TARGET_FORMAT_KINDS = {
  ...ofKind("database", ["analysis-database"]),
  ...ofKind("executable", [
    "mach-o",
    "mach-o-universal",
    "elf",
    "pe",
    "dos-mz",
    "dos-com",
    "raw-binary",
    "gamecube-dol",
  ]),
  ...ofKind("archive", [
    ...ZIP_PACKAGE_FORMATS,
    "asar",
    "ines",
    "nds",
    "godot-pck",
    "unityfs",
    "wxapkg",
    "tar",
    "dds",
    "glb",
    "ktx",
    "ktx2",
    "uimage",
    "nso",
    "nro",
    "android-boot-image",
    "android-ota-payload",
    "android-vbmeta",
    "android-sparse-image",
    "ubi-image",
    "iso9660",
    "qualcomm-mbn",
    "dmg",
    "pkg",
    "intel-hex",
    "srec",
    "esp-image",
    "uf2",
    "dfuse",
    "bflt",
    "esp-flash-image",
    "fit",
    "ntfs-mft",
  ]),
  ...ofKind("artifact", [
    "plist",
    "javascript",
    "uefi",
    "sqlite",
    "windows-shortcut",
    "python-pyc",
    "devicetree",
    "deb",
    "source-map",
  ]),
} as const;

type FormatKinds = typeof BINARY_TARGET_FORMAT_KINDS;
export type TargetFormat = keyof FormatKinds;
type TargetKind = FormatKinds[TargetFormat];
export type TargetFormatsOfKind<Kind extends TargetKind> = {
  [Format in TargetFormat]: FormatKinds[Format] extends Kind ? Format : never;
}[TargetFormat];

export const BINARY_TARGET_FORMATS = Object.keys(
  BINARY_TARGET_FORMAT_KINDS,
) as readonly TargetFormat[];

export const targetFormatsOfKind = <Kind extends TargetKind>(
  kind: Kind,
): TargetFormatsOfKind<Kind>[] =>
  BINARY_TARGET_FORMATS.filter(
    (format): format is TargetFormatsOfKind<Kind> =>
      BINARY_TARGET_FORMAT_KINDS[format] === kind,
  );

/** Formats a caller may select explicitly. */
export const TARGET_FORMAT_HINTS = [
  "dos-com",
  "raw-binary",
  "gamecube-dol",
  "esp-flash-image",
] as const satisfies readonly TargetFormat[];
