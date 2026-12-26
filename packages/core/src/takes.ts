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
 */
export type Taken = {
  readonly preposition: string;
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
  /^([\p{L}\p{M}]+)(?:\+([a-z]+)(!)?)?(?::(-)?([\p{L}\p{M}]+(?:,[\p{L}\p{M}]+)*))?$/u;

/** `text` read, or undefined when it isn't one. */
export const parseTaken = (text: string): Taken | undefined => {
  const [all, preposition, kase, sure, not, nouns] = TAKEN.exec(text) ?? [];
  if (all === undefined) return undefined;
  const lemmas = nouns?.split(",");
  return {
    preposition: preposition!,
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
