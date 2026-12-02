import {
  CONSTRUCTION_SOURCE_POS,
  type ConstructionCard,
  type Constructions,
  constructionLemma,
  constructionWords,
  readConstructions,
  slotForms,
} from "@dict/core/constructions";
import type { DictionaryDb } from "@dict/core/DictionaryDb";
import type { Language } from "@dict/core/language";
import { lookupKey } from "@dict/core/lookupKey";
import { formRows, tokenInfos } from "../common/forms.ts";
import {
  type ContextHit,
  positionsOf,
  type Token,
  tokenize,
} from "../common/tokenize.ts";

/**
 * Construction cards (`languages/<lang>/constructions.toml`,
 * `@dict/core/constructions`): a pronoun in the card's slot and the card's
 * words around the clicked word (`тебе нравится`, `у него нет`, `мне уже
 * пора`) show the card's entry for that person first, the slot and the words
 * underlined. Of the cards that match, the one with the most words wins:
 * `у меня не было` is "I didn't have", not `у меня было` "I had".
 */

/** A card with its words as the matcher compares them (`Prepared.fold`). */
type PreparedCard = {
  readonly card: ConstructionCard;
  readonly forms: ReadonlyArray<string>;
  readonly before: string | undefined;
  readonly except: ReadonlySet<string>;
  readonly words: ReadonlyArray<ReadonlyArray<string>>;
};

type Prepared = {
  readonly file: Constructions;
  /** A word's key with optional letters written plainly (`ее` for `её`). */
  readonly fold: (text: string) => string;
  readonly between: ReadonlySet<string>;
  /** Every slot form: a sentence without one matches no card. */
  readonly slots: ReadonlySet<string>;
  readonly cards: ReadonlyArray<PreparedCard>;
};

const prepared = new Map<string, Prepared | undefined>();

/**
 * The language's cards, read and prepared once; the server calls it at
 * startup, so an invalid file stops it there.
 */
export const preparedOf = (language: Language): Prepared | undefined => {
  if (prepared.has(language.code)) return prepared.get(language.code);
  const file = readConstructions(language.code);
  const fold = (text: string) =>
    language.optionalLetters.reduce(
      (folded, [letter, plain]) => folded.replaceAll(letter, plain),
      lookupKey(text),
    );
  const cards = (file?.card ?? []).map((card) => ({
    card,
    forms: slotForms(file!, card).map(fold),
    before: card.before === undefined ? undefined : fold(card.before),
    except: new Set((card.except ?? []).map(fold)),
    words: constructionWords(card).map((run) => run.map(fold)),
  }));
  const result =
    file === undefined
      ? undefined
      : {
          file,
          fold,
          between: new Set(file.between.map(fold)),
          slots: new Set(cards.flatMap((card) => card.forms)),
          cards,
        };
  prepared.set(language.code, result);
  return result;
};

type Match = {
  readonly card: ConstructionCard;
  readonly person: number;
  /** Which of the card's `words` matched. */
  readonly word: number;
  readonly tokens: ReadonlyArray<number>;
  /** How many words the card's words are (`не было` is two). */
  readonly length: number;
  /** Words between the slot and the card's words. */
  readonly gap: number;
  /** The slot's pronoun. */
  readonly slot: number;
  /** The card's words stand before the slot (`есть у тебя`). */
  readonly slotAfter: boolean;
};

const rank = (a: Match, b: Match) =>
  b.length - a.length || b.tokens.length - a.tokens.length || a.gap - b.gap;

/**
 * The entry ids of the card that matches around `word` in `context`, with the
 * words it covers; none when the language has no cards or none matches.
 */
