import { types } from "node:util";
import { z } from "zod";
import { isImmutableJsonSnapshot } from "./immutableJson.js";
import { isRecord } from "../kernel/isRecord.js";

/** Deepest nesting a validated JSON value may have; the root is depth 0. */
export const MAX_JSON_DEPTH = 1000;

export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue };

const isJsonContainer = (
  value: JsonValue | undefined,
): value is JsonValue[] | { [key: string]: JsonValue } =>
  typeof value === "object" && value !== null;

/** Structural equality: object keys unordered, arrays ordered, undefined an absent root. */
export function equalJsonValues(
  left: JsonValue | undefined,
  right: JsonValue | undefined,
): boolean {
  if (left === right) return true;
  if (!isJsonContainer(left) || !isJsonContainer(right)) return false;
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right)) return false;
    if (left.length !== right.length) return false;
    for (let index = 0; index < left.length; index++)
      if (!equalJsonValues(left[index], right[index])) return false;
    return true;
  }
  const keys = Object.keys(left);
  return (
    keys.length === Object.keys(right).length &&
    keys.every(
      (key) =>
        Object.prototype.propertyIsEnumerable.call(right, key) &&
        equalJsonValues(left[key], right[key]),
    )
  );
}

const QUOTE = 0x22;
const BACKSLASH = 0x5c;

/** A code unit of a JSON number or literal: a digit, a letter, `+`, `-` or `.`. */
const isTokenUnit = (unit: number): boolean =>
  (unit >= 0x30 && unit <= 0x39) ||
  ((unit | 0x20) >= 0x61 && (unit | 0x20) <= 0x7a) ||
  unit === 0x2b ||
  unit === 0x2d ||
  unit === 0x2e;

/**
 * The values `JSON.parse(source)` would allocate (containers, strings with
 * member names, numbers and literals), counted in one scan and no further than
 * `limit + 1`. Ill-formed text gets an approximate count.
 */
export function countJsonValues(source: string, limit: number): number {
  let count = 0;
  let withinToken = false;
  for (let index = 0; index < source.length; index++) {
    const unit = source.charCodeAt(index);
    const token = isTokenUnit(unit);
    const startsToken = token && !withinToken;
    withinToken = token;
    if (!startsToken && unit !== QUOTE && unit !== 0x7b && unit !== 0x5b)
      continue;
    if (++count > limit) break;
    if (unit !== QUOTE) continue;
    for (index++; index < source.length; index++) {
      const inner = source.charCodeAt(index);
      if (inner === QUOTE) break;
      if (inner === BACKSLASH) index++;
    }
  }
  return count;
}

type OpenContainer = {
  readonly value: object;
  /** Absent for an array, whose members are its indices. */
  readonly keys?: readonly string[];
  readonly depth: number;
  next: number;
};

const VALUES_PER_STEP = 4096;

function* findJsonIssue(root: unknown): Generator<void, string | undefined> {
  const open: OpenContainer[] = [];
  let value = root;
  let depth = 0;
  let untilPause = VALUES_PER_STEP;
  for (;;) {
    if (untilPause-- === 0) {
      untilPause = VALUES_PER_STEP;
      yield;
    }
    if (depth > MAX_JSON_DEPTH)
      return `JSON value exceeds maximum nesting depth of ${MAX_JSON_DEPTH}. This release has no runtime override.`;
    if (typeof value === "number") {
      if (!Number.isFinite(value)) return "JSON numbers must be finite";
    } else if (typeof value === "object" && value !== null) {
      if (types.isProxy(value)) return "JSON values cannot contain proxies";
      if (Array.isArray(value)) open.push({ value, depth, next: 0 });
      else {
        const prototype: unknown = Object.getPrototypeOf(value);
        if (prototype !== Object.prototype && prototype !== null)
          return "JSON objects require ordinary data properties";
        for (const symbol of Object.getOwnPropertySymbols(value))
          if (Object.prototype.propertyIsEnumerable.call(value, symbol))
            return "JSON object keys must be strings";
        open.push({ value, keys: Object.keys(value), depth, next: 0 });
      }
    } else if (
      value !== null &&
      typeof value !== "string" &&
      typeof value !== "boolean"
    )
      return "Invalid JSON value";

    // Find the next member of the innermost container that still has one.
    for (let found = false; !found; ) {
      const container = open.at(-1);
      if (container === undefined) return undefined;
      const { keys } = container;
      const count =
        keys?.length ?? (container.value as readonly unknown[]).length;
      if (container.next >= count) {
        open.pop();
        continue;
      }
      const key = keys === undefined ? container.next : keys[container.next]!;
      container.next++;
      const descriptor = Object.getOwnPropertyDescriptor(container.value, key);
      if (keys === undefined) {
        if (descriptor === undefined || !Object.hasOwn(descriptor, "value"))
          return "JSON arrays require dense data properties without accessors";
      } else {
        if (descriptor?.enumerable !== true) continue;
        if (!Object.hasOwn(descriptor, "value"))
          return "JSON objects cannot contain accessors";
      }
      found = true;
      value = descriptor.value;
      depth = container.depth + 1;
    }
  }
}

