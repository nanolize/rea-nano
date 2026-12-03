export class FifoQueue<T> {
  #slots: (T | undefined)[] = [];
  #first = 0;

  get size(): number {
    return this.#slots.length - this.#first;
  }

  push(item: T): void {
    this.#slots.push(item);
  }

  peek(): T | undefined {
    return this.#slots[this.#first];
  }

  shift(): T | undefined {
    if (this.size === 0) return undefined;
    const item = this.#slots[this.#first];
    this.#slots[this.#first++] = undefined;
    // Dropping the consumed slots once they are half keeps shift amortized O(1).
    if (this.#first * 2 >= this.#slots.length) {
      this.#slots.splice(0, this.#first);
      this.#first = 0;
    }
    return item;
  }

  clear(): void {
    this.#slots = [];
    this.#first = 0;
  }

  toArray(): T[] {
    return this.#slots.slice(this.#first) as T[];
  }
}
