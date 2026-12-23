import type { Database } from "bun:sqlite";
import { attachedSplits } from "@dict/core/attached";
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
  const posOf = new Map<string, Set<string>>();
  for (const { form, pos } of sqlite
    .query<{ form: string; pos: string }, []>(
      `SELECT DISTINCT f.form AS form, e.pos AS pos
       FROM forms f JOIN entries e ON e.id = f.entry_id
       WHERE f.source NOT IN (${FormSource.Abbreviation}, ${FormSource.Spelled})`,
    )
    .all()) {
    const known = posOf.get(form);
    if (known === undefined) posOf.set(form, new Set([pos]));
    else known.add(pos);
  }
  const split = new Map(counts);
  for (const [word, count] of counts) {
    if (posOf.has(word)) continue;
    let best: { readonly host: string; readonly score: number } | undefined;
    for (const { host, hosts, share } of attachedSplits(attached, word)) {
      const known = posOf.get(host);
      if (known === undefined) continue;
      if (hosts !== undefined && !known.values().some((pos) => hosts.has(pos)))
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
