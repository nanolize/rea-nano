import { isUtf8 } from "node:buffer";

/**
 * What a strict decode does with one leading byte order mark:
 * `strip-signature` drops it (the WHATWG default), `preserve` keeps it as
 * U+FEFF so the text matches the caller's bytes and offsets.
 */
export type Utf8BomPolicy = "preserve" | "strip-signature";

/** A new decoder each call (streaming callers need their own); malformed bytes throw a TypeError. */
export function strictUtf8Decoder(bom: Utf8BomPolicy): TextDecoder {
  return new TextDecoder("utf-8", {
    fatal: true,
    ignoreBOM: bom === "preserve",
  });
}

const sharedDecoders = {
  preserve: strictUtf8Decoder("preserve"),
  "strip-signature": strictUtf8Decoder("strip-signature"),
};

export function decodeStrictUtf8(bytes: Uint8Array, bom: Utf8BomPolicy): string {
  // Any policy other than "preserve" strips, as the decoder option itself does.
  const policy = bom === "preserve" ? bom : "strip-signature";
  return sharedDecoders[policy].decode(bytes);
}

export function decodeUtf8PreservingBomOrNull(bytes: Uint8Array): string | null {
  try {
    return decodeStrictUtf8(bytes, "preserve");
  } catch {
    return null;
  }
}

export function isStrictUtf8(bytes: Uint8Array): boolean {
  return isUtf8(bytes);
}
