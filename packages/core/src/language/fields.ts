import { Effect, Schema } from "effect";

/** Helpers and small types the `Language` schema's sections share. */

export const strings = Schema.Array(Schema.String);

export const doc = <S extends Schema.Top>(schema: S, description: string): S =>
  schema.annotate({ description }) as S;

/** A key that may be left out, decoding to `value` when it is. */
export const orDefault = <S extends Schema.Top>(
  schema: S,
  value: S["Encoded"],
) => Schema.withDecodingDefaultKey<S>(Effect.succeed(value))(schema);

export const LetterPair = doc(
  Schema.Tuple([Schema.String, Schema.String]),
  "[letter, plain]: running text may write `letter` as `plain` (`ё` as `е`).",
);

/** A grammar feature's name, as in `packages/core/src/features.ts`. */
export const FeatureName = Schema.Literals([
  "Gender",
  "Animacy",
  "Aspect",
  "Number",
  "NounClass",
  "VerbClass",
  "Subcat",
  "AdjClass",
  "VerbForm",
  "Degree",
  "Mood",
  "Participle",
  "Derivation",
  "Elision",
  "Referent",
  "Style",
]);
