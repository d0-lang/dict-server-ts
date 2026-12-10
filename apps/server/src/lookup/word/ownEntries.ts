import type { DictionaryDb } from "@dict/core/DictionaryDb";
import type { Language } from "@dict/core/language";
import type { LookupResult } from "../common/entries.ts";
import { findEntriesWithCompounds } from "./compounds/lookup.ts";
import { compoundRules } from "./compounds/split.ts";
import { elidedResult } from "./elision.ts";
import { katakanaResult } from "./katakana.ts";
import { negatedResult } from "./negationPrefix.ts";

/** What the sentence says of the word's capitals (`compounds/`), for a language that capitalises nouns. */
export type Capitals = Parameters<typeof findEntriesWithCompounds>[3];

/**
 * The word's own entries, with no sentence around it: by its forms, or by
 * its parts as a compound (`compounds/`), or as the negation and the word it
 * is written onto (`nesanāca`, `negationPrefix.ts`), or as an elided word and
 * the word it is written onto (`l'homme`, `elision.ts`), where the language
 * writes them as one, or by its hiragana spelling (`タマ`, `katakana.ts`).
 * Both readers start from these.
 */
export const ownEntries = (
  db: DictionaryDb,
  language: Language,
  word: string,
  capitals?: Capitals,
): LookupResult => {
  const found = findEntriesWithCompounds(
    db,
    word,
    compoundRules(language),
    capitals,
  );
  const whole =
    negatedResult(db, language.negationPrefix, word, found, (rest) =>
      ownEntries(db, language, rest, capitals),
    ) ??
    katakanaResult(language.katakanaWords, word, found, (spelling) =>
      ownEntries(db, language, spelling, capitals),
    ) ??
    found;
  if (!language.elision) return whole;
  return (
    elidedResult(db, word, whole, (host) =>
      ownEntries(db, language, host, capitals),
    ) ?? whole
  );
};
