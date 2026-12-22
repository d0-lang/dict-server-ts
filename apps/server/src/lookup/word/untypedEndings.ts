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
 * Whether a word spelled `lemma`, in lower case, has no part of speech in the
 * dictionary (`unknown`): not a Latin word (`residual`) or a phrase,
 * which don't decline, nor a name.
 */
const isUntyped = (db: DictionaryDb, lemma: string): boolean =>
  db.$client
    .query<{ one: number }, [string]>(
      `SELECT 1 AS one FROM forms f JOIN entries e ON e.id = f.entry_id
       WHERE f.form = ? AND f.source = ${FormSource.Lemma}
         AND e.source_pos = 'unknown' AND e.case_class = ${CaseClass.Lower}
       LIMIT 1`,
    )
    .get(lemma) !== null;

/**
 * A declined form of a word the dictionary gives no part of speech, and so
 * no forms (`untypedEndings`): Latvian `droniem` finds Tēzaurs' `drons`. A
 * reader asks it last, for a word nothing else finds: the endings are a guess
 * at how the word declines.
 *
 * It answers as the dictionary form does, so with the verb of a participle
 * (`traucēti`: `traucēt` "to disturb", then `traucēts`, slang for "stupid")
 * and words spelled alike, but not with another word it is a form of (`rups`
 * of `rupjš`).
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
      if (
        [...stem].length < MIN_STEM ||
        rule.unlessStemEnding.some((end) => stem.endsWith(end))
      ) {
        continue;
      }
      const lemma = stem + rule.lemma;
      if (!isUntyped(db, lemma)) continue;
      for (const entry of findEntriesByForm(db, lemma)) {
        const id = entryIdOf(entry);
        if (id === undefined) continue;
        if (entry.pos === "VERB" || lookupKey(entry.lemma) === lemma) {
          found.set(id, entry);
        }
      }
    }
  }
  return found.size === 0 ? undefined : { entries: [...found.values()] };
};
