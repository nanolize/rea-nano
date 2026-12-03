export interface BoundedList<T> {
  readonly items: readonly T[];
  readonly omitted: number;
}

/** `omitted` adds what an earlier bound already left out. */
export function boundedList<T>(
  items: readonly T[],
  maximum: number,
  omitted = 0,
): BoundedList<T> {
  const excess = Math.max(0, items.length - maximum);
  return { items: items.slice(0, maximum), omitted: omitted + excess };
}

export class BoundedListCollector<T> {
  readonly #kept: T[] = [];
  #omitted = 0;

  constructor(readonly maximum: number) {}

  push(item: T): void {
    if (this.#kept.length < this.maximum) this.#kept.push(item);
    else this.#omitted++;
  }

  /** Whether a kept item equals `item`; omitted items are unknown. */
  retains(item: T): boolean {
    return this.#kept.includes(item);
  }

  toList(): BoundedList<T> {
    return { items: this.#kept.slice(), omitted: this.#omitted };
  }
}

/** The kept items, then `and N more` when any were omitted, all joined by `separator`. */
export function describeBoundedList(
  list: BoundedList<string>,
  separator: string,
): string {
  const parts =
    list.omitted === 0
      ? list.items
      : [...list.items, `and ${String(list.omitted)} more`];
  return parts.join(separator);
}
