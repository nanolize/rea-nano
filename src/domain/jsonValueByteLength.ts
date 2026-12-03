import type { JsonValue } from "./jsonValue.js";
import { jsonStringByteLength } from "./jsonStringByteLength.js";

/**
 * UTF-8 bytes of the JSON text for `value`, without serializing it. A result
 * above `budget` only says the budget is exceeded.
 */
export function jsonValueByteLength(
  value: JsonValue,
  budget = Number.POSITIVE_INFINITY,
): number {
  if (typeof value === "string") return jsonStringByteLength(value, budget);
  if (value === null || typeof value !== "object")
    return typeof value === "number" && !Number.isFinite(value)
      ? 4
      : String(value).length;
  // Brackets plus one comma between members.
  const enclosing = (count: number): number => 2 + Math.max(0, count - 1);
  if (Array.isArray(value)) {
    let bytes = enclosing(value.length);
    for (const item of value) {
      if (bytes > budget) break;
      bytes += jsonValueByteLength(item, budget - bytes);
    }
    return bytes;
  }
  const keys = Object.keys(value);
  let bytes = enclosing(keys.length);
  for (const key of keys) {
    if (bytes > budget) break;
    bytes += jsonStringByteLength(key, budget - bytes) + 1;
    if (bytes <= budget)
      bytes += jsonValueByteLength(value[key]!, budget - bytes);
  }
  return bytes;
}
