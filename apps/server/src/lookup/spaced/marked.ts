import type { DictionaryDb } from "@dict/core/DictionaryDb";
import type { Language } from "@dict/core/language";
import { caseClass, lookupKey } from "@dict/core/lookupKey";
import {
  type FormMarks,
  marksOf,
  parseMarks,
  withMarks,
  withoutLoneStress,
} from "@dict/core/marks";
import { CaseClass, FormSource, GRAMMAR_SOURCE_POS } from "@dict/core/schema";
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
  readonly sourcePos: string;
  readonly marks: string | null;
};

const markedRows = (db: DictionaryDb, word: string): ReadonlyArray<MarkedRow> =>
  db.$client
    .query<MarkedRow, [string]>(
      `SELECT e.lemma, e.pos, e.source_pos AS sourcePos, f.marks FROM forms f JOIN entries e ON e.id = f.entry_id
       WHERE f.form = ?1 AND f.source NOT IN (${FormSource.Spelled}, ${FormSource.Abbreviation})`,
    )
    .all(lookupKey(word));

/**
 * The ways of saying the form that fit what `entry` says it is (`gen sg`), or
 * all when none does. One the dictionary says nothing of may be any.
 */
const fitting = (
  ways: ReadonlyArray<FormMarks>,
  entry: LookupEntry,
): ReadonlyArray<FormMarks> => {
  const readings = new Set(entry.formGrammar?.split(", "));
  const fits = (way: FormMarks) => way.readings.some((r) => readings.has(r));
  return ways.some(fits)
    ? ways.filter((way) => way.readings.length === 0 || fits(way))
    : ways;
};

const isName = (lemma: string): boolean => caseClass(lemma) !== CaseClass.Lower;

/**
 * The entries whose capitals fit the word: a word in lowercase is no name
 * where it is another word too (`или` "or", not the river `Или`), and one
 * with a capital inside its sentence is only a name (`Україна`, not the old
 * word for "borderland"), which the dictionary may not have (`Кнута`,
 * "Knut's", not "of a whip"). Where it has one, but the lookup opens on the
 * word, either may be meant (`на́шего Се́вера`, not the man's name `Севе́р`).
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
  if (s === undefined || !clickedIs(s, (one) => one.capitalInside)) return own;
  const names = own.filter(({ lemma }) => isName(lemma));
  return names.length > 0 && !isName(own[0]!.lemma) ? own : names;
};

/**
 * `word` with the stress of `said`, the same word as a file writes it; undefined
 * when that has none, or `word` has another.
 */
const asMarked = (word: string, said: string): string | undefined => {
  const marks = marksOf(said);
  return marks === undefined ? undefined : withMarks(word, marks);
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
      .flatMap((one) => asMarked(word, one) ?? []),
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

/** What its hyphen-joined words say of the clicked word (`insideHyphens`). */
type Joined = {
  readonly said: ReadonlySet<string>;
  /** No copy of it stands alone, so they say all. */
  readonly everywhere: boolean;
};

/**
 * How the clicked word is said as a part of its hyphen-joined word, where the
 * dictionary has that one: `моему` is `мо́ему` in `по-моему`, `какой` `како́й`
 * in `какой-то`. Undefined where it has one but doesn't say.
 */
const insideHyphens = (db: DictionaryDb, s: Sentence): Joined | undefined => {
  const said = new Set<string>();
  let everywhere = s.clicked.length > 0;
  for (const clicked of s.clicked) {
    const parts = s.words[clicked]!.hyphenParts;
    const whole = parts.map(({ text }) => text).join("-");
    const rows = parts.length === 1 ? [] : markedRows(db, whole);
    everywhere &&= rows.length > 0;
    for (const { marks } of rows) {
      if (marks === null) return undefined;
      for (const way of parseMarks(marks)) {
        const marked = withMarks(whole, way.marks);
        const part = parts.findIndex(({ index }) => index === clicked);
        if (marked !== undefined) {
          said.add(withoutLoneStress(marked.split("-")[part]!));
        }
      }
    }
  }
  return { said, everywhere };
};

/**
 * How the phrases the lookup found the word in say it (`один одного`:
 * `о́дного`, though the word alone is `одного́`): as their entry writes it, or
 * for a card (`constructions.ts`) the entry it stands for, where that has the
 * word spelled as the sentence does.
 */
const insidePhrases = (
  db: DictionaryDb,
  word: string,
  entries: ReadonlyArray<LookupEntry>,
): ReadonlyArray<string> =>
  entries
    .flatMap(({ lemma, match }) =>
      match === undefined
        ? []
        : [lemma, ...markedRows(db, match.join(" ")).map((row) => row.lemma)],
    )
    .flatMap((phrase) => phrase.split(" "))
    .filter((part) => lookupKey(part) === lookupKey(word))
    .flatMap((part) => asMarked(word, part) ?? []);

/**
 * The word as it is said where the reader found it (the protocol's `marked`:
 * `руки́` in `без руки`), or undefined unless one way is possible
 * (`import.markedForms`). Every entry of the word that the lookup kept has a
 * say, not only the first: `замок` is `за́мок` "castle" or `замо́к` "lock",
 * and which comes first is a guess. The sentence chooses only by leaving
 * entries out, by the word's capital (`asWritten`), by the case it narrows a
 * noun to (`prepositionCase.ts`, `agreement.ts`), by a preposition that moves
 * the stress (`besidePreposition`), and by a hyphen (`insideHyphens`). A
 * phrase it is in has a say too (`insidePhrases`); an archaic entry is too
 * rare to.
 */
const markedWord = (
  db: DictionaryDb,
  language: Language,
  word: string,
  { entries, segments }: LookupResult,
  s?: Sentence,
): string | undefined => {
  if (!language.import.markedForms || segments !== undefined) return undefined;
  const joined =
    s === undefined
      ? { said: new Set<string>(), everywhere: false }
      : insideHyphens(db, s);
  if (joined === undefined) return undefined;
  if (joined.everywhere) return onlyWay(word, joined.said);
  if (keysOf(language.context.leftUnmarked).has(lookupKey(word))) {
    return undefined;
  }
  const rows = markedRows(db, word);
  // A line of the grammar file decides for its word: `ещё`, which a page
  // also spells `еще́`.
  const rowsOf = (entry: LookupEntry) => {
    const own = rows.filter(
      ({ lemma, pos }) => lemma === entry.lemma && pos === entry.pos,
    );
    const lines = own.filter(
      ({ sourcePos, marks }) =>
        sourcePos === GRAMMAR_SOURCE_POS && marks !== null,
    );
    return lines.length > 0 ? lines : own;
  };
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
  const here = besidePreposition(language, word, usual, s);
  // Said in two ways there, or not known.
  if (here?.size === 0) return undefined;
  return onlyWay(
    word,
    new Set([
      ...joined.said,
      ...(here ?? usual),
      ...insidePhrases(db, word, entries),
    ]),
  );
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
