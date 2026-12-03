type CharacterTest = (character: string) => boolean;

export function edgeSpan(
  value: string,
  predicate: CharacterTest,
): { readonly start: number; readonly end: number } {
  let start = 0;
  let end = value.length;
  while (start < end && predicate(value.charAt(start))) start++;
  while (end > start && predicate(value.charAt(end - 1))) end--;
  return { start, end };
}

export function trimTrailing(value: string, predicate: CharacterTest): string {
  let end = value.length;
  while (end > 0 && predicate(value.charAt(end - 1))) end--;
  return value.slice(0, end);
}

export function trimEdges(value: string, predicate: CharacterTest): string {
  const { start, end } = edgeSpan(value, predicate);
  return value.slice(start, end);
}
