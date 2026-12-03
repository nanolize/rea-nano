import { invariantViolation } from "./internalInvariant.js";

function requireAmount(what: string, value: number): void {
  if (!Number.isSafeInteger(value) || value < 0)
    throw invariantViolation(
      `Budget ${what} must be a non-negative safe integer, got ${String(value)}`,
    );
}

/**
 * One allowance of a counted resource that a producer charges before it
 * allocates and refunds when it discards a reservation. Amounts are safe
 * non-negative integers; a refused charge changes nothing.
 */
export class Budget {
  #used = 0;

  constructor(readonly maximum: number) {
    requireAmount("maximum", maximum);
  }

  get used(): number {
    return this.#used;
  }

  /** Zero while over-committed. */
  get remaining(): number {
    return Math.max(0, this.maximum - this.#used);
  }

  get overCommitted(): number {
    return Math.max(0, this.#used - this.maximum);
  }

  tryCharge(amount: number): boolean {
    const fits =
      Number.isSafeInteger(amount) && amount >= 0 && amount <= this.remaining;
    if (fits) this.#used += amount;
    return fits;
  }

  charge(amount: number, exhausted: () => Error): void {
    if (!this.tryCharge(amount)) throw exhausted();
  }

  /** Charges even past the maximum and returns the part that did not fit. */
  chargeOverCommitting(amount: number): number {
    requireAmount("charge", amount);
    const shortfall = Math.max(0, amount - this.remaining);
    this.#used += amount;
    return shortfall;
  }

  /**
   * Charges `amount` into a cache. `evict` discards the oldest entry and
   * returns its charged amount, or undefined when none is left. An amount
   * above the maximum evicts nothing.
   */
  chargeEvicting(amount: number, evict: () => number | undefined): boolean {
    if (!Number.isSafeInteger(amount) || amount < 0 || amount > this.maximum)
      return false;
    while (amount > this.remaining) {
      const freed = evict();
      if (freed === undefined) return false;
      this.refund(freed);
    }
    return this.tryCharge(amount);
  }

  /** Refunds what was charged since `mark`, an earlier `used`; never re-charges. */
  restore(mark: number): number {
    const released = Math.max(0, this.#used - mark);
    this.refund(released);
    return released;
  }

  refund(amount: number): void {
    requireAmount("refund", amount);
    this.#used = Math.max(0, this.#used - amount);
  }
}
