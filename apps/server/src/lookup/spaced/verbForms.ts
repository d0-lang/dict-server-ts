import {
  readConstructions,
  type VerbFormCard,
  verbFormKey,
} from "@dict/core/constructions";
import type { DictionaryDb } from "@dict/core/DictionaryDb";
import { lookupKey } from "@dict/core/lookupKey";
import { GRAMMAR_SOURCE_POS } from "@dict/core/schema";
import { formRows } from "../common/forms.ts";
import type { ContextHit } from "../common/tokenize.ts";
import { cardEntryIds } from "./constructions.ts";
import type { Sentence, Word } from "./sentence.ts";

/**
 * `verbForm` cards (`languages/<lang>/constructions.toml`): what a grammar
 * word means before a verb. A click on `is` in `is she sleeping` shows
 * `be + -ing` first, with `is` and `sleeping` underlined (last on `isn't` and
 * `he's`, whose own entry says what they are short for); a click on
 * `sleeping` doesn't, as the verb is what its reader asks for. The same for
 * `is made` (`be + past participle`) and `is to start` (`be + to`).
 */

type PreparedWord = {
  /** What its entry is found by. */
  readonly key: string;
  readonly kind: "plain" | "short" | "withSubject";
  readonly after: ReadonlySet<string>;
  readonly notWith: ReadonlySet<string>;
};

/** A card with its word lists as sets of keys. */
type PreparedCard = {
  readonly card: VerbFormCard;
  readonly words: ReadonlyMap<string, PreparedWord>;
  readonly between: ReadonlySet<string>;
  readonly subjects: ReadonlySet<string>;
  readonly questionWords: ReadonlySet<string>;
  readonly questionSubjects: ReadonlySet<string>;
  readonly notAfter: ReadonlySet<string>;
  readonly also: ReadonlySet<string>;
  readonly except: ReadonlySet<string>;
  readonly exceptWithSubject: ReadonlySet<string>;
  readonly notBeforeToVerb: ReadonlySet<string>;
  readonly onlyBeforeToVerb: ReadonlySet<string>;
};

/** Most words of a question's subject (`what is the old man doing?`). */
const MAX_SUBJECT = 3;

const keySet = (words: ReadonlyArray<string>) => new Set(words.map(lookupKey));

const prepare = (card: VerbFormCard): PreparedCard => {
  const words = new Map<string, PreparedWord>();
  for (const group of card.word) {
    const shared = {
      key: verbFormKey(card, group.words),
      after: keySet(group.after),
      notWith: keySet(group.notWith),
    };
    for (const [kind, list] of [
      ["plain", group.words],
      ["short", group.short],
      ["withSubject", group.withSubject],
    ] as const) {
      for (const word of list) words.set(lookupKey(word), { ...shared, kind });
    }
  }
  return {
    card,
    words,
    between: keySet(card.between),
    subjects: keySet(card.subjects),
    questionWords: keySet(card.questionWords),
    questionSubjects: keySet(card.questionSubjects),
    notAfter: keySet(card.notAfter),
    also: keySet(card.also),
    except: keySet(card.except),
    exceptWithSubject: keySet(card.exceptWithSubject),
    notBeforeToVerb: keySet(card.notBeforeToVerb),
    onlyBeforeToVerb: keySet(card.onlyBeforeToVerb),
  };
};

/** The cards per language, read once. */
const prepared = new Map<string, ReadonlyArray<PreparedCard>>();

const cardsOf = (code: string): ReadonlyArray<PreparedCard> => {
  let cards = prepared.get(code);
  if (cards === undefined) {
    cards = (readConstructions(code)?.verbForm ?? []).map(prepare);
    prepared.set(code, cards);
  }
  return cards;
};

const isGrammarWord = (
  db: DictionaryDb,
  key: string,
  pos: ReadonlyArray<string>,
) =>
  formRows(db, key).some(
    (row) => row.sourcePos === GRAMMAR_SOURCE_POS && pos.includes(row.pos),
  );

/** `key` is a verb as the dictionary heads it (`start`), and no article or preposition. */
const isVerbItself = (db: DictionaryDb, key: string) =>
  !isGrammarWord(db, key, ["DET", "ADP", "PRON"]) &&
  formRows(db, key).some(
    (row) =>
      (row.pos === "VERB" || row.pos === "AUX") && lookupKey(row.lemma) === key,
  );

/** `key` is a form of a verb that the card takes, not the verb itself (`sing`). */
const isVerbForm = (
  db: DictionaryDb,
  { card, also, except }: PreparedCard,
  key: string,
) => {
  if (except.has(key)) return false;
  if (also.has(key)) return true;
  const ends =
    card.ending !== undefined
      ? key.endsWith(card.ending)
      : card.notEndings !== undefined &&
        !card.notEndings.some((ending) => key.endsWith(ending));
  return (
    ends &&
    formRows(db, key).some(
      (row) => row.pos === "VERB" && lookupKey(row.lemma) !== key,
    )
  );
};

