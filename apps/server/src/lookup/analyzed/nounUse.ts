import { lookupKey } from "@dict/core/lookupKey";
import type { UdPos } from "@dict/core/schema";
import type { LookupEntry, LookupResult } from "../common/entries.ts";
import type { Morpheme } from "./analyzer/morpheme.ts";
import type { Click } from "./click.ts";
import { hasPos, type Settings } from "./words.ts";

/**
 * A noun the dictionary also has as an adjective (危険 "danger",
 * "dangerous"), by what comes right after it. Used as a noun (`nounUse`: a
 * particle that marks one, or する: 危険も, 満足した), its noun entries take
 * the places of its adjective entries before them, whichever step answered,
 * so the popover says "danger" before "dangerous". Used as an adjective
 * (`adjectiveUse`: the copula, 馬鹿な, 暇だ), the other way round.
 */
export const withNounUse = (c: Click, result: LookupResult): LookupResult =>
  putFirst(
    c,
    putFirst(c, result, c.settings.nounUse, "NOUN", "ADJ"),
    c.settings.adjectiveUse,
    "ADJ",
    "NOUN",
  );

/** `result` with the entries of part of speech `first` before those of `second`, of each clicked word `rule` finds used so. */
const putFirst = (
  c: Click,
  result: LookupResult,
  rule: Settings["nounUse"],
  first: UdPos,
  second: UdPos,
): LookupResult => {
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
  const used = new Set<string>();
  const others = new Set<string>();
  morphemes.forEach((m, i) => {
    if (!clicked.has(m) || !hasPos(m.pos, rule.pos)) return;
    const group = marks(morphemes[i + 1], m) ? used : others;
    for (const base of m.bases) group.add(lookupKey(base));
  });
  // The segments each entry is in: entries trade places only within them.
  const inSegments = (i: number) =>
    (result.segments ?? [])
      .flatMap((s, n) => ((s.entries ?? []).includes(i) ? [n] : []))
      .join();
  let entries = result.entries;
  for (const key of used) {
    if (!others.has(key))
      entries = swapped(entries, key, inSegments, first, second);
  }
  return entries === result.entries ? result : { ...result, entries };
};

/**
 * `entries` with those of lemma `key` of part of speech `first` before those
 * of `second`, in the places those held, when one of `second` comes first
 * and all are in the same segments. An entry of a longer run (`match`) is
 * another word and stays.
 */
const swapped = (
  entries: ReadonlyArray<LookupEntry>,
  key: string,
  inSegments: (i: number) => string,
  first: UdPos,
  second: UdPos,
): ReadonlyArray<LookupEntry> => {
  const slots = entries.flatMap((entry, i) =>
    lookupKey(entry.lemma) === key &&
    entry.match === undefined &&
    (entry.pos === first || entry.pos === second)
      ? [i]
      : [],
  );
  const top = slots[0];
  if (top === undefined || entries[top]!.pos !== second) return entries;
  if (!slots.some((i) => entries[i]!.pos === first)) return entries;
  if (slots.some((i) => inSegments(i) !== inSegments(top))) return entries;
  const moved = [
    ...slots.filter((i) => entries[i]!.pos === first),
    ...slots.filter((i) => entries[i]!.pos === second),
  ].map((i) => entries[i]!);
  const out = [...entries];
  slots.forEach((slot, n) => {
    out[slot] = moved[n]!;
  });
  return out;
};
