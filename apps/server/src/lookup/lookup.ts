import type { DictionaryDb } from "@dict/core/DictionaryDb";
import type { Language } from "@dict/core/language";
import type { LookupResult } from "./common/entries.ts";
import { headwordLookup, presentResult } from "./headword.ts";
import { readerFor } from "./reader.ts";
import { findEntriesWithCompounds } from "./word/compounds/lookup.ts";
import { compoundRules } from "./word/compounds/split.ts";

/**
 * A `/v1/lookup` result:
 *
 * 1. A headword with its article or principal parts (`der See`, `likt
 *    (lieku, liku)`: how `see` names it) finds the entries with that
 *    headword, after those spelled so whole (`la une` "the front page"
 *    before the noun `une`).
 * 2. Otherwise the language's reader (`reader.ts`) reads the word, alone or
 *    in the sentence the client sent (`context`).
 * 3. The entries become headwords as the protocol sends them
 *    (`presentResult`).
 */
export const lookupWord = (
  db: DictionaryDb,
  language: Language,
  word: string,
  context?: string,
  at?: number,
): LookupResult => {
  const headword = headwordLookup(language, word);
  if (headword !== undefined) {
    const named = (text: string) =>
      presentResult(
        db,
        language,
        findEntriesWithCompounds(db, text, compoundRules(language)),
      ).entries.filter((entry) => entry.lemma === headword.headword);
    const found = named(headword.word);
    if (found.length > 0) {
      return { entries: [...named(headword.headword), ...found] };
    }
  }
  const reader = readerFor(language);
  const entries =
    context === undefined || context.trim() === ""
      ? reader.alone({ db, language, word })
      : reader.inSentence({ db, language, word, context, at });
  return presentResult(db, language, entries, {
    word,
    ...(context !== undefined ? { context } : {}),
  });
};