const sealedIssues = new WeakMap<object, string | undefined>();

/**
 * Checks that `root` is JSON data no deeper than `MAX_JSON_DEPTH`, pausing
 * after every 4096 values; returns the first problem, or undefined. The
 * answer for a sealed snapshot root is remembered.
 */
export function* jsonValueValidationSteps(
  root: unknown,
): Generator<void, string | undefined> {
  const snapshot =
    typeof root === "object" && root !== null && isImmutableJsonSnapshot(root)
      ? root
      : undefined;
  if (snapshot === undefined) return yield* findJsonIssue(root);
  if (!sealedIssues.has(snapshot))
    sealedIssues.set(snapshot, yield* findJsonIssue(root));
  return sealedIssues.get(snapshot);
}

export function jsonValueValidationIssue(root: unknown): string | undefined {
  const steps = jsonValueValidationSteps(root);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

type DepthLevel = { next: number } & (
  | { readonly items: readonly JsonValue[] }
  | {
      readonly members: { readonly [key: string]: JsonValue };
      readonly keys: readonly string[];
    }
);

/** Whether any value of validated JSON sits deeper than `limit`; the root is depth 0. */
export function jsonValueExceedsDepth(root: JsonValue, limit: number): boolean {
  // One level per open container, so memory follows depth, not size; a
  // member is read only when the walk reaches it.
  const levels: DepthLevel[] = [];
  let value = root;
  for (;;) {
    if (levels.length > limit) return true;
    if (Array.isArray(value)) {
      if (value.length > 0) levels.push({ items: value, next: 0 });
    } else if (isJsonContainer(value)) {
      const keys = Object.keys(value);
      if (keys.length > 0) levels.push({ members: value, keys, next: 0 });
    }
    let level = levels.at(-1);
    while (
      level !== undefined &&
      level.next >= ("items" in level ? level.items : level.keys).length
    ) {
      levels.pop();
      level = levels.at(-1);
    }
    if (level === undefined) return false;
    value =
      "items" in level
        ? level.items[level.next++]!
        : level.members[level.keys[level.next++]!]!;
  }
}

/** Deep copy that owns every data member and never runs a `__proto__` setter. */
function copyJsonValue(value: JsonValue, borrowSealed: boolean): JsonValue {
  if (value === null || typeof value !== "object") return value;
  // Read through `unknown` so the guard cannot narrow `value` to never.
  const candidate: unknown = value;
  if (borrowSealed && isImmutableJsonSnapshot(candidate)) return value;
  if (Array.isArray(value)) {
    const copy: JsonValue[] = [];
    for (let index = 0; index < value.length; index++)
      copy.push(copyJsonValue(value[index]!, borrowSealed));
    return copy;
  }
  const copy: Record<string, JsonValue> = {};
  for (const key of Object.keys(value)) {
    const member = copyJsonValue(value[key]!, borrowSealed);
    if (key === "__proto__")
      Object.defineProperty(copy, key, {
        value: member,
        enumerable: true,
        configurable: true,
        writable: true,
      });
    else copy[key] = member;
  }
  return copy;
}

const validatedJsonValue = z
  .unknown()
  .superRefine((value, context) => {
    const message = jsonValueValidationIssue(value);
    if (message !== undefined)
      context.addIssue({ code: "custom", message, continue: false });
  })
  .transform((value) => value as JsonValue);
// Each stage projects to the unconstrained schema instead of recursing.
validatedJsonValue._zod.toJSONSchema = () => ({});

/** Bounded JSON; sealed subtrees are shared, everything else is copied. */
export const jsonValueSchema = z
  .unknown()
  .nonoptional()
  .pipe(validatedJsonValue)
  .transform((value) => copyJsonValue(value, true));
jsonValueSchema._zod.toJSONSchema = () => ({});

/** Bounded JSON as a detached mutable copy, sealed subtrees included. */
export const detachedJsonValueSchema = z
  .unknown()
  .nonoptional()
  .pipe(validatedJsonValue)
  .transform((value) => copyJsonValue(value, false));
detachedJsonValueSchema._zod.toJSONSchema = () => ({});

/** Bounded JSON the caller owns exclusively, validated without a copy. */
export const ownedJsonValueSchema = z
  .unknown()
  .nonoptional()
  .pipe(validatedJsonValue);
ownedJsonValueSchema._zod.toJSONSchema = () => ({});

const objectValidation = z.custom<Record<string, JsonValue>>(
  isRecord,
  "Expected JSON object",
);
const objectProjection = () => ({ type: "object", additionalProperties: {} });
objectValidation._zod.toJSONSchema = objectProjection;

export const jsonObjectSchema = jsonValueSchema.pipe(objectValidation);
jsonObjectSchema._zod.toJSONSchema = objectProjection;

export const detachedJsonObjectSchema =
  detachedJsonValueSchema.pipe(objectValidation);
detachedJsonObjectSchema._zod.toJSONSchema = objectProjection;

export const ownedJsonObjectSchema =
  ownedJsonValueSchema.pipe(objectValidation);
ownedJsonObjectSchema._zod.toJSONSchema = objectProjection;
