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
import type { Sentence } from "./sentence.ts";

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

/** `key` belongs before a noun (`the`, `of`, `house's`, `old`), so a verb's form after it is one. */
const beforeNoun = ({ db, language }: Sentence, key: string) =>
  language.context.possessiveEndings.some((ending) => key.endsWith(ending)) ||
  isGrammarWord(db, key, ["DET", "ADP"]) ||
  formRows(db, key)[0]?.pos === "ADJ";

/** What a card's word covers: the word itself, then the verb. */
type Cover = ReadonlyArray<number>;

/** The word at `i` may stand between the card's word and the verb. */
const isBetween = (
  { db, tokens }: Sentence,
  { card, between }: PreparedCard,
  i: number,
) => {
  const { key } = tokens[i]!;
  return (
    between.has(key) ||
    (card.betweenEnding !== undefined &&
      key.endsWith(card.betweenEnding) &&
      formRows(db, key).some((row) => row.pos === "ADV"))
  );
};

const inClause = ({ tokens }: Sentence, i: number) =>
  i < tokens.length && !tokens[i]!.breakBefore;

/** The word before `from` in its clause. */
const wordBefore = ({ tokens }: Sentence, from: number) =>
  tokens[from]!.breakBefore ? undefined : tokens[from - 1]?.key;

/** A verb's form after the card's word at `from`: `is … sleeping`. */
const withForm = (
  s: Sentence,
  prepared: PreparedCard,
  word: PreparedWord,
  from: number,
): Cover | undefined => {
  const { db, tokens, context } = s;
  const before = wordBefore(s, from);
  if (before !== undefined && prepared.notAfter.has(before)) return undefined;
  const withSubject = word.kind === "withSubject";
  const isVerb = (i: number) => {
    const { key } = tokens[i]!;
    if (!isVerbForm(db, prepared, key)) return false;
    if (withSubject && prepared.exceptWithSubject.has(key)) return false;
    if (tokens[i + 1]?.key !== "to") return true;
    const next = tokens[i + 2]?.key;
    const verbNext = next !== undefined && isVerbItself(db, next);
    return !(
      (prepared.notBeforeToVerb.has(key) && (verbNext || next === undefined)) ||
      (prepared.onlyBeforeToVerb.has(key) && !verbNext)
    );
  };
  const asked = () => /^[^.!?\n]*\?/u.test(context.slice(tokens[from]!.end));
  // The question still needs its subject after the word (`why is …?`).
  const needsSubject =
    !withSubject &&
    (before === undefined || prepared.questionWords.has(before)) &&
    asked();

  let subject = false;
  let at = from + 1;
  for (; inClause(s, at); at++) {
    if (isVerb(at)) {
      // `why is housing so expensive?`
      return needsSubject && at === from + 1 ? undefined : [from, at];
    }
    if (isBetween(s, prepared, at)) continue;
    if (subject || !prepared.subjects.has(tokens[at]!.key)) break;
    subject = true;
  }
  if (subject) return undefined;

  // A question's own subject: `is the rice boiling yet?`.
  const asksWithNoun =
    needsSubject ||
    (!withSubject &&
      before !== undefined &&
      prepared.questionSubjects.has(before) &&
      asked());
  if (!asksWithNoun) return undefined;
  const first = at;
  for (at++; inClause(s, at) && at <= first + MAX_SUBJECT; at++) {
    if (isVerb(at)) {
      return beforeNoun(s, tokens[at - 1]!.key) ? undefined : [from, at];
    }
  }
  return undefined;
};

/** The card's particle and a verb after its word at `from`: `is to start`. */
const withParticle = (
  s: Sentence,
  prepared: PreparedCard,
  word: PreparedWord,
  from: number,
): Cover | undefined => {
  const { db, tokens } = s;
  const { card, except } = prepared;
  const { clause } = tokens[from]!;
  if (
    tokens
      .slice(0, from)
      .some((token) => token.clause === clause && word.notWith.has(token.key))
  ) {
    return undefined;
  }
  let at = from + 1;
  let subject =
    word.kind === "withSubject" || word.after.has(wordBefore(s, from) ?? "");
  for (; inClause(s, at) && tokens[at]!.key !== card.particle; at++) {
    if (isBetween(s, prepared, at)) continue;
    if (subject || !word.after.has(tokens[at]!.key)) return undefined;
    subject = true;
  }
  const verb = at + 1;
  if (!inClause(s, at) || !inClause(s, verb)) return undefined;
  const { key } = tokens[verb]!;
  if (except.has(key) || !isVerbItself(db, key)) return undefined;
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
  return subject || passive() ? [from, at, verb] : undefined;
};

/** The card's entry for the clicked word, when a verb it takes follows. */
export const verbFormHits = (s: Sentence): ReadonlyArray<ContextHit> => {
  for (const prepared of cardsOf(s.language.code)) {
    for (const from of s.clicked) {
      const word = prepared.words.get(s.tokens[from]!.key);
      if (word === undefined) continue;
      const tokens = (
        prepared.card.particle === undefined ? withForm : withParticle
      )(s, prepared, word, from);
      if (tokens === undefined) continue;
      return cardEntryIds(s.db, lookupKey(word.key)).map((id) => ({
        id,
        tokens,
        ...(word.kind === "plain" ? {} : { after: true }),
      }));
    }
  }
  return [];
};
