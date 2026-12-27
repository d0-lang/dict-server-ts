import { lookupKey } from "@dict/core/lookupKey";
import type { LookupResult } from "../common/entries.ts";
import type { Sentence } from "./sentence.ts";

/**
 * The word's own entries without those it has only at the end of a clause
 * (`context.onlyAtEnd`), where it stands before another word: `nicht` is
 * "right?" in `Du kommst, nicht?`, never in `Ich komme nicht`.
 */
export const withoutEndEntries = (
  s: Sentence,
  own: LookupResult,
): LookupResult => {
  const key = lookupKey(s.word);
  const rules = s.language.context.onlyAtEnd.filter(
    ({ word }) => lookupKey(word) === key,
  );
  if (
    rules.length === 0 ||
    own.segments !== undefined ||
    s.clicked.length === 0
  ) {
    return own;
  }
  const clicked = s.clicked.map((i) => s.words[i]!);
  const gone = rules.filter(({ alone }) =>
    clicked.some(
      ({ opensClause, endsClause }) => !endsClause || (alone && !opensClause),
    ),
  );
  const parts = gone.map(({ pos }) => pos);
  const entries = own.entries.filter(({ pos }) => !parts.includes(pos));
  if (entries.length === 0 || gone.length === 0) return own;
  const where = gone.some(({ alone }) => alone)
    ? "as a clause of its own"
    : "at the end of a clause";
  s.because?.(`the ${parts.join(" and ")} is said only ${where}`);
  return { ...own, entries };
};
