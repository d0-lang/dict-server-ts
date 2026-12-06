import type { DictionaryDb } from "@dict/core/DictionaryDb";
import type { Language } from "@dict/core/language";
import type { LookupResult } from "./entries.ts";

/** A word to look up, in a language's dictionary. */
export type WordQuery = {
  readonly db: DictionaryDb;
  readonly language: Language;
  readonly word: string;
};

/** A word clicked in a sentence (`context`), at `at` when the client says where. */
export type SentenceQuery = WordQuery & {
  readonly context: string;
  readonly at?: number;
};

/**
 * How a kind of language reads a word: alone, and in the sentence it was
 * clicked in. `lookup/reader.ts` says which languages take which.
 */
export type Reader = {
  /** The word alone: the client sent no sentence. */
  readonly alone: (query: WordQuery) => LookupResult;
  /** The word in its sentence. */
  readonly inSentence: (query: SentenceQuery) => LookupResult;
};
