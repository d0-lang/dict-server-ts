import type { Database } from "bun:sqlite";
import { attachedSplits, splitAllows } from "@dict/core/attached";
import type { Attached } from "@dict/core/language";
import { FormSource } from "@dict/core/schema";

/**
 * Word counts for a language that writes short words onto others
 * (`attached`): the counts are of words as written, so Arabic `والكتاب`
 * "and the book" says how common `الكتاب` is. A word no entry has, that
 * splits into one with an entry, gives it its count; where it splits more
 * ways than one, the word written most by itself takes it. A word with an
 * entry keeps its own (`وجد` "to find", not `و` and `جد`).
 */
export const splitCounts = (
  sqlite: Database,
  attached: Attached,
  counts: ReadonlyMap<string, number>,
): ReadonlyMap<string, number> => {
  type Word = { readonly pos: string; readonly lemma: string };
  const wordsOf = new Map<string, Array<Word>>();
  for (const { form, pos, lemma } of sqlite
    .query<Word & { form: string }, []>(
      `SELECT DISTINCT f.form AS form, e.pos AS pos, e.lemma AS lemma
       FROM forms f JOIN entries e ON e.id = f.entry_id
       WHERE f.source NOT IN (${FormSource.Abbreviation}, ${FormSource.Spelled})`,
    )
    .all()) {
    const known = wordsOf.get(form);
    if (known === undefined) wordsOf.set(form, [{ pos, lemma }]);
    else known.push({ pos, lemma });
  }
  const split = new Map(counts);
  for (const [word, count] of counts) {
    if (wordsOf.has(word)) continue;
    let best: { readonly host: string; readonly score: number } | undefined;
    for (const found of attachedSplits(attached, word)) {
      const { host, share } = found;
      const known = wordsOf.get(host);
      if (!known?.some(({ pos, lemma }) => splitAllows(found, pos, lemma)))
        continue;
      const score = ((counts.get(host) ?? 0) + 1) * share;
      if (best === undefined || score > best.score) best = { host, score };
    }
    if (best !== undefined) {
      split.set(best.host, (split.get(best.host) ?? 0) + count);
    }
  }
  return split;
};
