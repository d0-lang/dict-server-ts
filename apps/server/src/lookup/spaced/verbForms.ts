import {
  type Constructions,
  readConstructions,
  type VerbFormCard,
  verbFormKey,
} from "@dict/core/constructions";
import type { DictionaryDb } from "@dict/core/DictionaryDb";
import { lookupKey } from "@dict/core/lookupKey";
import { GRAMMAR_SOURCE_POS } from "@dict/core/schema";
import { formRows, tokenInfos } from "../common/forms.ts";
import type { ContextHit } from "../common/tokenize.ts";
import { cardEntryIds } from "./constructions.ts";
import type { Sentence } from "./sentence.ts";

/**
 * `verbForm` cards (`languages/<lang>/constructions.toml`): what a grammar
 * word means before a form of a verb. A click on `is` in `is she sleeping`
 * shows `be + -ing` first, with `is` and `sleeping` underlined (last on
 * `isn't` and `he's`, whose own entry says what they are short for); a click on
 * `sleeping` doesn't, as the verb is what its reader asks for.
 */

type PreparedCard = {
  readonly card: VerbFormCard;
  /** What each word's entry is found by. */
  readonly words: ReadonlyMap<string, string>;
  readonly between: ReadonlySet<string>;
  readonly subjects: ReadonlySet<string>;
  readonly short: ReadonlySet<string>;
  readonly withSubject: ReadonlySet<string>;
  readonly questionWords: ReadonlySet<string>;
  readonly questionSubjects: ReadonlySet<string>;
  readonly except: ReadonlySet<string>;
  readonly notBeforeToVerb: ReadonlySet<string>;
};

/** Most words of a question's subject (`what is the old man doing?`). */
const MAX_SUBJECT = 3;

const keySet = (words: ReadonlyArray<string>) => new Set(words.map(lookupKey));

const prepare = (
  file: Constructions | undefined,
): ReadonlyArray<PreparedCard> =>
  (file?.verbForm ?? []).map((card) => ({
    card,
    words: new Map(
      card.word.flatMap(({ words, short, withSubject }) =>
        [...words, ...short, ...withSubject].map(
          (word) => [lookupKey(word), verbFormKey(card, words)] as const,
        ),
      ),
    ),
    between: keySet(card.between),
    subjects: keySet(card.subjects),
    short: keySet(card.word.flatMap((word) => word.short)),
    withSubject: keySet(card.word.flatMap((word) => word.withSubject)),
    questionWords: keySet(card.questionWords),
    questionSubjects: keySet(card.questionSubjects),
    except: keySet(card.except),
    notBeforeToVerb: keySet(card.notBeforeToVerb),
  }));

/** The cards per language, read once. */
const prepared = new Map<string, ReadonlyArray<PreparedCard>>();

const cardsOf = (code: string): ReadonlyArray<PreparedCard> => {
  let cards = prepared.get(code);
  if (cards === undefined) {
    cards = prepare(readConstructions(code));
    prepared.set(code, cards);
  }
  return cards;
};

/** The word at `i` is a form of a verb with the card's ending, not the verb itself (`sing`). */
const isVerbForm = (db: DictionaryDb, card: VerbFormCard, key: string) =>
  key.endsWith(card.ending) &&
  formRows(db, key).some(
    (row) => row.pos === "VERB" && lookupKey(row.lemma) !== key,
  );

/** `key` belongs before a noun (`the`, `of`, `house's`), so a verb's form after it is one. */
const beforeNoun = ({ db, language }: Sentence, key: string) =>
  language.context.possessiveEndings.some((ending) => key.endsWith(ending)) ||
  formRows(db, key).some(
    (row) =>
      row.sourcePos === GRAMMAR_SOURCE_POS &&
      (row.pos === "DET" || row.pos === "ADP"),
  );

/** Where the verb of the card's word at `from` stands, if it has one. */
const verbAfter = (
  s: Sentence,
  prepared: PreparedCard,
  from: number,
): number | undefined => {
  const { db, tokens, context } = s;
  const { card, between, subjects, except } = prepared;
  const inClause = (i: number) => i < tokens.length && !tokens[i]!.breakBefore;
  const isVerb = (i: number) =>
    !except.has(tokens[i]!.key) && isVerbForm(db, card, tokens[i]!.key);
  const asked = () => /^[^.!?\n]*\?/u.test(context.slice(tokens[from]!.end));

  const before = tokens[from]!.breakBefore ? undefined : tokens[from - 1]?.key;
  const canOpen = !prepared.withSubject.has(tokens[from]!.key);
  // The question still needs its subject after the word (`why is …?`).
  const needsSubject =
    canOpen &&
    (before === undefined || prepared.questionWords.has(before)) &&
    asked();

  let subject = false;
  let at = from + 1;
  for (; inClause(at); at++) {
    const { key } = tokens[at]!;
    if (isVerb(at)) {
      // `why is housing so expensive?`
      return needsSubject && at === from + 1 ? undefined : at;
    }
    if (between.has(key)) continue;
    if (subject || !subjects.has(key)) break;
    subject = true;
  }
  if (subject) return undefined;

  // A question's own subject: `is the rice boiling yet?`.
  const asksWithNoun =
    needsSubject ||
    (canOpen &&
      before !== undefined &&
      prepared.questionSubjects.has(before) &&
      asked());
  if (!asksWithNoun) return undefined;
  const first = at;
  for (at++; inClause(at) && at <= first + MAX_SUBJECT; at++) {
    if (isVerb(at)) return beforeNoun(s, tokens[at - 1]!.key) ? undefined : at;
  }
  return undefined;
};

/** The card's entry for the clicked word, when a verb's form follows it. */
export const verbFormHits = (s: Sentence): ReadonlyArray<ContextHit> => {
  const { db, tokens } = s;
  for (const prepared of cardsOf(s.language.code)) {
    for (const from of s.clicked) {
      const key = prepared.words.get(tokens[from]!.key);
      if (key === undefined) continue;
      const verb = verbAfter(s, prepared, from);
      if (verb === undefined) continue;
      if (
        prepared.notBeforeToVerb.has(tokens[verb]!.key) &&
        tokens[verb + 1]?.key === "to" &&
        (tokens[verb + 2] === undefined ||
          tokenInfos(db)(tokens[verb + 2]!.key).verbLemma)
      ) {
        continue;
      }
      return cardEntryIds(db, lookupKey(key)).map((id) => ({
        id,
        tokens: [from, verb],
        ...(prepared.short.has(tokens[from]!.key) ||
        prepared.withSubject.has(tokens[from]!.key)
          ? { after: true }
          : {}),
      }));
    }
  }
  return [];
};