/** A word before a noun (`the`, `of`, `house's`, `old`), so a verb's form after it is one. */
const beforeNoun = (
  { db, language }: Sentence,
  { key, firstPos }: Word,
): boolean =>
  language.context.possessiveEndings.some((ending) => key.endsWith(ending)) ||
  isGrammarWord(db, key, ["DET", "ADP"]) ||
  firstPos === "ADJ";

/** What a card's word covers: the word itself, then the verb. */
type Cover = ReadonlyArray<Word>;

/** `word` may stand between the card's word and the verb. */
const isBetween = ({ card, between }: PreparedCard, word: Word): boolean =>
  between.has(word.key) ||
  (card.betweenEnding !== undefined &&
    word.key.endsWith(card.betweenEnding) &&
    word.canBe("ADV"));

/** A verb's form after the card's word at `from`: `is … sleeping`. */
const withForm = (
  s: Sentence,
  prepared: PreparedCard,
  { kind }: PreparedWord,
  from: Word,
): Cover | undefined => {
  const before = from.before?.key;
  if (before !== undefined && prepared.notAfter.has(before)) return undefined;
  const withSubject = kind === "withSubject";
  const isVerb = ({ key, next }: Word) => {
    if (!isVerbForm(s.db, prepared, key)) return false;
    if (withSubject && prepared.exceptWithSubject.has(key)) return false;
    if (next?.key !== "to") return true;
    const verb = next.next?.key;
    const verbNext = verb !== undefined && isVerbItself(s.db, verb);
    return !(
      (prepared.notBeforeToVerb.has(key) && (verbNext || verb === undefined)) ||
      (prepared.onlyBeforeToVerb.has(key) && !verbNext)
    );
  };
  // The question still needs its subject after the word (`why is …?`).
  const needsSubject =
    !withSubject &&
    (before === undefined || prepared.questionWords.has(before)) &&
    from.inQuestion;

  let subject = false;
  let word = from.after;
  for (; word !== undefined; word = word.after) {
    if (isVerb(word)) {
      // `why is housing so expensive?`
      return needsSubject && word === from.after ? undefined : [from, word];
    }
    if (isBetween(prepared, word)) continue;
    if (subject || !prepared.subjects.has(word.key)) break;
    subject = true;
  }
  if (subject) return undefined;

  // A question's own subject: `is the rice boiling yet?`.
  const asksWithNoun =
    needsSubject ||
    (!withSubject &&
      before !== undefined &&
      prepared.questionSubjects.has(before) &&
      from.inQuestion);
  if (!asksWithNoun) return undefined;
  for (let n = 0; n < MAX_SUBJECT; n++) {
    const last = word;
    word = word?.after;
    if (last === undefined || word === undefined) return undefined;
    if (isVerb(word)) return beforeNoun(s, last) ? undefined : [from, word];
  }
  return undefined;
};

/** The card's particle and a verb after its word at `from`: `is to start`. */
const withParticle = (
  s: Sentence,
  prepared: PreparedCard,
  { kind, after, notWith }: PreparedWord,
  from: Word,
): Cover | undefined => {
  const { card, except } = prepared;
  if (from.wordsBefore.some(({ key }) => notWith.has(key))) return undefined;
  let subject = kind === "withSubject" || after.has(from.before?.key ?? "");
  let particle = from.after;
  for (
    ;
    particle !== undefined && particle.key !== card.particle;
    particle = particle.after
  ) {
    if (isBetween(prepared, particle)) continue;
    if (subject || !after.has(particle.key)) return undefined;
    subject = true;
  }
  const verb = particle?.after;
  if (particle === undefined || verb === undefined) return undefined;
  const { key } = verb;
  if (except.has(key) || !isVerbItself(s.db, key)) return undefined;
  // After a noun, `is to` mostly says what it is (`the goal is to win`), but
  // not before a passive (`the house is to be sold`).
  const passive = () =>
    cardsOf(s.language.code).some((other) => {
      const be = other.words.get(key);
      return (
        other.card.notEndings !== undefined &&
        be !== undefined &&
        withForm(s, other, be, verb) !== undefined
      );
    });
  return subject || passive() ? [from, particle, verb] : undefined;
};

/** The card's entry for the clicked word, when a verb it takes follows. */
export const verbFormHits = (s: Sentence): ReadonlyArray<ContextHit> => {
  for (const prepared of cardsOf(s.language.code)) {
    for (const from of s.clicked.map((i) => s.words[i]!)) {
      const word = prepared.words.get(from.key);
      if (word === undefined) continue;
      const cover = (
        prepared.card.particle === undefined ? withForm : withParticle
      )(s, prepared, word, from);
      if (cover === undefined) continue;
      const tokens = cover.map(({ index }) => index);
      return cardEntryIds(s.db, lookupKey(word.key)).map((id) => ({
        id,
        tokens,
        ...(word.kind === "plain" ? {} : { after: true }),
      }));
    }
  }
  return [];
};
