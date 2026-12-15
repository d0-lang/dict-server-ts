import type { Click } from "../click.ts";

/** What kind of word an entry or a morpheme is, by its part of speech: what a part may show. */

/** `entries.source_pos` of entries that name a letter or a syllable, not a word. */
export const LETTERS = new Set(["character", "letter-name", "syllable"]);

/** UD's open classes, and the function words a content word is not (`し` the verb, not the particle). */
export const CONTENT_UPOS = new Set(["NOUN", "PROPN", "VERB", "ADJ", "ADV"]);

export const FUNCTION_UPOS = new Set([
  "PART",
  "PRON",
  "ADP",
  "CCONJ",
  "SCONJ",
  "DET",
  "INTJ",
]);

/** Particles and interjections: words that neither inflect nor name. */
const PARTICLE_UPOS = new Set(["PART", "ADP", "CCONJ", "SCONJ", "INTJ"]);

/**
 * Whether a grammar line of part of speech `pos` may stand for a morpheme
 * the analyzer reads as `upos`: not a line of another kind for a particle
 * or an interjection (`ん` the negative for the `ん` of `行くんだ`).
 */
export const fitsParticle = (upos: ReadonlySet<string>, pos: string): boolean =>
  upos.size === 0 ||
  ![...upos].every((tag) => PARTICLE_UPOS.has(tag)) ||
  pos === "X" ||
  PARTICLE_UPOS.has(pos);

/**
 * Parts of speech a verb's form becomes a word of its own as (`하지만`
 * "but", `다른` "other", `어떻게` "how"): no noun spelled alike (`하지`
 * "summer solstice"), nor a letter or a suffix (`가` "first syllable").
 */
export const LEXICALIZED = new Set([
  "ADV",
  "CCONJ",
  "SCONJ",
  "DET",
  "NUM",
  "PRON",
  "INTJ",
]);

/**
 * A set phrase written as one word, a verb's form with its ending
 * (`안녕하세요` "hello", of `안녕하다` + `-세요`): a word of its own, as a
 * `LEXICALIZED` one is.
 */
export const SET_PHRASE_SOURCE_POS = new Set(["phrase"]);

/**
 * Where an entry of `pos` ranks among a word's entries by the analyzer's
 * reading (`ranksByPos`): by its place among the UD tags the language maps
 * the reading to (a counter's `X` before `NOUN`: `년` "year" before `년`
 * "bitch"), after them when it is none; 0 for all without `ranksByPos`.
 */
export const posRank = (
  c: Click,
  upos: ReadonlySet<string>,
  pos: string,
): number => {
  if (!c.settings.ranksByPos) return 0;
  const at = [...upos].indexOf(pos);
  return at < 0 ? upos.size : at;
};

/** Parts of speech that take endings, so a word with endings keeps only these entries. */
export const INFLECTING = new Set(["VERB", "ADJ", "AUX"]);
