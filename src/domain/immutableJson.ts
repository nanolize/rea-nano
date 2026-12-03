import { isProxy } from "node:util/types";

import type { JsonValue } from "./jsonValue.js";

/** Roots (and borrowed members) of snapshots this module finished sealing. */
const sealed = new WeakSet<object>();

const isObject = (value: unknown): value is object =>
  typeof value === "object" && value !== null;

/** A JSON scalar, or an object this module sealed; `Object.freeze` alone does not qualify. */
export function isImmutableJsonSnapshot(value: unknown): value is JsonValue {
  switch (typeof value) {
    case "string":
    case "boolean":
      return true;
    case "number":
      return Number.isFinite(value);
    case "object":
      return value === null || sealed.has(value);
    default:
      return false;
  }
}

/**
 * One own JSON member of a sealed snapshot (an enumerable data property; for
 * an array, an index), marked sealed itself so it can be borrowed on its own.
 */
export function immutableJsonSnapshotMember(
  snapshot: unknown,
  key: string,
): JsonValue | undefined {
  if (!isObject(snapshot) || !sealed.has(snapshot)) return undefined;
  const descriptor = Object.getOwnPropertyDescriptor(snapshot, key);
  if (
    descriptor === undefined ||
    !Object.hasOwn(descriptor, "value") ||
    !descriptor.enumerable
  )
    return undefined;
  if (Array.isArray(snapshot)) {
    // Only the canonical spelling of an index in range names an array member.
    const index = Number(key);
    if (
      !Number.isInteger(index) ||
      index < 0 ||
      index >= snapshot.length ||
      String(index) !== key
    )
      return undefined;
  }
  const member = descriptor.value as JsonValue;
  if (isObject(member)) sealed.add(member);
  return member;
}

/**
 * Whether `parsed` is exactly the sealed `source`: the same own string-keyed
 * data properties, enumerability, prototypes and sharing all the way down, so
 * the source can stand in for it.
 */
export function canBorrowParsedJsonSnapshot<Parsed>(
  source: unknown,
  parsed: Parsed,
): source is Parsed {
  if (!isImmutableJsonSnapshot(source)) return false;
  if (Object.is(source, parsed)) return true;
  const pairs: [unknown, unknown][] = [[source, parsed]];
  const parsedOf = new Map<object, object>();
  const claimed = new Set<object>();
  for (let pair = pairs.pop(); pair !== undefined; pair = pairs.pop()) {
    const [left, right] = pair;
    if (!isObject(left) || !isObject(right)) {
      if (!Object.is(left, right)) return false;
      continue;
    }
    if (
      isProxy(right) ||
      Object.getPrototypeOf(left) !== Object.getPrototypeOf(right)
    )
      return false;
    const counterpart = parsedOf.get(left);
    if (counterpart !== undefined) {
      if (counterpart !== right) return false;
      continue;
    }
    // One parsed object may stand for one source object only.
    if (claimed.has(right)) return false;
    parsedOf.set(left, right);
    claimed.add(right);
    const keys = Reflect.ownKeys(left);
    if (keys.length !== Reflect.ownKeys(right).length) return false;
    for (const key of keys) {
      if (typeof key !== "string") return false;
      const ours = Object.getOwnPropertyDescriptor(left, key);
      const theirs = Object.getOwnPropertyDescriptor(right, key);
      if (
        ours === undefined ||
        theirs === undefined ||
        !Object.hasOwn(ours, "value") ||
        !Object.hasOwn(theirs, "value") ||
        ours.enumerable !== theirs.enumerable
      )
        return false;
      pairs.push([ours.value, theirs.value]);
    }
  }
  return true;
}

function requireOrdinaryPrototype(item: object): void {
  const prototype: unknown = Object.getPrototypeOf(item);
  if (prototype !== Object.prototype && prototype !== null)
    throw new TypeError("Immutable JSON snapshots require ordinary objects");
}

/** Every own string-keyed value of a JSON container, hidden properties included. */
function ownValues(item: object): unknown[] {
  if (isProxy(item))
    throw new TypeError("Immutable JSON snapshots cannot contain proxies");
  if (!Array.isArray(item)) requireOrdinaryPrototype(item);
  else
    for (let index = 0; index < item.length; index++)
      if (!Object.hasOwn(item, index))
        throw new TypeError(
          "Immutable JSON snapshots cannot contain sparse arrays",
        );
  return Object.getOwnPropertyNames(item).map((name): unknown => {
    const descriptor = Object.getOwnPropertyDescriptor(item, name);
    if (descriptor === undefined || !Object.hasOwn(descriptor, "value"))
      throw new TypeError("Immutable JSON snapshots cannot contain accessors");
    return descriptor.value;
  });
}

