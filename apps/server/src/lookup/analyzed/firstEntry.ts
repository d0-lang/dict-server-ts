import { hiragana, isKana } from "@dict/core/kana";
import { lookupKey } from "@dict/core/lookupKey";
import type { LookupResult } from "../common/entries.ts";
import { afterWord, type Click } from "./click.ts";
import { segmentsOf, swapped } from "./entryOrder.ts";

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
  const usual = top && c.settings.usualReadings[top.lemma];
  // Written in kana (`ニッポン`), the word is its reading.
  if (top === undefined || usual === undefined || isKana(c.word)) return result;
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
