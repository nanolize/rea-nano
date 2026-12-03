import { createHash } from "node:crypto";

import { sha256Hex } from "../kernel/sha256Hex.js";

const MESSAGES = {
  nan: "NaN is not allowed",
  infinity: "Infinity is not allowed",
  circular: "Circular reference detected",
};

export class CanonicalDigestError extends Error {
  readonly _tag = "CanonicalDigestError";

  constructor(readonly code: "nan" | "infinity" | "circular") {
    super(MESSAGES[code]);
    this.name = "CanonicalDigestError";
  }
}

/**
 * Writes the canonical JSON text of `value` part by part: object keys in
 * UTF-16 code unit order, `toJSON` honored, array holes left empty. False when
 * the value has no JSON text (undefined, a function or a symbol at the root).
 * The parts and their order are fixed: they decide where the digest cuts its
 * hash updates.
 */
function writeCanonical(
  value: unknown,
  write: (part: string) => void,
  path: Set<object>,
): boolean {
  if (typeof value === "number" && !Number.isFinite(value))
    throw new CanonicalDigestError(Number.isNaN(value) ? "nan" : "infinity");
  if (typeof value !== "object" || value === null) {
    const text: string | undefined = JSON.stringify(value);
    if (text !== undefined) write(text);
    return text !== undefined;
  }
  if (path.has(value)) throw new CanonicalDigestError("circular");
  path.add(value);
  try {
    if ("toJSON" in value && typeof value.toJSON === "function")
      return writeCanonical(value.toJSON(), write, path);
    if (Array.isArray(value)) {
      const items: readonly unknown[] = value;
      const count = items.length;
      write("[");
      for (let index = 0; index < count; index++) {
        if (index > 0) write(",");
        if (!(index in items)) continue;
        const item = items[index];
        writeCanonical(
          item === undefined || typeof item === "symbol" ? null : item,
          write,
          path,
        );
      }
      write("]");
      return true;
    }
    const members = value as Readonly<Record<string, unknown>>;
    let written = 0;
    write("{");
    for (const key of Object.keys(members).sort()) {
      // Stored identities depend on these three reads: an accessor is asked
      // once per test and the text is that of its third answer.
      if (members[key] === undefined || typeof members[key] === "symbol")
        continue;
      const member = members[key];
      if (written++ > 0) write(",");
      write(JSON.stringify(key));
      write(":");
      if (!writeCanonical(member, write, path)) write("undefined");
    }
    write("}");
    return true;
  } finally {
    path.delete(value);
  }
}

/** SHA-256 of the canonical JSON text that identifies stored REA evidence. */
export function digestCanonicalValue(
  value: unknown,
  context = "Comparison",
): string {
  const refuse = (): never => {
    throw new TypeError(`${context} could not canonicalize data`);
  };
  if (typeof value !== "object" || value === null)
    return sha256Hex(serializeCanonicalValue(value) ?? refuse());
  const hash = createHash("sha256");
  let batch = "";
  const flush = (): void => {
    if (batch === "") return;
    hash.update(batch);
    batch = "";
  };
  // Small parts are batched so the hash is not entered once per token; a large
  // part is hashed as is, because joining it would hold a second copy of it.
  const write = (part: string): void => {
    if (part.length >= 8192) {
      flush();
      hash.update(part);
    } else if ((batch += part).length >= 8192) flush();
  };
  if (!writeCanonical(value, write, new Set())) refuse();
  flush();
  return hash.digest("hex");
}

export function serializeCanonicalValue(value: unknown): string | undefined {
  let text = "";
  const written = writeCanonical(
    value,
    (part) => {
      text += part;
    },
    new Set(),
  );
  return written ? text : undefined;
}

export function canonicalJsonSerializer<Value = unknown>(
  failureMessage: string,
): (value: Value) => string {
  return (value) => {
    const text = serializeCanonicalValue(value);
    if (text === undefined) throw new TypeError(failureMessage);
    return text;
  };
}