/**
 * Checks everything reachable from `root` depth first, taking the last
 * property of each container first. The returned function makes up to
 * `budget` visits (a value, or leaving a container) and says whether the walk
 * is complete. `entered` runs once a container passed its own checks, `left`
 * once everything below it did.
 */
function snapshotWalk(
  root: unknown,
  entered: (item: object) => void,
  left: (item: object) => void,
): (budget: number) => boolean {
  const path = new Set<object>();
  const finished = new Set<object>();
  const open: { readonly item?: object; readonly pending: unknown[] }[] = [
    { pending: [root] },
  ];
  return (budget) => {
    for (let visits = 0; ; visits++) {
      const container = open.at(-1);
      if (container === undefined) return true;
      if (container.pending.length === 0) {
        if (container.item === undefined) return true;
        if (visits === budget) return false;
        open.pop();
        path.delete(container.item);
        finished.add(container.item);
        left(container.item);
        continue;
      }
      if (visits === budget) return false;
      const item = container.pending.pop();
      if (isImmutableJsonSnapshot(item)) continue;
      if (!isObject(item))
        throw new TypeError("Immutable JSON snapshots require JSON values");
      if (path.has(item))
        throw new TypeError(
          "Immutable JSON snapshots cannot contain circular references",
        );
      if (finished.has(item)) continue;
      path.add(item);
      open.push({ item, pending: ownValues(item) });
      entered(item);
    }
  };
}

const VISITS_PER_STEP = 4096;

const markSealed = (value: unknown): void => {
  if (isObject(value)) sealed.add(value);
};

const ignore = (): void => {};

/**
 * Seals a parsed JSON value the caller owns. Nothing is frozen unless the
 * whole value passes, so a refused value is left as it was.
 */
export function freezeJsonSnapshot<T extends JsonValue>(value: T): T {
  const containers: object[] = [];
  snapshotWalk(value, ignore, (item) => containers.push(item))(Infinity);
  for (const item of containers) Object.freeze(item);
  markSealed(value);
  return value;
}

/**
 * Seals a freshly parsed tree in key order, freezing each container as it is
 * left, so a refused tree can stay partly frozen. Shared subtrees are sealed
 * once; containers already sealed are reused.
 */
export function freezeOwnedJsonTreeSnapshot<T extends JsonValue>(
  value: T,
): T {
  const path = new Set<object>();
  const finished = new WeakSet<object>();
  const open: {
    readonly item: object;
    /** Absent for an array, whose members are its indices. */
    readonly keys?: readonly string[];
    next: number;
  }[] = [];
  const enter = (item: unknown): void => {
    if (isImmutableJsonSnapshot(item)) return;
    if (!isObject(item))
      throw new TypeError("Immutable JSON snapshots require JSON values");
    if (finished.has(item)) return;
    if (isProxy(item))
      throw new TypeError("Immutable JSON snapshots cannot contain proxies");
    if (path.has(item))
      throw new TypeError(
        "Immutable JSON snapshots cannot contain circular references",
      );
    if (Array.isArray(item)) open.push({ item, next: 0 });
    else {
      requireOrdinaryPrototype(item);
      open.push({ item, keys: Object.keys(item), next: 0 });
    }
    path.add(item);
  };
  enter(value);
  for (let top = open.at(-1); top !== undefined; top = open.at(-1)) {
    const { item, keys } = top;
    const count = keys?.length ?? (item as readonly unknown[]).length;
    if (top.next >= count) {
      Object.freeze(item);
      path.delete(item);
      finished.add(item);
      open.pop();
      continue;
    }
    const key = keys === undefined ? top.next : keys[top.next]!;
    const descriptor = Object.getOwnPropertyDescriptor(item, key);
    if (descriptor === undefined || !Object.hasOwn(descriptor, "value"))
      throw new TypeError(
        keys === undefined
          ? "Owned JSON trees require dense data arrays"
          : "Immutable JSON snapshots cannot contain accessors",
      );
    top.next++;
    enter(descriptor.value);
  }
  markSealed(value);
  return value;
}

/**
 * Seals JSON the caller owns, yielding between bounded batches of visits.
 * Each container is frozen as soon as it is checked, so an abandoned or
 * refused value can stay partly frozen; only completion marks it sealed.
 */
export function* freezeOwnedJsonSnapshotSteps<T extends JsonValue>(
  value: T,
): Generator<void, T> {
  const advance = snapshotWalk(value, (item) => Object.freeze(item), ignore);
  // The visit that follows a pause belongs to the next batch as well.
  for (let budget = VISITS_PER_STEP; !advance(budget); budget = VISITS_PER_STEP + 1)
    yield;
  markSealed(value);
  return value;
}
