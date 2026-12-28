import { type UdPos } from "@dict/core/schema";
import { lookupKey } from "@dict/core/lookupKey";
import { type FormRow, formRows } from "../common/forms.ts";
import { contextRules } from "./contextRules.ts";
import { elidedHost } from "./phrases/matcher.ts";
import type { Sentence, Word } from "./sentence.ts";

/**
 * What stands after a preposition in a language whose nouns have no case to
 * find them by (French, Spanish, Italian): the words up to its noun, or an
 * infinitive. In one that has, `nounAfter` finds the noun.
 */

/** The preposition of a word it is merged with or written onto: `à` of `au`, `de` of `d'argent`, `con` of `conmigo`. */
export const prepositionOf = (s: Sentence, { key }: Word): string =>
  s.language.context.prepositionPronouns[key] ??
  contextRules(s.language).contracted(key) ??
  key;

/** It is a preposition merged with an article (`au`, `des`), not only elided (`d'où`). */
const isMerged = (s: Sentence, { key }: Word): boolean =>
  contextRules(s.language).contracted(key) !== undefined &&
  elidedHost(s.language.elision, key) === undefined;

/** A word, or the one an elided word is written onto. */
type Part = { readonly key: string; readonly rows: ReadonlyArray<FormRow> };

const part = (s: Sentence, key: string): Part => ({
  key,
  rows: formRows(s.db, key),
});

/** What a word is first, or the one an elided word is written onto (`era` of `nell'era`). */
export const plainPos = (s: Sentence, { key }: Word): UdPos | undefined =>
  formRows(s.db, elidedHost(s.language.elision, key) ?? key)[0]?.pos;

/** Most words from the preposition to its noun (`dans une très belle voiture`). */
const MAX_AFTER = 4;

/** The words after `preposition` in its clause, elided words taken off. */
const partsAfter = (s: Sentence, preposition: Word): ReadonlyArray<Part> => {
  const { elision } = s.language;
  const own = elidedHost(elision, preposition.key);
  const parts = own === undefined ? [] : [part(s, own)];
  let word = preposition.after;
  while (word !== undefined && parts.length < MAX_AFTER) {
    parts.push(part(s, elidedHost(elision, word.key) ?? word.key));
    word = word.after;
  }
  return parts;
};

const isOneOf = ({ rows }: Part, pos: ReadonlyArray<UdPos>): boolean =>
  rows[0] !== undefined && pos.includes(rows[0].pos);

/** `parts` up to the first that isn't a `pos`, that one too. */
const upTo = (
  parts: ReadonlyArray<Part>,
  pos: ReadonlyArray<UdPos>,
): ReadonlyArray<Part> => {
  const end = parts.findIndex((one) => !isOneOf(one, pos));
  return end < 0 ? parts : parts.slice(0, end + 1);
};

/**
 * The words any of which can be the noun a line names, up to the noun itself
 * (`à la porte`; `a qué hora`, which a line may name `qué` or `hora` for).
 */
export const objectsAfter = (
  s: Sentence,
  preposition: Word,
): ReadonlyArray<Part> =>
  upTo(partsAfter(s, preposition), ["DET", "ADJ", "NUM", "ADV"]);

/**
 * An infinitive follows, with its pronouns and "not" (`de le faire`, `di non
 * farlo`): after a preposition no other verb form does. One that is a noun
 * too is the verb without an article (`à manger`).
 */
export const infinitiveAfter = (s: Sentence, preposition: Word): boolean => {
  const parts = partsAfter(s, preposition);
  const isVerb = (one: Part) => isOneOf(one, ["VERB", "AUX"]);
  const next = parts[0];
  return (
    upTo(parts, ["DET", "PRON", "ADV", "PART"]).some(isVerb) ||
    (next?.rows.some(
      ({ pos, lemma }) => pos === "VERB" && lookupKey(lemma) === next.key,
    ) === true &&
      !isMerged(s, preposition))
  );
};
