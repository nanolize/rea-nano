import { compareNumber, isInteger, isSafeNumber } from "lossless-json";
import { ownedJsonValueSchema, type JsonValue } from "./jsonValue.js";
import { safeParseJson } from "./safeJson.js";

/** The number a recorded decimal spelling denotes, or null when converting it loses digits. */
export function recordedJsonNumber(source: string): number | null {
  const value = Number(source);
  if (isSafeNumber(source)) return value;
  // lossless-json calls every integer-valued spelling past the safe range
  // unsafe; a non-integer spelling of such a value is still exact when it
  // compares equal to the converted number.
  const exact =
    Number.isInteger(value) &&
    !isInteger(source) &&
    compareNumber(source, String(value)) === 0;
  return exact ? value : null;
}

/** Whether both the recorded spelling and the one JSON writes back are exact. */
export function isExactJsonNumber(
  value: number,
  source: string | undefined,
): boolean {
  if (source === undefined || Object.is(value, -0)) return false;
  if (recordedJsonNumber(source) === null) return false;
  const written = String(value);
  return written === source || recordedJsonNumber(written) !== null;
}

export function parseExactJson(text: string): JsonValue | undefined {
  const parsed = safeParseJson(text, (_key, value, context) => {
    if (typeof value === "number" && !isExactJsonNumber(value, context?.source))
      throw new RangeError("JSON numeric conversion would lose recorded data");
    return value;
  });
  if (!parsed.ok) return undefined;
  const owned = ownedJsonValueSchema.safeParse(parsed.value);
  return owned.success ? owned.data : undefined;
}
