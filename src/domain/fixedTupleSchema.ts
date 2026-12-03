import { z } from "zod";

/**
 * A tuple whose JSON Schema states its length. The union rest schema guides
 * clients that read only `items`; the maximum length admits no rest element.
 */
export function fixedTupleSchema<
  const Items extends readonly [z.ZodType, ...z.ZodType[]],
>(items: Items): z.ZodTuple<Items, z.ZodUnion<Items>> {
  const length = items.length;
  return z
    .tuple(items, z.union(items))
    .check(z.minLength(length), z.maxLength(length));
}
