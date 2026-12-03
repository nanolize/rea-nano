/** Two lowercase hex digits, no prefix; `byte` is 0 to 255. */
export function byteToHex(byte: number): string {
  return byte.toString(16).padStart(2, "0");
}
