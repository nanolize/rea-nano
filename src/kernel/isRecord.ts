type ObjectMembers<T> = Exclude<Extract<T, object>, readonly unknown[]>;

/** Non-null, non-array object; keys, prototype and values are not inspected. */
export function isRecord<T>(
  value: T,
): value is ([ObjectMembers<T>] extends [never] ? T : ObjectMembers<T>) &
  Record<string, unknown>;
export function isRecord(value: unknown): boolean {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
