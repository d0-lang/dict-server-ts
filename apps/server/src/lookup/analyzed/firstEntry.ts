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
