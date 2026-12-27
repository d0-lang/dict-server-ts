import { lookupKey } from "@dict/core/lookupKey";
import type { LookupResult } from "../common/entries.ts";

/**
 * The entries of a form several words share, with the one it nearly always is
 * first (`usualWords`): `жила` opens on `жити` "to live", not on `жила`
 * "vein", though the vein is spelled so in the dictionary. A split word keeps
 * its order. In a sentence of a language that capitalises nouns, a capital
 * inside it is a noun's, whatever the word usually is (`die Linken`, not
 * `link`), and a word without one is no noun.
 */
export const usualFirst = (
  usual: Readonly<Record<string, string>>,
  word: string,
  own: LookupResult,
  capital?: "inside" | "none",
): LookupResult => {
  const key = lookupKey(word);
  // Not `constructor`, which every object has.
  const named = Object.hasOwn(usual, key) ? usual[key] : undefined;
  if (named === undefined || own.segments !== undefined) return own;
  const [lemma, pos] = named.split(" ");
  const isNoun = pos === "NOUN" || pos === "PROPN";
  if (pos !== undefined && capital === (isNoun ? "none" : "inside")) return own;
  const find = (same: (headword: string) => boolean) =>
    own.entries.findIndex(
      (entry) => same(entry.lemma) && (pos === undefined || entry.pos === pos),
    );
  // `сі́м'я` "seed" and `сім'я` "family" differ in their stress only.
  const exact = find((headword) => headword === lemma);
  const at =
    exact >= 0
      ? exact
      : find((headword) => lookupKey(headword) === lookupKey(lemma!));
  if (at <= 0) return own;
  return {
    ...own,
    entries: [own.entries[at]!, ...own.entries.filter((_, i) => i !== at)],
  };
};
