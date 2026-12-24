import type { LookupResult } from "../common/entries.ts";
import type { Reader } from "../common/reader.ts";
import { capitalisedInside } from "../common/tokenize.ts";
import { ownEntries } from "../word/ownEntries.ts";
import { untypedResult } from "../word/untypedEndings.ts";
import { orderAttachedReflexive } from "./attachedReflexives.ts";
import { collectHits } from "./hits.ts";
import { orderByNeighbours } from "./neighbours.ts";
import { orderByPartOfSpeech } from "./partOfSpeech.ts";
import { narrowedByAgreement } from "./agreement.ts";
import { placeHits } from "./place.ts";
import { hyphenWordSplit } from "./hyphenSplit.ts";
import { phraseFormResult } from "./phraseForms.ts";
import {
  narrowedByPreposition,
  orderedByCaseAfter,
} from "./prepositionCase.ts";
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
  // `passer`), and so does its part of speech in the sentence (`une belle
  // maison`: `beau`).
  (s, own) =>
    orderByPartOfSpeech(
      s,
      orderByNeighbours(s.db, s.language, s.word, s.tokens, s.clicked, own),
    ),
  // The verb before it says whose the pronoun written onto it is (`voy a
  // sentarme`).
  orderAttachedReflexive,
  // A preposition before it narrows its case (`у брата`: genitive).
  (s, own) => narrowedByPreposition(s.db, s.language, s.tokens, s.clicked, own),
  // A plural before it says which of its forms it is (`новые книги`).
  (s, own) => narrowedByAgreement(s.db, s.language, s.tokens, s.clicked, own),
  // The case after a preposition says what it means (`в школе` "in", `в
  // школу` "to").
  (s, own) => orderedByCaseAfter(s.db, s.language, s.tokens, s.clicked, own),
];

/**
 * The word's own entries (`word/`), or for a phrase with none as written, the
 * phrase with some words as their lemmas (`phraseForms.ts`).
 */
const ownOrPhrase = (...args: Parameters<typeof ownEntries>): LookupResult => {
  const own = ownEntries(...args);
  return phraseFormResult(args[0], args[2], own) ?? own;
};

/**
 * The reader of a language written with spaces. In a sentence: the word's
 * own entries (`word/`), as its capitals there say (`sentence.ts`), ordered
 * and narrowed by the words around it (`OWN_STEPS`); then what the sentence
 * adds, found by the features in `hits.ts` (cards, constructions, phrases, abbreviations,
 * hyphen-joined words, separable verbs), placed around them (`place.ts`).
 * A hyphen-joined word written onto an elided word is split as a whole
 * (`hyphenSplit.ts`). A word nothing finds may be a form of one without a
 * part of speech (`untypedEndings.ts`), unless its capital says it is a name.
 */
export const spacedReader: Reader = {
  alone: ({ db, language, word }) => {
    const own = ownOrPhrase(db, language, word);
    return own.entries.length > 0
      ? own
      : (untypedResult(db, language.untypedEndings, word) ?? own);
  },
  inSentence: (query) => {
    const s = sentenceOf(query);
    const own = OWN_STEPS.reduce(
      (result, step) => step(s, result),
      ownOrPhrase(s.db, s.language, s.word, capitalsOf(s)),
    );
    const found = hyphenWordSplit(s, placeHits(s, own, collectHits(s)));
    if (
      found.entries.length > 0 ||
      capitalisedInside(s.context, s.tokens, s.clicked)
    ) {
      return found;
    }
    return untypedResult(s.db, s.language.untypedEndings, s.word) ?? found;
  },
};
