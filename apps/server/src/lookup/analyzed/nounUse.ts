import { lookupKey } from "@dict/core/lookupKey";
import type { LookupEntry, LookupResult } from "../common/entries.ts";
import type { Morpheme } from "./analyzer/morpheme.ts";
import type { Click } from "./click.ts";
import { hasPos } from "./words.ts";

/**
 * A noun the dictionary also has as an adjective (`nounUse`: 危険 "danger",
 * "dangerous"), used as a noun: a particle that marks one comes right after
 * it, or する (危険も, 満足した; not 危険な, 異常に). Its noun entries take the places of
 * its adjective entries before them, whichever step answered, so the
 * popover says "danger" before "dangerous".
 */
export const withNounUse = (c: Click, result: LookupResult): LookupResult => {
  const rule = c.settings.nounUse;
  if (rule === undefined) return result;
  const morphemes = c.words.flat();
  const clicked = new Set([...c.found, ...c.touched.flat()]);
  const marks = (m: Morpheme | undefined, after: Morpheme) =>
    m !== undefined &&
    m.start === after.end &&
    rule.before.some(
      (before) =>
        hasPos(m.pos, before.pos) &&
        (before.surface === undefined || before.surface.includes(m.surface)) &&
        (before.base === undefined ||
          m.bases.some((base) => before.base!.includes(base))),
    );
  const nouns = new Set<string>();
  const others = new Set<string>();
  morphemes.forEach((m, i) => {
    if (!clicked.has(m) || !hasPos(m.pos, rule.pos)) return;
    const used = marks(morphemes[i + 1], m) ? nouns : others;
    for (const base of m.bases) used.add(lookupKey(base));
  });
  // The segments each entry is in: entries trade places only within them.
  const inSegments = (i: number) =>
    (result.segments ?? [])
      .flatMap((s, n) => ((s.entries ?? []).includes(i) ? [n] : []))
      .join();
  let entries = result.entries;
  for (const key of nouns) {
    if (!others.has(key)) entries = nounsFirst(entries, key, inSegments);
  }
  return entries === result.entries ? result : { ...result, entries };
};

/**
 * `entries` with those of lemma `key` that are nouns before those that are
 * adjectives, in the places those held, when an adjective comes first and
 * all are in the same segments. An entry of a longer run (`match`) is
 * another word and stays.
 */
const nounsFirst = (
  entries: ReadonlyArray<LookupEntry>,
  key: string,
  inSegments: (i: number) => string,
): ReadonlyArray<LookupEntry> => {
  const slots = entries.flatMap((entry, i) =>
    lookupKey(entry.lemma) === key &&
    entry.match === undefined &&
    (entry.pos === "NOUN" || entry.pos === "ADJ")
      ? [i]
      : [],
  );
  const first = slots[0];
  if (first === undefined || entries[first]!.pos !== "ADJ") return entries;
  if (!slots.some((i) => entries[i]!.pos === "NOUN")) return entries;
  if (slots.some((i) => inSegments(i) !== inSegments(first))) return entries;
  const moved = [
    ...slots.filter((i) => entries[i]!.pos === "NOUN"),
    ...slots.filter((i) => entries[i]!.pos === "ADJ"),
  ].map((i) => entries[i]!);
  const out = [...entries];
  slots.forEach((slot, n) => {
    out[slot] = moved[n]!;
  });
  return out;
};
