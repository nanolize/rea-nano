/** Control characters JSON writes as a two-byte escape; the rest are `\uXXXX`. */
const SHORT_ESCAPES = [0x08, 0x09, 0x0a, 0x0c, 0x0d];

/**
 * UTF-8 bytes of the JSON string for `value`, quotes included, without
 * serializing it. A result above `budget` only says the budget is exceeded.
 */
export function jsonStringByteLength(
  value: string,
  budget = Number.POSITIVE_INFINITY,
): number {
  const length = value.length;
  let bytes = 2;
  let index = 0;
  // Text up to the first escaped or surrogate unit has its plain UTF-8 length.
  if (length >= 1024 && length + 2 <= budget) {
    const plainEnd = value.search(/["\\\u0000-\u001f\ud800-\udfff]/);
    const plain = plainEnd < 0 ? value : value.slice(0, plainEnd);
    const plainBytes = Buffer.byteLength(plain, "utf8") + 2;
    if (plainBytes <= budget) {
      bytes = plainBytes;
      index = plain.length;
    }
  }
  while (index < length && bytes <= budget) {
    const unit = value.charCodeAt(index++);
    if (unit === 0x22 || unit === 0x5c) bytes += 2;
    else if (unit < 0x20) bytes += SHORT_ESCAPES.includes(unit) ? 2 : 6;
    else if (unit < 0x80) bytes += 1;
    else if (unit < 0x800) bytes += 2;
    else if ((unit & 0xf800) !== 0xd800) bytes += 3;
    else if (unit < 0xdc00 && (value.charCodeAt(index) & 0xfc00) === 0xdc00) {
      bytes += 4;
      index++;
    } else bytes += 6;
  }
  return bytes;
}
