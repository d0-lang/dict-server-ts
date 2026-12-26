import { hiragana, isKana } from "@dict/core/kana";
import { lookupKey } from "@dict/core/lookupKey";
import type { LookupResult } from "../common/entries.ts";
import type { Morpheme } from "./analyzer/morpheme.ts";
import { afterWord, type Click } from "./click.ts";
import { segmentsOf, swapped } from "./entryOrder.ts";
import { isOneOf, type Place, placeOf } from "./senseUse.ts";

/**
 * A word the grammar file has as a conjunction and as a particle
 * (`startPhrases`: でも "but" and "even", では "well then" and "in"): the
 * conjunction first where a clause starts, the particle after other words of
 * it (`日本では`), whichever step answered.
 */
export const withClauseStart = (
  c: Click,
  result: LookupResult,
): LookupResult => {
  const first = result.entries[0];
  const key = first === undefined ? "" : lookupKey(first.lemma);
  if (first === undefined || !c.startPhrases.has(key)) return result;
  const run = first.match?.[0];
  const start =
    run === undefined
      ? c.piece.start
      : c.context.lastIndexOf(run, c.piece.start);
  const starts = !afterWord(c.context, start);
  const entries = swapped(
    result.entries,
    key,
    segmentsOf(result),
    ({ pos }) => pos === (starts ? "CCONJ" : "PART"),
    ({ pos }) => pos === (starts ? "PART" : "CCONJ"),
    run,
  );
  return entries === result.entries ? result : { ...result, entries };
};

/** Words between a word and what it is said of: particles, and adverbs (`生活がとても辛い`). */
const BETWEEN = new Set(["ADP", "PART", "SCONJ", "CCONJ", "ADV"]);

/** What the word at `place` is said of: the first morpheme before it, in its clause, that is no particle or adverb. */
const saidOf = (c: Click, { first }: Place): Morpheme | undefined => {
  let end = first.start;
  for (const m of c.words.flat().toReversed()) {
    if (m.end > end) continue;
    if (m.end < end) return undefined;
    // Not a noun that may be an adverb (`毎日が辛い`).
    const tags = [...c.uposOf(m)];
    if (tags.length === 0 || !tags.every((tag) => BETWEEN.has(tag))) return m;
    end = m.start;
  }
  return undefined;
};

/** The reading `lemma` has by its neighbours (`readingUse`: 辛い as つらい before 人生). */
const readingHere = (c: Click, lemma: string): string | undefined => {
  const rules = c.settings.readingUse.filter((rule) => rule.word === lemma);
  if (rules.length === 0) return undefined;
  const place = placeOf(c, lemma);
  return place === undefined
    ? undefined
    : rules.find(
        (rule) =>
          (rule.after === undefined || isOneOf(place.before, rule.after)) &&
          (rule.before === undefined || isOneOf(place.after, rule.before)) &&
          !isOneOf(place.after, rule.notBefore ?? []) &&
          (rule.about === undefined || isOneOf(saidOf(c, place), rule.about)),
      )?.reading;
};

/**
 * A word the analyzer gives a formal reading (`usualReadings`: `私` as
 * わたくし, `一昨日` as いっさくじつ) opens on the entry with the reading
 * people use (わたし, おととい), of the same part of speech.
 */
export const withUsualReading = (
  c: Click,
  result: LookupResult,
): LookupResult => {
  const top = result.entries[0];
  const usual =
    top &&
    (readingHere(c, top.lemma) ??
      c.settings.usualReadings[top.lemma] ??
      c.settings.usualReadings[c.text]);
  // Written in kana (`ニッポン`), the word is its reading.
  if (top === undefined || usual === undefined || isKana(c.text)) return result;
  // A phrase the word is in (`実を言うと` for `実`) stays first.
  if (
    c.settings.usualReadings[top.lemma] === undefined &&
    top.match !== undefined &&
    top.match.join("") !== c.text
  ) {
    return result;
  }
  // Another word it is also a spelling of (`いつ` for `何時`): the word as
  // written.
  if (
    top.lemma !== c.text &&
    c.settings.usualReadings[top.lemma] === undefined
  ) {
    const at = result.entries.findIndex(
      ({ lemma, pron }) =>
        lemma === c.text && hiragana(pron?.reading ?? "") === usual,
    );
    if (at < 0 || result.segments !== undefined) return result;
    return {
      ...result,
      entries: [
        result.entries[at]!,
        ...result.entries.filter((_, i) => i !== at),
      ],
    };
  }
  const entries = swapped(
    result.entries,
    lookupKey(top.lemma),
    segmentsOf(result),
    ({ pos, pron }) =>
      pos === top.pos && hiragana(pron?.reading ?? "") === usual,
    () => true,
    top.match?.[0],
  );
  return entries === result.entries ? result : { ...result, entries };
};
