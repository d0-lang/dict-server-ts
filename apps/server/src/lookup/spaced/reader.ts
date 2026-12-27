import { isArchaic, type LookupResult } from "../common/entries.ts";
import type { Reader } from "../common/reader.ts";
import { capitalisedInside } from "../common/tokenize.ts";
import { misspelledResult } from "../word/misspellings.ts";
import { ownEntries } from "../word/ownEntries.ts";
import { untypedResult } from "../word/untypedEndings.ts";
import { orderAttachedReflexive } from "./attachedReflexives.ts";
import { collectHits } from "./hits.ts";
import { orderByNeighbours } from "./neighbours.ts";
import { withoutEndEntries } from "./onlyAtEnd.ts";
import { orderByNextWord, readByNextWord } from "./nextWord.ts";
import { nounNext } from "./nounNext.ts";
import { nounBeforeShortForm, nounOrVerb } from "./nounOrVerb.ts";
import { orderByPartOfSpeech } from "./partOfSpeech.ts";
import { narrowedByAgreement } from "./agreement.ts";
import { placeHits } from "./place.ts";
import { hyphenWordSplit } from "./hyphenSplit.ts";
import { phraseFormResult } from "./phraseForms.ts";
import {
  narrowedByPreposition,
  orderedByCaseAfter,
} from "./prepositionCase.ts";
import { sensesByPreposition } from "./prepositionSense.ts";
import { orderByDeterminer } from "./determiners.ts";
import { capitalsOf, type Sentence, sentenceOf } from "./sentence.ts";
import {
  orderParticiple,
  orderVerbFirst,
  orderVerbOpening,
} from "./verbFirst.ts";

/**
 * Steps that order or narrow the word's own entries by the words around it,
 * in turn. Each leaves them as they are in a language whose `language.toml`
 * doesn't turn it on.
 */
const OWN_STEPS: ReadonlyArray<
  (s: Sentence, own: LookupResult) => LookupResult
> = [
  // What it is only at the end of a clause (`nicht?`) goes elsewhere.
  withoutEndEntries,
  // Its neighbours say which entry comes first (`je passe` opens on
  // `passer`), and so does its part of speech in the sentence (`une belle
  // maison`: `beau`).
  (s, own) =>
    orderByPartOfSpeech(
      s,
      orderByNeighbours(
        s.db,
        s.language,
        s.word,
        s.tokens,
        s.clicked,
        own,
        (i) => readByNextWord(s, s.words[i]!),
      ),
    ),
  // It opens the sentence, where the verb stands first (`طلب المدير`: "asked").
  orderVerbFirst,
  // It opens the clause before a pronoun, as only a verb does (`Hast du`).
  orderVerbOpening,
  // It is a participle that makes a tense (`hast du das gelernt?`).
  orderParticiple,
  // Its capital says it is a noun, `ich` before it that it is a verb.
  nounOrVerb,
  // The word after it, or where it stands, tells it from another spelled
  // alike (`من يعمل`: "who", not "from").
  orderByNextWord,
  // Its article says which of the nouns spelled alike it is (`ans Steuer`).
  orderByDeterminer,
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
 * A word whose entries are all archaic, as an old spelling's is ("formerly
 * standard spelling of ..."), opens on the word its spelling stands for
 * (`misspellings`: German `vermißte` is `vermisste`).
 */
const newSpellingFirst = (
  db: Sentence["db"],
  language: Sentence["language"],
  word: string,
  own: LookupResult,
): LookupResult => {
  if (own.segments !== undefined || own.entries.length === 0) return own;
  if (!own.entries.every(isArchaic)) return own;
  const found = misspelledResult(language.misspellings, word, (spelling) =>
    ownEntries(db, language, spelling),
  );
  return found === undefined || found.segments !== undefined
    ? own
    : { ...own, entries: [...found.entries, ...own.entries] };
};

/**
 * The word's own entries (`word/`), or for a phrase with none as written, the
 * phrase with some words as their lemmas (`phraseForms.ts`).
 */
const ownOrPhrase = (...args: Parameters<typeof ownEntries>): LookupResult => {
  const own = newSpellingFirst(args[0], args[1], args[2], ownEntries(...args));
  return phraseFormResult(args[0], args[2], own) ?? own;
};

/** What a word nothing finds may be. */
const lastResort = (
  db: Sentence["db"],
  language: Sentence["language"],
  word: string,
): LookupResult | undefined =>
  untypedResult(db, language.untypedEndings, word) ??
  misspelledResult(language.misspellings, word, (spelling) =>
    ownEntries(db, language, spelling),
  );

/**
 * The reader of a language written with spaces. In a sentence: the word's
 * own entries (`word/`), as its capitals there say (`sentence.ts`), ordered
 * and narrowed by the words around it (`OWN_STEPS`); then what the sentence
 * adds, found by the features in `hits.ts` (cards, constructions, phrases, abbreviations,
 * hyphen-joined words, separable verbs), placed around them (`place.ts`).
 * A hyphen-joined word written onto an elided word is split as a whole
 * (`hyphenSplit.ts`). A word nothing finds may be a form of one without a
 * part of speech (`untypedEndings.ts`), or written with a common mistake
 * (`misspellings.ts`), unless its capital says it is a name.
 */
export const spacedReader: Reader = {
  alone: ({ db, language, word }) => {
    const own = nounBeforeShortForm(
      language,
      word,
      ownOrPhrase(db, language, word),
    );
    return own.entries.length > 0
      ? own
      : (lastResort(db, language, word) ?? own);
  },
  inSentence: (query) => {
    const s = sentenceOf(query);
    const own = OWN_STEPS.reduce(
      (result, step) => step(s, result),
      ownOrPhrase(s.db, s.language, s.word, capitalsOf(s), () => nounNext(s)),
    );
    // The preposition after it says which of its senses is meant (`wyszła za
    // kolegę`: "to get married"), of a reflexive the sentence adds too.
    const found = sensesByPreposition(
      s,
      hyphenWordSplit(s, placeHits(s, own, collectHits(s))),
    );
    if (
      found.entries.length > 0 ||
      capitalisedInside(s.context, s.tokens, s.clicked)
    ) {
      return found;
    }
    return lastResort(s.db, s.language, s.word) ?? found;
  },
};
