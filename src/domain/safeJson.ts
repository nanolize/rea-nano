import { strictUtf8Decoder } from "./strictUtf8.js";
import { errorMessage } from "../kernel/errorMessage.js";

export type SafeJsonParseResult =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly error: string; readonly cause: unknown };

const failed = (cause: unknown): SafeJsonParseResult => ({
  ok: false,
  error: errorMessage(cause),
  cause,
});

/** Parses complete UTF-8 JSON; malformed bytes fail and a BOM is kept as text. */
export function safeParseUtf8Json(bytes: Uint8Array): SafeJsonParseResult {
  let text: string;
  try {
    text = strictUtf8Decoder("preserve").decode(bytes);
  } catch (cause: unknown) {
    return failed(cause);
  }
  return safeParseJson(text);
}

export function safeParseJson(
  value: string,
  reviver?: (
    key: string,
    value: unknown,
    context?: { readonly source?: string },
  ) => unknown,
): SafeJsonParseResult {
  try {
    return { ok: true, value: JSON.parse(value, reviver) as unknown };
  } catch (cause: unknown) {
    return failed(cause);
  }
}
