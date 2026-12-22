import type { DictionaryDb } from "@dict/core/DictionaryDb";
import type { Language } from "@dict/core/language";
import { cleanWord, lookupKey } from "@dict/core/lookupKey";
import { CaseClass, FormSource } from "@dict/core/schema";
import {
  entryIdOf,
  findEntriesByForm,
  type LookupEntry,
  type LookupResult,
} from "../common/entries.ts";

/** Fewest letters the stem may have: shorter ones match by chance. */
const MIN_STEM = 3;

/**
 * The words spelled `lemma`, in lower case, that the dictionary gives no
 * part of speech (`unknown`): not a species' Latin name (`residual`) or a
 * phrase, which don't decline, nor a name.
 */
const untypedIds = (db: DictionaryDb, lemma: string): ReadonlySet<number> =>
  new Set(
    db.$client
      .query<{ id: number }, [string]>(
        `SELECT e.id AS id FROM forms f JOIN entries e ON e.id = f.entry_id
         WHERE f.form = ? AND f.source = ${FormSource.Lemma}
           AND e.source_pos = 'unknown' AND e.case_class = ${CaseClass.Lower}`,
      )
      .all(lemma)
      .map((row) => row.id),
  );

/**
 * A declined form of a word the dictionary gives no part of speech, and so
 * no forms (`untypedEndings`): Latvian `reģistrēti` finds Tēzaurs'
 * `reģistrēts`. A reader asks it last, for a word nothing else finds: the
 * endings are a guess at how the word declines.
 *
 * Undefined when no rule finds a word.
 */
export const untypedResult = (
  db: DictionaryDb,
  rules: Language["untypedEndings"],
  word: string,
): LookupResult | undefined => {
  if (rules.length === 0) return undefined;
  const key = lookupKey(cleanWord(word));
  const found = new Map<number, LookupEntry>();
  for (const rule of rules) {
    for (const ending of rule.endings) {
      if (ending === "" || !key.endsWith(ending)) continue;
      const stem = key.slice(0, key.length - ending.length);
      if ([...stem].length < MIN_STEM) continue;
      const lemma = stem + rule.lemma;
      const ids = untypedIds(db, lemma);
      if (ids.size === 0) continue;
      for (const entry of findEntriesByForm(db, lemma)) {
        const id = entryIdOf(entry);
        if (id !== undefined && ids.has(id)) found.set(id, entry);
      }
    }
  }
  return found.size === 0 ? undefined : { entries: [...found.values()] };
};