export const constructionHits = (
  db: DictionaryDb,
  word: string,
  context: string,
  language: Language,
  at?: number,
): ReadonlyArray<ContextHit> => {
  const ready = preparedOf(language);
  if (ready === undefined) return [];
  const { file, fold, between } = ready;
  const tokens = tokenize(context, language.code);
  const keys = tokens.map((token) => fold(token.key));
  if (!keys.some((key) => ready.slots.has(key))) return [];
  const clicked = positionsOf(tokens, word, language.code, { context, at });
  if (clicked.length === 0) return [];
  const info = tokenInfos(db);
  const isNumber = (i: number) =>
    /^\d+$/u.test(keys[i]!) ||
    formRows(db, tokens[i]!.key).some((row) => row.pos === "NUM");

  const matches: Array<Match> = [];
  for (const { card, forms, before, except, words } of ready.cards) {
    for (let s = 0; s < tokens.length; s++) {
      const person = forms.indexOf(keys[s]!);
      if (person < 0) continue;
      if (
        before !== undefined &&
        (s === 0 || keys[s - 1] !== before || tokens[s]!.breakBefore)
      ) {
        continue;
      }
      const slot = before === undefined ? [s] : [s - 1, s];
      words.forEach((run, w) => {
        const forward = after(
          tokens,
          keys,
          run,
          s,
          card,
          file,
          between,
          isNumber,
        );
        const found =
          forward ??
          (card.slotAfter === true
            ? beforeSlot(tokens, keys, run, slot[0]!)
            : undefined);
        if (found === undefined) return;
        const next = found.end;
        const hasNext = next < tokens.length && !tokens[next]!.breakBefore;
        // After the words, past `between` words (`нельзя было не`, `всё
        // равно завтра позвоню`): an exception, or for `notBeforeVerb` a
        // verb other than an infinitive, makes the match something else.
        if (next > s) {
          for (let at = next; at < tokens.length; at++) {
            if (tokens[at]!.breakBefore) break;
            if (except.has(keys[at]!)) return;
            if (between.has(keys[at]!)) continue;
            const word = info(tokens[at]!.key);
            if (card.notBeforeVerb === true && word.verb && !word.verbLemma) {
              return;
            }
            break;
          }
        }
        matches.push({
          card,
          person,
          word: w,
          tokens: [
            ...slot,
            ...found.run,
            ...(card.withNext === true && hasNext && next > s ? [next] : []),
          ].sort((a, b) => a - b),
          length: run.length,
          gap: found.gap,
          slot: s,
          slotAfter: forward === undefined,
        });
      });
    }
  }
  // A slot with a card's words after it isn't also the slot of words before
  // it: in `то есть у меня не было`, `есть` is part of `то есть`.
  const before = new Set(
    matches.flatMap((match) => (match.slotAfter ? [] : [match.slot])),
  );
  const best = matches
    .filter(
      (match) =>
        !(match.slotAfter && before.has(match.slot)) &&
        match.tokens.some((i) => clicked.includes(i)),
    )
    .sort(rank)[0];
  if (best === undefined) return [];
  const lemma = constructionLemma(
    file,
    best.card,
    best.person,
    best.card.meanings === undefined ? undefined : best.card.words[best.word],
  );
  return entryIds(db, lookupKey(lemma)).map((id) => ({
    id,
    tokens: best.tokens,
  }));
};

type Found = {
  /** The tokens of the card's words, and of numbers before them. */
  readonly run: ReadonlyArray<number>;
  /** The token after them. */
  readonly end: number;
  readonly gap: number;
};

/** `run` spelled at `from`, in one clause. */
const spelledAt = (
  tokens: ReadonlyArray<Token>,
  keys: ReadonlyArray<string>,
  run: ReadonlyArray<string>,
  from: number,
): boolean =>
  from >= 0 &&
  run.every(
    (word, offset) =>
      keys[from + offset] === word &&
      (offset === 0 || !tokens[from + offset]!.breakBefore),
  );

/**
 * The card's words after the slot at `s`, with at most `maxBetween` of the
 * file's `between` words in front of them, all in the slot's clause. A card
 * with `numbers` also takes numbers there, which are part of the match
 * (`мне двадцать лет`) and don't count as words between.
 */
const after = (
  tokens: ReadonlyArray<Token>,
  keys: ReadonlyArray<string>,
  run: ReadonlyArray<string>,
  s: number,
  card: ConstructionCard,
  file: Constructions,
  between: ReadonlySet<string>,
  isNumber: (i: number) => boolean,
): Found | undefined => {
  let gap = 0;
  const numbers: Array<number> = [];
  for (let at = s + 1; at < tokens.length; at++) {
    if (tokens[at]!.breakBefore) return undefined;
    if (spelledAt(tokens, keys, run, at)) {
      return {
        run: [...numbers, ...run.map((_, offset) => at + offset)],
        end: at + run.length,
        gap,
      };
    }
    if (card.numbers === true && isNumber(at)) {
      numbers.push(at);
      continue;
    }
    if (!between.has(keys[at]!) || ++gap > file.maxBetween) return undefined;
  }
  return undefined;
};

/** The card's words right before the slot, which starts at `start` (`есть у тебя`). */
const beforeSlot = (
  tokens: ReadonlyArray<Token>,
  keys: ReadonlyArray<string>,
  run: ReadonlyArray<string>,
  start: number,
): Found | undefined => {
  const from = start - run.length;
  if (!spelledAt(tokens, keys, run, from) || tokens[start]!.breakBefore) {
    return undefined;
  }
  return { run: run.map((_, offset) => from + offset), end: start, gap: 0 };
};

const entryIds = (db: DictionaryDb, form: string): ReadonlyArray<number> =>
  db.$client
    .query<{ id: number }, [string]>(
      `SELECT e.id AS id FROM forms f JOIN entries e ON e.id = f.entry_id
       WHERE f.form = ?1 AND e.source_pos = '${CONSTRUCTION_SOURCE_POS}' ORDER BY e.id`,
    )
    .all(form)
    .map((row) => row.id);
