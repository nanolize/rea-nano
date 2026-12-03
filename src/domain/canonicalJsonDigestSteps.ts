import { createHash } from "node:crypto";
import { CanonicalDigestError } from "./canonicalDigest.js";
import type { JsonValue } from "./jsonValue.js";

/** Code units hashed per update, and the longest string escaped in one piece. */
const QUANTUM = 8192;

/** No value is waiting: the innermost open cursor is resumed. */
const RESUME: unique symbol = Symbol("resume");

type Cursor =
  | { readonly text: string; at: number }
  | { readonly items: readonly JsonValue[]; readonly count: number; at: number }
  | {
      readonly members: { readonly [key: string]: JsonValue };
      readonly keys: readonly string[];
      at: number;
      written: number;
    }
  /** The member value that follows a key too long to escape in one piece. */
  | { readonly after: JsonValue };

/**
 * Digest of validated JSON equal to `digestCanonicalValue`, without a
 * document-sized string: yields once after each hashed quantum.
 */
export function* canonicalJsonDigestSteps(
  value: JsonValue,
): Generator<void, string> {
  const hash = createHash("sha256");
  const path = new Set<object>();
  const open: Cursor[] = [];
  const quotedKeys = new Map<string, string>();
  let quotedKeyRoom = QUANTUM;
  let batch = "";
  let hashed = false;
  const write = (part: string): void => {
    batch += part;
    if (batch.length < QUANTUM) return;
    hash.update(batch);
    batch = "";
    hashed = true;
  };
  const quoteKey = (key: string): string => {
    let quoted = quotedKeys.get(key);
    if (quoted === undefined) {
      quoted = JSON.stringify(key);
      if (quoted.length <= quotedKeyRoom) {
        quotedKeys.set(key, quoted);
        quotedKeyRoom -= quoted.length;
      }
    }
    return quoted;
  };

  let next: JsonValue | typeof RESUME = value;
  while (next !== RESUME || open.length > 0) {
    if (hashed) {
      hashed = false;
      yield;
    }
    if (next !== RESUME) {
      const item = next;
      next = RESUME;
      if (typeof item === "string" && item.length > QUANTUM) {
        write('"');
        open.push({ text: item, at: 0 });
      } else if (item === null || typeof item !== "object") {
        if (typeof item === "number" && !Number.isFinite(item))
          throw new CanonicalDigestError(
            Number.isNaN(item) ? "nan" : "infinity",
          );
        write(JSON.stringify(item));
      } else {
        if (path.has(item)) throw new CanonicalDigestError("circular");
        path.add(item);
        if (Array.isArray(item)) {
          write("[");
          open.push({ items: item, count: item.length, at: 0 });
        } else {
          write("{");
          open.push({
            members: item,
            keys: Object.keys(item).sort(),
            at: 0,
            written: 0,
          });
        }
      }
      continue;
    }
    const cursor = open.at(-1);
    if (cursor === undefined) continue;
    if ("after" in cursor) {
      open.pop();
      write(":");
      next = cursor.after;
    } else if ("text" in cursor) {
      const { text } = cursor;
      if (cursor.at === text.length) {
        open.pop();
        write('"');
        continue;
      }
      let end = Math.min(cursor.at + QUANTUM, text.length);
      // A surrogate pair is escaped whole or not at all, so never split one.
      if (
        end < text.length &&
        (text.charCodeAt(end - 1) & 0xfc00) === 0xd800 &&
        (text.charCodeAt(end) & 0xfc00) === 0xdc00
      )
        end--;
      write(JSON.stringify(text.slice(cursor.at, end)).slice(1, -1));
      cursor.at = end;
    } else if ("items" in cursor) {
      if (cursor.at === cursor.count) {
        open.pop();
        path.delete(cursor.items);
        write("]");
        continue;
      }
      const item = cursor.items[cursor.at];
      if (item === undefined)
        throw new TypeError("Canonical JSON digest requires dense JSON arrays");
      if (cursor.at++ > 0) write(",");
      next = item;
    } else {
      const key = cursor.keys[cursor.at];
      if (key === undefined) {
        open.pop();
        path.delete(cursor.members);
        write("}");
        continue;
      }
      cursor.at++;
      const member = cursor.members[key];
      if (member === undefined) continue;
      if (cursor.written++ > 0) write(",");
      if (key.length > QUANTUM) {
        write('"');
        open.push({ after: member }, { text: key, at: 0 });
      } else {
        write(quoteKey(key));
        write(":");
        next = member;
      }
    }
  }
  if (batch !== "") hash.update(batch);
  return hash.digest("hex");
}
