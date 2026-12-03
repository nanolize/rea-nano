import { z } from "zod";

/**
 * Presentation facts read by the advertised-schema presenter by schema
 * identity. They never enter the canonical JSON Schema or runtime validation.
 */
export interface SchemaAnnotations {
  /** Present a two-object root union as one object selected by this property's literal value. */
  readonly rootDiscriminator?: string;
  /** A complete producer result passed back unchanged: advertise only its description. */
  readonly completeObservation?: true;
  /** Whether a pattern-only declaration accepts exactly, or more than, its runtime predicate. */
  readonly patternDeclaration?: "exact" | "wider";
  /** Every union alternative is an object, so the advertised root declares `type: "object"`. */
  readonly objectRoot?: true;
}

const registry = z.registry<SchemaAnnotations>();

function annotate<Schema extends z.core.$ZodType>(
  schema: Schema,
  facts: SchemaAnnotations,
): Schema {
  registry.add(schema, { ...registry.get(schema), ...facts });
  return schema;
}

export function schemaAnnotations(
  schema: z.core.$ZodType,
): SchemaAnnotations | undefined {
  return registry.get(schema);
}

type ObjectAlternatives = readonly [z.core.$ZodObject, z.core.$ZodObject];

export function presentRootDiscriminator<
  Schema extends z.ZodUnion<ObjectAlternatives>,
>(schema: Schema, discriminator: keyof z.input<Schema> & string): Schema {
  return annotate(schema, { rootDiscriminator: discriminator });
}

/** Annotates a clone, so `schema` keeps its full advertised form elsewhere. */
export function presentCompleteObservation<Schema extends z.ZodType>(
  schema: Schema,
): Schema {
  const copy = schema.clone();
  registry.add(copy, { completeObservation: true });
  return copy;
}

export function annotatePatternDeclaration<Schema extends z.ZodType>(
  schema: Schema,
  relation: "exact" | "wider",
): Schema {
  return annotate(schema, { patternDeclaration: relation });
}

type ObjectUnion =
  | z.ZodUnion<readonly z.core.$ZodObject[]>
  | z.ZodDiscriminatedUnion<readonly z.core.$ZodObject[]>;

export function presentObjectRoot<Schema extends ObjectUnion>(
  schema: Schema,
): Schema {
  // A union-constrained Schema fails zod's `this`-typed constraint in `annotate`, whose result then widens to $ZodType.
  annotate(schema, { objectRoot: true });
  return schema;
}
