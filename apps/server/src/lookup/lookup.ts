import type { DictionaryDb } from "@dict/core/DictionaryDb";
import type { Language } from "@dict/core/language";
import type { LookupResult } from "./common/entries.ts";
import { articleLookup, presentResult } from "./headword.ts";
import { readerFor } from "./reader.ts";
import { findEntriesWithCompounds } from "./word/compounds/lookup.ts";
import { compoundRules } from "./word/compounds/split.ts";

/**
 * A `/v1/lookup` result:
 *
 * 1. A headword with its article (`der See`, how `see` names it) finds the
 *    entries with that headword.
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
  const article = articleLookup(language, word);
  if (article !== undefined) {
    const found = presentResult(
      db,
      language,
      findEntriesWithCompounds(db, article.word, compoundRules(language)),
    ).entries.filter((entry) => entry.lemma === article.headword);
    if (found.length > 0) return { entries: found };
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
