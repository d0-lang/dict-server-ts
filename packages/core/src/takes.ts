import { lookupKey } from "./lookupKey.ts";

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
 *                     `verb` is an infinitive: Spanish `trata de salir` "to
 *                     try", `trata de la guerra` "to be about"
 *     na+acc:-ucho    with any noun but these
 *     ~por            also after another noun, the verb's object, in a language
 *                     that tells it by its place: Spanish `cambiar un reloj
 *                     por un libro` "to exchange"
 *     ^an             the sense goes first, not second, where the plain one
 *                     is wrong and no help: German `an jemandem
 *                     vorbeikommen` is "to get past", not "to drop by"
 */
export type Taken = {
  readonly preposition: string;
  /** `^`: its sense goes before the plain one. */
  readonly first?: true;
  /** `~`: the verb's object may stand before it. */
  readonly past?: true;
  /** A label of `formGrammar.cases`. */
  readonly case?: string;
  /** `!`: a form that can be another case the preposition takes says nothing. */
  readonly sure: boolean;
  readonly object?: {
    /** Any but these. */
    readonly not: boolean;
    readonly someone: boolean;
    /** An infinitive. */
    readonly verb: boolean;
    /** By `lookupKey`. */
    readonly lemmas: ReadonlySet<string>;
  };
};

/** The word that stands for any person or animal. */
const SOMEONE = "someone";
/** The word that stands for any infinitive. */
const VERB = "verb";

const TAKEN =
  /^(\^)?(~)?([\p{L}\p{M}]+)(?:\+([a-z]+)(!)?)?(?::(-)?([\p{L}\p{M}]+(?:,[\p{L}\p{M}]+)*))?$/u;

/** `text` read, or undefined when it isn't one. */
export const parseTaken = (text: string): Taken | undefined => {
  const [all, first, past, preposition, kase, sure, not, nouns] =
    TAKEN.exec(text) ?? [];
  if (all === undefined) return undefined;
  const lemmas = nouns?.split(",");
  return {
    preposition: preposition!,
    ...(first === undefined ? {} : { first: true as const }),
    ...(past === undefined ? {} : { past: true as const }),
    ...(kase === undefined ? {} : { case: kase }),
    sure: sure !== undefined,
    ...(lemmas === undefined
      ? {}
      : {
          object: {
            not: not !== undefined,
            someone: lemmas.includes(SOMEONE),
            verb: lemmas.includes(VERB),
            lemmas: new Set(
              lemmas
                .filter((lemma) => lemma !== SOMEONE && lemma !== VERB)
                .map(lookupKey),
            ),
          },
        }),
  };
};
