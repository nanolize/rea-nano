/**
 * Locale-independent order by Unicode code point: the difference of the first
 * code points that differ, otherwise -1, 0 or 1 by which string ends first.
 */
export function compareUnicodeCodePoints(left: string, right: string): number {
  // Equal code points take equal code units, so one index serves both strings.
  let index = 0;
  while (index < left.length && index < right.length) {
    const leftPoint = left.codePointAt(index) ?? 0;
    const difference = leftPoint - (right.codePointAt(index) ?? 0);
    if (difference !== 0) return difference;
    index += leftPoint > 0xffff ? 2 : 1;
  }
  if (index < right.length) return -1;
  return index < left.length ? 1 : 0;
}

/**
 * A JSON tuple key for deduplication and sorting; unlike a NUL join it keeps
 * component boundaries. JSON rules apply: an undefined element becomes null.
 */
export function compositeKey(parts: readonly unknown[]): string {
  return JSON.stringify(parts);
}
