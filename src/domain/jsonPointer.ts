export function escapeJsonPointerToken(token: string): string {
  return token.replaceAll("~", "~0").replaceAll("/", "~1");
}

export function unescapeJsonPointerToken(token: string): string {
  return token.replaceAll("~1", "/").replaceAll("~0", "~");
}

export function jsonPointerSyntaxProblem(
  pointer: string,
): "missing-slash" | "invalid-escape" | null {
  if (pointer === "") return null;
  if (pointer[0] !== "/") return "missing-slash";
  return /~[^01]|~$/u.test(pointer) ? "invalid-escape" : null;
}

/** Decoded tokens of a pointer that `jsonPointerSyntaxProblem` admitted. */
export function jsonPointerTokens(pointer: string): string[] {
  if (pointer === "") return [];
  return pointer.slice(1).split("/").map(unescapeJsonPointerToken);
}
