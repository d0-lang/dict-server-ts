/**
 * What after a word says one of its senses is meant (`senses.takes`), as
 * `languages/<lang>/firstSenses.tsv` writes it: a preposition, and where the
 * preposition alone doesn't tell, its noun's case and which noun.
 *
 *     za              the preposition
 *     za+acc          with a noun that can be in this case
 *     za+acc!         ... and in no other the preposition takes: Polish `za nią`
 *                     is accusative or instrumental ("for her", "after her")
 *     na+loc:gitara   with one of these nouns, split by commas, by lemma;
 *                     `someone` is any person or animal, or a pronoun for one
 *     na+acc:-ucho    with any noun but these
 *     ^an             the sense goes first, not second, where the plain one
 *                     is wrong and no help: German `an jemandem
 *                     vorbeikommen` is "to get past", not "to drop by"
 */
export type Taken = {
  readonly preposition: string;
  /** `^`: its sense goes before the plain one. */
  readonly first?: true;
  /** A label of `formGrammar.cases`. */
  readonly case?: string;
  /** `!`: a form that can be another case the preposition takes says nothing. */
  readonly sure: boolean;
  readonly object?: {
    /** Any but these. */
    readonly not: boolean;
    readonly someone: boolean;
    readonly lemmas: ReadonlySet<string>;
  };
};

/** The word that stands for any person or animal. */
const SOMEONE = "someone";

const TAKEN =
  /^(\^)?([\p{L}\p{M}]+)(?:\+([a-z]+)(!)?)?(?::(-)?([\p{L}\p{M}]+(?:,[\p{L}\p{M}]+)*))?$/u;

/** `text` read, or undefined when it isn't one. */
export const parseTaken = (text: string): Taken | undefined => {
  const [all, first, preposition, kase, sure, not, nouns] =
    TAKEN.exec(text) ?? [];
  if (all === undefined) return undefined;
  const lemmas = nouns?.split(",");
  return {
    preposition: preposition!,
    ...(first === undefined ? {} : { first: true as const }),
    ...(kase === undefined ? {} : { case: kase }),
    sure: sure !== undefined,
    ...(lemmas === undefined
      ? {}
      : {
          object: {
            not: not !== undefined,
            someone: lemmas.includes(SOMEONE),
            lemmas: new Set(lemmas.filter((lemma) => lemma !== SOMEONE)),
          },
        }),
  };
};
