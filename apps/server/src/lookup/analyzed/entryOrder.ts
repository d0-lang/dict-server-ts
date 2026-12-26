import { lookupKey } from "@dict/core/lookupKey";
import type { LookupEntry, LookupResult } from "../common/entries.ts";

/** The segments each entry of `result` is in: entries trade places only within them. */
export const segmentsOf =
  (result: LookupResult) =>
  (i: number): string =>
    (result.segments ?? [])
      .flatMap((s, n) => ((s.entries ?? []).includes(i) ? [n] : []))
      .join();

/**
 * `entries` with those of lemma `key` that are `first` before those that are
 * `second`, in the places those held, when one of `second` comes first and
 * all are in the same segments. An entry of another run (`match`) than `run`
 * is another word and stays.
 */
export const swapped = (
  entries: ReadonlyArray<LookupEntry>,
  key: string,
  inSegments: (i: number) => string,
  first: (entry: LookupEntry) => boolean,
  second: (entry: LookupEntry) => boolean,
  run?: string,
): ReadonlyArray<LookupEntry> => {
  const slots = entries.flatMap((entry, i) =>
    lookupKey(entry.lemma) === key &&
    entry.match?.[0] === run &&
    (first(entry) || second(entry))
      ? [i]
      : [],
  );
  const top = slots[0];
  if (top === undefined || first(entries[top]!)) return entries;
  if (!slots.some((i) => first(entries[i]!))) return entries;
  if (slots.some((i) => inSegments(i) !== inSegments(top))) return entries;
  const moved = [
    ...slots.filter((i) => first(entries[i]!)),
    ...slots.filter((i) => !first(entries[i]!)),
  ].map((i) => entries[i]!);
  const out = [...entries];
  slots.forEach((slot, n) => {
    out[slot] = moved[n]!;
  });
  return out;
};
