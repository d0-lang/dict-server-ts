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
 *    (liek, lika)`: how `see` names it) finds the entries with that
 *    headword, after those spelled so whole (`la une` "the front page"
 *    before the noun `une`).
 * 2. Otherwise the language's reader (`reader.ts`) reads the word, alone or
 *    in the sentence the client sent (`context`).
 * 3. The entries become headwords as the protocol sends them
 *    (`presentResult`), with how the word is said where the reader knows it
 *    (`spaced/marked.ts`).
 */
export const lookupWord = (
  db: DictionaryDb,
  language: Language,
  word: string,
  context?: string,
  at?: number,
  because?: (reason: string) => void,
): LookupResult => {
  const headword = headwordLookup(language, word);
  if (headword !== undefined) {
    const named = (result: LookupResult) =>
      presentResult(db, language, result).entries.filter(
        (entry) => entry.lemma === headword.headword,
      );
    const found = named(
      findEntriesWithCompounds(db, headword.word, compoundRules(language)),
    );
    if (found.length > 0) {
      // One spelled so whole is no compound to split. It may be found without
      // the article too (`la tête la première` by `tête la première`).
      const whole = named(
        findEntriesWithCompounds(db, headword.headword, undefined),
      );
      const spelledWhole = new Set(whole.map((entry) => JSON.stringify(entry)));
      return {
        entries: [
          ...whole,
          ...found.filter((entry) => !spelledWhole.has(JSON.stringify(entry))),
        ],
      };
    }
  }
  const reader = readerFor(language);
  const entries =
    context === undefined || context.trim() === ""
      ? reader.alone({ db, language, word })
      : reader.inSentence({ db, language, word, context, at, because });
  return {
    ...presentResult(db, language, entries, {
      word,
      ...(context !== undefined ? { context } : {}),
    }),
    ...(entries.marked !== undefined ? { marked: entries.marked } : {}),
  };
};
