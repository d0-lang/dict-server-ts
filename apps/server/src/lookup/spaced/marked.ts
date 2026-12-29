import type { DictionaryDb } from "@dict/core/DictionaryDb";
import type { Language } from "@dict/core/language";
import { caseClass, cleanWord, lookupKey } from "@dict/core/lookupKey";
import { type FormMarks, parseMarks, withMarks } from "@dict/core/marks";
import { CaseClass, FormSource } from "@dict/core/schema";
import {
  isArchaic,
  type LookupEntry,
  type LookupResult,
} from "../common/entries.ts";
import { clickedIs, keysOf, type Sentence, type Word } from "./sentence.ts";

/** A `forms` row of the word: whose form it is, and how it is said then. */
type MarkedRow = {
  readonly lemma: string;
  readonly pos: string;
  readonly marks: string | null;
};

const markedRows = (db: DictionaryDb, word: string): ReadonlyArray<MarkedRow> =>
  db.$client
    .query<MarkedRow, [string]>(
      `SELECT e.lemma, e.pos, f.marks FROM forms f JOIN entries e ON e.id = f.entry_id
       WHERE f.form = ?1 AND f.source NOT IN (${FormSource.Spelled}, ${FormSource.Abbreviation})`,
    )
    .all(lookupKey(word));

/** The ways of saying the form that fit what `entry` says it is (`gen sg`), or all when none does. */
const fitting = (
  ways: ReadonlyArray<FormMarks>,
  entry: LookupEntry,
): ReadonlyArray<FormMarks> => {
  const readings = new Set(entry.formGrammar?.split(", "));
  const fits = ways.filter((way) => way.readings.some((r) => readings.has(r)));
  return fits.length > 0 ? fits : ways;
};

const isName = (lemma: string): boolean => caseClass(lemma) !== CaseClass.Lower;

/**
 * The entries whose capitals fit the word: a word in lowercase is no name
 * where it is another word too (`или` "or", not the river `Или`), and one
 * with a capital inside its sentence is only a name (`Кнута`, "Knut's", not
 * "of a whip"), which the dictionary may not have.
 */
const asWritten = (
  word: string,
  own: ReadonlyArray<LookupEntry>,
  s: Sentence | undefined,
): ReadonlyArray<LookupEntry> => {
  if (caseClass(word) === CaseClass.Lower) {
    const words = own.filter(({ lemma }) => !isName(lemma));
    return words.length > 0 ? words : own;
  }
  return s !== undefined && clickedIs(s, (one) => one.capitalInside)
    ? own.filter(({ lemma }) => isName(lemma))
    : own;
};

const afterPreposition = (word: Word): boolean =>
  word.before?.firstPos === "ADP";

/**
 * The ways of saying a word that changes after a preposition
 * (`context.markedAfterPreposition`: Ukrainian `бачу тебе́`, `у те́бе`):
 * those the setting has there, else `usual`. Undefined for any other word,
 * and none without a sentence that says which it is.
 */
const besidePreposition = (
  { context }: Language,
  word: string,
  usual: ReadonlySet<string>,
  s: Sentence | undefined,
): ReadonlySet<string> | undefined => {
  const key = lookupKey(word);
  if (!keysOf(context.markedAfterPreposition).has(key)) return undefined;
  if (s === undefined) return new Set();
  if (clickedIs(s, (one) => !afterPreposition(one))) return usual;
  if (!clickedIs(s, afterPreposition)) return new Set();
  return new Set(
    context.markedAfterPreposition
      .filter((one) => lookupKey(one) === key)
      .map((one) => withCapitalsOf(word, one)),
  );
};

/** The one way in `said`, if it adds a mark to `word`. */
const onlyWay = (
  word: string,
  said: ReadonlySet<string>,
): string | undefined => {
  const [marked] = said;
  return said.size === 1 && marked !== word.normalize("NFC")
    ? marked
    : undefined;
};

/** `marked` with the capitals of `word`, the same word without marks. */
const withCapitalsOf = (word: string, marked: string): string => {
  const letters = [...cleanWord(word)];
  let at = 0;
  return [...marked]
    .map((letter) => (/\p{M}/u.test(letter) ? letter : letters[at++]!))
    .join("");
};

/**
 * How the clicked word is said as a part of its hyphen-joined word, where the
 * dictionary has that one: `моему` is `мо́ему` in `по-моему`, `какой` `како́й`
 * in `какой-то`. Undefined for any other word.
 */
const insideHyphens = (
  db: DictionaryDb,
  s: Sentence,
): ReadonlySet<string> | undefined => {
  const said = new Set<string>();
  for (const clicked of s.clicked) {
    let first = clicked;
    let last = clicked;
    while (s.words[first]!.joinedBefore) first--;
    while (s.words[last + 1]?.joinedBefore === true) last++;
    if (first === last) return undefined;
    const parts = s.words.slice(first, last + 1).map(({ text }) => text);
    const rows = markedRows(db, parts.join("-"));
    if (rows.length === 0) return undefined;
    for (const { marks } of rows) {
      if (marks === null) return new Set();
      for (const way of parseMarks(marks)) {
        const marked = withMarks(parts.join("-"), way.marks);
        if (marked !== undefined) said.add(marked.split("-")[clicked - first]!);
      }
    }
  }
  return said.size === 0 ? undefined : said;
};

/**
 * The word as it is said where the reader found it (the protocol's `marked`:
 * `руки́` in `без руки`), or undefined unless one way is possible
 * (`import.markedForms`). Every entry of the word that the lookup kept has a
 * say, not only the first: `замок` is `за́мок` "castle" or `замо́к` "lock",
 * and which comes first is a guess. The sentence chooses only by leaving
 * entries out, by the word's capital (`asWritten`), by the case it narrows a
 * noun to (`prepositionCase.ts`, `agreement.ts`), by a preposition that moves
 * the stress (`besidePreposition`), and by a hyphen (`insideHyphens`). Entries that aren't the word's own,
 * like a phrase it is in, say nothing; an archaic one is too rare to.
 */
const markedWord = (
  db: DictionaryDb,
  language: Language,
  word: string,
  { entries, segments }: LookupResult,
  s?: Sentence,
): string | undefined => {
  if (!language.import.markedForms || segments !== undefined) return undefined;
  if (keysOf(language.context.leftUnmarked).has(lookupKey(word))) {
    return undefined;
  }
  const rows = markedRows(db, word);
  const rowsOf = (entry: LookupEntry) =>
    rows.filter(({ lemma, pos }) => lemma === entry.lemma && pos === entry.pos);
  const joined = s === undefined ? undefined : insideHyphens(db, s);
  if (joined !== undefined) return onlyWay(word, joined);
  const own = entries.filter(
    (entry) => !isArchaic(entry) && rowsOf(entry).length > 0,
  );
  const usual = new Set<string>();
  for (const entry of asWritten(word, own, s)) {
    for (const { marks } of rowsOf(entry)) {
      if (marks === null) return undefined;
      for (const way of fitting(parseMarks(marks), entry)) {
        const marked = withMarks(word, way.marks);
        if (marked !== undefined) usual.add(marked);
      }
    }
  }
  return onlyWay(word, besidePreposition(language, word, usual, s) ?? usual);
};

/** `result` with how the word is said (`markedWord`), if the lookup knows. */
export const withMarked = (
  db: DictionaryDb,
  language: Language,
  word: string,
  result: LookupResult,
  s?: Sentence,
): LookupResult => {
  const marked = markedWord(db, language, word, result, s);
  return marked === undefined ? result : { ...result, marked };
};
