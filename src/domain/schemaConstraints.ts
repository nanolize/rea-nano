import { z } from "zod";

import { annotatePatternDeclaration } from "./schemaAnnotations.js";

// Each helper adds a runtime check Zod lacks together with the JSON Schema
// keyword that declares it, so projections state what parsing enforces.

type Primitive = string | number | boolean;

/** Declared as `uniqueItems`. */
export function distinctItems<
  Schema extends z.ZodArray<z.ZodType<Primitive>>,
>(schema: Schema, message: string): Schema {
  return schema
    .refine((items) => items.length === new Set(items).size, { message })
    .meta({ uniqueItems: true });
}

/** Declared as `not: { enum }`. */
export function excludedValues<Schema extends z.ZodType<Primitive>>(
  schema: Schema,
  values: readonly Primitive[],
  message: string,
): Schema {
  return schema
    .refine((value) => !values.includes(value), { message })
    .meta({ not: { enum: [...values] } });
}

/**
 * Bounds a string by code points, the unit JSON Schema `maxLength` counts
 * (Zod's `.max()` counts UTF-16 units). Aborts, so later checks never see an
 * oversized value.
 */
export function maxCodePoints(
  schema: z.ZodString,
  maximum: number,
  message: string,
): z.ZodString {
  // Reads at most one code point past the maximum of an oversized string.
  const fits = (value: string): boolean => {
    const codePoints = value[Symbol.iterator]();
    for (let allowed = maximum; allowed >= 0; allowed--)
      if (codePoints.next().done) return true;
    return false;
  };
  return schema
    .refine(fits, { message, abort: true })
    .meta({ maxLength: maximum });
}

export interface PresenceRule<Field extends string> {
  /** The property that triggers the rule when present. */
  readonly when: Field;
  /** Trigger only when `when` holds exactly this value. */
  readonly equals?: Primitive;
  readonly requires: Field;
  /** The required property must hold exactly this value. */
  readonly requiresValue?: Primitive;
  readonly message: string;
  /** Issue path; defaults to `when`. */
  readonly path?: Field;
}

type Declaration = Record<string, unknown>;

function presenceDeclaration(
  rules: readonly PresenceRule<string>[],
): Declaration {
  const dependentRequired: Record<string, string[]> = {};
  const conditionals: Declaration[] = [];
  for (const { when, equals, requires, requiresValue } of rules) {
    if (equals === undefined && requiresValue === undefined) {
      (dependentRequired[when] ??= []).push(requires);
      continue;
    }
    // Key order is part of the advertised schema text.
    const condition: Declaration =
      equals === undefined ? {} : { properties: { [when]: { const: equals } } };
    condition["required"] = [when];
    const consequence: Declaration = { required: [requires] };
    if (requiresValue !== undefined)
      consequence["properties"] = { [requires]: { const: requiresValue } };
    conditionals.push({ if: condition, then: consequence });
  }
  const [only, ...others] = conditionals;
  return {
    ...(Object.keys(dependentRequired).length > 0 ? { dependentRequired } : {}),
    ...(others.length > 0 ? { allOf: conditionals } : only),
  };
}

/**
 * Requires properties together; declared as `dependentRequired`, or as
 * `if`/`then` for a rule keyed on or requiring a value. Issues follow the
 * rule order.
 */
export function requirePresence<
  Schema extends z.ZodObject,
  Field extends keyof z.output<Schema> & string,
>(schema: Schema, rules: readonly PresenceRule<Field>[]): Schema {
  return schema
    .superRefine((parsed, context) => {
      const value = parsed as Record<string, unknown>;
      for (const rule of rules) {
        const trigger = value[rule.when];
        const required = value[rule.requires];
        const applies =
          trigger !== undefined &&
          (rule.equals === undefined || trigger === rule.equals);
        const satisfied =
          rule.requiresValue === undefined
            ? required !== undefined
            : required === rule.requiresValue;
        if (applies && !satisfied)
          context.addIssue({
            code: "custom",
            path: [rule.path ?? rule.when],
            message: rule.message,
          });
      }
    })
    .meta(presenceDeclaration(rules));
}

export interface PatternDeclaration {
  /** Patterns every accepted string matches. */
  readonly matches?: readonly RegExp[];
  /** Patterns no accepted string matches. */
  readonly excludes?: readonly RegExp[];
  /** `exact`: the patterns accept what the predicate does; `wider`: they admit more. */
  readonly relation: "exact" | "wider";
}

/** The pattern source, which JSON Schema can only state for flags `u` or none. */
function declaredPattern({ source, flags }: RegExp): string {
  if (flags !== "" && flags !== "u")
    throw new TypeError(
      `Pattern /${source}/${flags} has flags JSON Schema cannot declare`,
    );
  return source;
}

/** Declares the pattern a token grammar accepts; adds no runtime check. */
export function declaredTokenPattern<Schema extends z.ZodString>(
  schema: Schema,
  pattern: RegExp,
): Schema {
  return schema.meta({ pattern: declaredPattern(pattern) });
}

export function declaredByPatterns<Schema extends z.ZodString>(
  schema: Schema,
  predicate: (value: string) => boolean,
  declaration: PatternDeclaration,
  check: { readonly message: string; readonly abort?: boolean },
): Schema {
  const { matches = [], excludes = [], relation } = declaration;
  const allOf = [
    ...matches.map((expression) => ({ pattern: declaredPattern(expression) })),
    ...excludes.map((expression) => ({
      not: { pattern: declaredPattern(expression) },
    })),
  ];
  // An empty `allOf` is invalid JSON Schema.
  if (allOf.length === 0)
    throw new TypeError("A pattern declaration needs at least one pattern");
  return annotatePatternDeclaration(
    schema.refine(predicate, check).meta({ allOf }) as Schema,
    relation,
  );
}

/**
 * Declares text as a JSON document, with the schema of its content when
 * known. `content*` keywords annotate only, so parsing adds no check.
 */
export function jsonDocumentText<Schema extends z.ZodString>(
  schema: Schema,
  contentSchema?: Record<string, unknown>,
): Schema {
  return schema.meta(
    contentSchema === undefined
      ? { contentMediaType: "application/json" }
      : { contentMediaType: "application/json", contentSchema },
  );
}
