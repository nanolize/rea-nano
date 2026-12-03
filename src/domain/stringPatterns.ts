import { z } from "zod";

import { declaredByPatterns } from "./schemaConstraints.js";

export const IDENTIFIER_PATTERN = /^[A-Za-z][A-Za-z0-9._\x2d]*$/u;

/** Stable evidence identifier: also admits `:` and `/`. */
export const STABLE_IDENTIFIER_PATTERN = /^[A-Za-z][A-Za-z0-9._:\x2f\x2d]*$/u;

// Base64 is declared as separate stack-safe patterns: one regex for alphabet
// and quartets needs a repeated group that overflows V8's regexp stack on
// inputs of tens of mebibytes.
export const BASE64_QUARTET_LENGTH_PATTERN = /^(?:....)*$/;
export const INVALID_BASE64_CHARACTER_PATTERN = /[^A-Za-z0-9+\x2f=]/;
export const INVALID_BASE64_PADDING_PATTERN = /(?:=[^=]|===)/;
export const INVALID_CANONICAL_BASE64_PAD_BITS_PATTERN =
  /(?:[^AQgw]==$|[BCDFGHJKLNOPRSTVWXZabdefhijlmnpqrtuvxyz1235679+\x2f]=$)/;

// In `u` mode a well-formed pair is one code point outside this class.
const UNPAIRED_SURROGATE = /[\uD800-\uDFFF]/u;

/**
 * Refuses unpaired UTF-16 surrogates without advertising a pattern, which
 * RE2 and Rust regex engines cannot compile. The issue has the shape an
 * advertised `.regex` raises.
 */
export function rejectUnpairedSurrogates<Schema extends z.ZodString>(
  schema: Schema,
  message: string,
): Schema {
  return schema.superRefine((value, context) => {
    if (UNPAIRED_SURROGATE.test(value))
      context.addIssue({
        code: "invalid_format",
        format: "regex",
        message,
        input: value,
      });
  });
}

export function isPaddedBase64(value: string): boolean {
  return (
    value.length % 4 === 0 &&
    !INVALID_BASE64_CHARACTER_PATTERN.test(value) &&
    !INVALID_BASE64_PADDING_PATTERN.test(value)
  );
}

export function isCanonicalBase64(value: string): boolean {
  return (
    isPaddedBase64(value) &&
    !INVALID_CANONICAL_BASE64_PAD_BITS_PATTERN.test(value)
  );
}

export const canonicalBase64Schema = declaredByPatterns(
  z.string(),
  isCanonicalBase64,
  {
    matches: [BASE64_QUARTET_LENGTH_PATTERN],
    excludes: [
      INVALID_BASE64_CHARACTER_PATTERN,
      INVALID_BASE64_PADDING_PATTERN,
      INVALID_CANONICAL_BASE64_PAD_BITS_PATTERN,
    ],
    relation: "exact",
  },
  { message: "Expected canonical padded base64", abort: true },
);
