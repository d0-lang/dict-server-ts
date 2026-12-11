import type { DictionaryDb } from "@dict/core/DictionaryDb";
import { lookupKey } from "@dict/core/lookupKey";
import { formRows } from "../common/forms.ts";
import { findEntriesByForm, type LookupResult } from "../common/entries.ts";

/** Most words in a phrase read this way. */
const MAX_WORDS = 5;

/** Most spellings tried for one phrase. */
const MAX_SPELLINGS = 32;

/**
 * A phrase of several words looked up whole with no entry under that
 * spelling, read with some of its words as their lemmas: `moyens de
 * transports` is `moyen de transport`, whose forms list `moyens de transport`
 * only. Spellings that change fewer words come first, and only entries of
 * several words count, so the phrase never opens on one of its words.
 * Undefined when the phrase has entries as written, or none this way.
 */
export const phraseFormResult = (
  db: DictionaryDb,
  word: string,
  whole: LookupResult,
): LookupResult | undefined => {
  if (whole.entries.length > 0) return undefined;
  const words = lookupKey(word).split(/\s+/u).filter(Boolean);
  if (words.length < 2 || words.length > MAX_WORDS) return undefined;
  // Each word as written, then as each of its lemmas of one word.
  const readings = words.map((key) => [
    ...new Set([
      key,
      ...formRows(db, key)
        .map((row) => lookupKey(row.lemma))
        .filter((lemma) => !lemma.includes(" ")),
    ]),
  ]);
  let spellings: Array<{ words: Array<string>; changed: number }> = [
    { words: [], changed: 0 },
  ];
  for (const options of readings) {
    spellings = spellings.flatMap(({ words, changed }) =>
      options.map((reading, i) => ({
        words: [...words, reading],
        changed: changed + (i === 0 ? 0 : 1),
      })),
    );
  }
  // Sorted before the cut, so a spelling that changes only the first word
  // is not dropped for ones that change several.
  spellings.sort((a, b) => a.changed - b.changed);
  for (const { words: spelled, changed } of spellings.slice(0, MAX_SPELLINGS)) {
    if (changed === 0) continue;
    const entries = findEntriesByForm(db, spelled.join(" ")).filter((entry) =>
      entry.lemma.includes(" "),
    );
    if (entries.length > 0) return { entries };
  }
  return undefined;
};
