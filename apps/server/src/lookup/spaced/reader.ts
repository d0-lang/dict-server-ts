import type { LookupResult } from "../common/entries.ts";
import type { Reader } from "../common/reader.ts";
import { ownEntries } from "../word/ownEntries.ts";
import { collectHits } from "./hits.ts";
import { orderByNeighbours } from "./neighbours.ts";
import { placeHits } from "./place.ts";
import { narrowedByPreposition } from "./prepositionCase.ts";
import { capitalsOf, type Sentence, sentenceOf } from "./sentence.ts";

/**
 * Steps that order or narrow the word's own entries by the words around it,
 * in turn. Each leaves them as they are in a language whose `language.toml`
 * doesn't turn it on.
 */
const OWN_STEPS: ReadonlyArray<
  (s: Sentence, own: LookupResult) => LookupResult
> = [
  // Its neighbours say which entry comes first (`je passe` opens on
  // `passer`).
  (s, own) =>
    orderByNeighbours(s.db, s.language, s.word, s.tokens, s.clicked, own),
  // A preposition before it narrows its case (`у брата`: genitive).
  (s, own) =>
    narrowedByPreposition(s.db, s.language, s.tokens, s.clicked, own),
];

/**
 * The reader of a language written with spaces. In a sentence: the word's
 * own entries (`word/`), as its capitals there say (`sentence.ts`), ordered
 * and narrowed by the words around it (`OWN_STEPS`); then what the sentence
 * adds, found by the features in `hits.ts` (cards, phrases, abbreviations,
 * hyphen-joined words, separable verbs), placed around them (`place.ts`).
 */
export const spacedReader: Reader = {
  alone: ({ db, language, word }) => ownEntries(db, language, word),
  inSentence: (query) => {
    const s = sentenceOf(query);
    const own = OWN_STEPS.reduce(
      (result, step) => step(s, result),
      ownEntries(s.db, s.language, s.word, capitalsOf(s)),
    );
    return placeHits(s, own, collectHits(s));
  },
};
