import { type UdPos } from "@dict/core/schema";
import { lookupKey } from "@dict/core/lookupKey";
import { type FormRow, formRows, isInfinitive } from "../common/forms.ts";
import { isCutInfinitive } from "../word/attachedPronouns.ts";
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

/** An infinitive, also a reflexive's without its pronoun (`souvenir` of `se souvenir`), or with pronouns written on. */
const isInfinitivePart = (s: Sentence, { key, rows }: Part): boolean =>
  isInfinitive(rows, key) ||
  rows.some(
    ({ pos, lemma }) =>
      pos === "VERB" &&
      contextRules(s.language).isReflexiveLemma(lemma) &&
      lookupKey(lemma).split(/[ ']/u).slice(1).join(" ") === key,
  ) ||
  isCutInfinitive(s.db, s.language, key);

/**
 * An infinitive follows, with its pronouns and "not" (`de le faire`, `di non
 * farlo`; not `de quién eres`). One that is a noun too is the verb without an
 * article (`à manger`).
 */
export const infinitiveAfter = (s: Sentence, preposition: Word): boolean => {
  const parts = partsAfter(s, preposition);
  const verb = upTo(parts, ["DET", "PRON", "ADV", "PART"]).find(
    (one) => one.rows.length === 0 || isOneOf(one, ["VERB", "AUX"]),
  );
  if (verb !== undefined && isInfinitivePart(s, verb)) return true;
  const next = parts[0];
  return (
    next !== undefined &&
    !isMerged(s, preposition) &&
    isInfinitive(next.rows, next.key)
  );
};
