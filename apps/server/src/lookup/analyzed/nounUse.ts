import { lookupKey } from "@dict/core/lookupKey";
import type { UdPos } from "@dict/core/schema";
import type { LookupResult } from "../common/entries.ts";
import type { Morpheme } from "./analyzer/morpheme.ts";
import type { Click } from "./click.ts";
import { segmentsOf, swapped } from "./entryOrder.ts";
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
  const inSegments = segmentsOf(result);
  let entries = result.entries;
  for (const key of used) {
    if (!others.has(key))
      entries = swapped(
        entries,
        key,
        inSegments,
        ({ pos }) => pos === first,
        ({ pos }) => pos === second,
        // A piece of the word underlines it: its entries have a `match`.
        entries.find((entry) => lookupKey(entry.lemma) === key)?.match?.[0],
      );
  }
  return entries === result.entries ? result : { ...result, entries };
};
