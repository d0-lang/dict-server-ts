import { isArchaic, type LookupResult } from "../common/entries.ts";
import type { Reader } from "../common/reader.ts";
import { misspelledResult } from "../word/misspellings.ts";
import { ownEntries } from "../word/ownEntries.ts";
import { untypedResult } from "../word/untypedEndings.ts";
import { orderAttachedReflexive } from "./attachedReflexives.ts";
import { collectHits } from "./hits.ts";
import { orderByNeighbours } from "./neighbours.ts";
import { withoutEndEntries } from "./onlyAtEnd.ts";
import { orderByWordRules } from "./wordRules.ts";
import { explained, named, type Step } from "./explain.ts";
import { withMarked } from "./marked.ts";
import { nounNext } from "./nounNext.ts";
import { nounBeforeShortForm, nounOrVerb } from "./nounOrVerb.ts";
import { orderParticiple } from "./participle.ts";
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
import {
  capitalsOf,
  clickedIs,
  type Sentence,
  sentenceOf,
} from "./sentence.ts";
import { withoutCommandOfSpeaker } from "./speaker.ts";
import { orderVerbFirst, orderVerbOpening } from "./verbFirst.ts";

/**
 * Steps that order or narrow the word's own entries by the words around it,
 * in turn. Each leaves them as they are in a language whose `language.toml`
 * doesn't turn it on.
 */
const OWN_STEPS: ReadonlyArray<Step> = Object.entries({
  // What it is only at the end of a clause (`nicht?`) goes elsewhere.
  onlyAtEnd: withoutEndEntries,
  // Its neighbours say which entry comes first (`je passe` opens on
  // `passer`), and so does its part of speech in the sentence (`une belle
  // maison`: `beau`).
  neighbours: (s, own) => orderByPartOfSpeech(s, orderByNeighbours(s, own)),
  // It opens the sentence, where the verb stands first (`طلب المدير`: "asked").
  verbFirst: orderVerbFirst,
  // It opens the clause before a pronoun, as only a verb does (`Hast du`).
  verbOpening: orderVerbOpening,
  // It is a participle that makes a tense (`hast du das gelernt?`).
  participle: orderParticiple,
  // Its capital says it is a noun, `ich` before it that it is a verb.
  nounOrVerb,
  // `ich` in its clause says it is no command (`ich hab Zeit`).
  speaker: withoutCommandOfSpeaker,
  // The words around it, or where it stands, tell it from another spelled
  // alike (`من يعمل`: "who", not "from").
  wordRules: orderByWordRules,
  // Its article says which of the nouns spelled alike it is (`ans Steuer`).
  determiner: orderByDeterminer,
  // The verb before it says whose the pronoun written onto it is (`voy a
  // sentarme`).
  attachedReflexive: orderAttachedReflexive,
  // A preposition before it narrows its case (`у брата`: genitive).
  preposition: narrowedByPreposition,
  // A plural before it says which of its forms it is (`новые книги`).
  agreement: narrowedByAgreement,
  // The case after a preposition says what it means (`в школе` "in", `в
  // школу` "to").
  caseAfter: orderedByCaseAfter,
} satisfies Record<string, Step>).map(([name, step]) => explained(name, step));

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

const withPreposition = explained("prepositionSense", sensesByPreposition);

/** Says what no step does: what the sentence put before the word's own first entry. */
const explain = (s: Sentence, own: LookupResult, found: LookupResult): void => {
  const [first] = found.entries;
  const at = own.entries.findIndex(
    ({ lemma, pos }) => lemma === first?.lemma && pos === first.pos,
  );
  if (first !== undefined && at !== 0) {
    s.because?.(
      `the sentence ${at < 0 ? "adds" : "moves up"} ${named(first)}, for "${first.match?.join(" … ") ?? s.word}"`,
    );
  }
  s.because?.(
    first === undefined ? "nothing found" : `so it opens on ${named(first)}`,
  );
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
 * (`misspellings.ts`), unless its capital says it is a name. Last, how the
 * word is said there (`marked.ts`).
 */
export const spacedReader: Reader = {
  alone: ({ db, language, word }) => {
    const own = nounBeforeShortForm(
      language,
      word,
      ownOrPhrase(db, language, word),
    );
    return own.entries.length > 0
      ? withMarked(db, language, word, own)
      : (lastResort(db, language, word) ?? own);
  },
  inSentence: (query) => {
    const s = sentenceOf(query);
    const alone = ownOrPhrase(s.db, s.language, s.word, capitalsOf(s), () =>
      nounNext(s),
    );
    const [start] = alone.entries;
    if (start !== undefined) s.because?.(`by itself: ${named(start)}`);
    const own = OWN_STEPS.reduce((result, step) => step(s, result), alone);
    // The preposition after it says which of its senses is meant (`wyszła za
    // kolegę`: "to get married"), of a reflexive the sentence adds too.
    const found = withPreposition(
      s,
      hyphenWordSplit(s, placeHits(s, own, collectHits(s))),
    );
    const last =
      found.entries.length > 0 ||
      clickedIs(s, ({ capitalInside }) => capitalInside)
        ? undefined
        : lastResort(s.db, s.language, s.word);
    if (last !== undefined) {
      s.because?.("no entry is spelled so: read as a form or misspelling");
    }
    if (s.because !== undefined) explain(s, last ?? own, last ?? found);
    return last ?? withMarked(s.db, s.language, s.word, found, s);
  },
};
