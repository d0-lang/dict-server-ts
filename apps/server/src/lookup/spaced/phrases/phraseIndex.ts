import type { DictionaryDb } from "@dict/core/DictionaryDb";
import { CONSTRUCTION_SOURCE_POS } from "@dict/core/constructions";
import type { Language } from "@dict/core/language";
import { FormSource, type UdPos } from "@dict/core/schema";
import { lookupKey } from "@dict/core/lookupKey";
import {
  type PhraseWord,
  phraseWords,
  tokenize,
} from "../../common/tokenize.ts";

/** A multi-word form of a multi-word entry, as words. */
export type Phrase = {
  readonly tokens: ReadonlyArray<string>;
  readonly breaks: ReadonlyArray<boolean>;
  /** A hyphen joins the word to the one before it: `ce` of `est-ce que`. */
  readonly joined: ReadonlyArray<boolean>;
  /**
   * The word stands for any word of the sentence (`kāda` of `iet kāda
   * pēdās`, `context.phrasePlaceholders`). A phrase of one other word writes
   * its placeholder as itself: `kāds tur` is "some kind of", not any word
   * before `tur`.
   */
  readonly slots: ReadonlyArray<boolean>;
  readonly entryIds: ReadonlyArray<number>;
  /** Its verb may inflect and stand apart: a verb entry, or an untyped phrase with a verb. */
  readonly verb: boolean;
  /**
   * An entry is tagged as a verb. Only these follow the German bracket (the
   * rest ends the clause, the verb may come first), which untyped phrasebook
   * lines don't (`Wie heißen Sie eigentlich?`).
   */
  readonly verbEntry: boolean;
  /** Every entry is an interjection, which only means that as a clause of its own. */
  readonly interjection: boolean;
  /** It is a sentence of its own, which only means that where the clause ends after it (`context.clausePhrases`). */
  readonly clause: boolean;
  /** Its verb stands before the rest, or it is not this phrase (`context.orderedPhrases`). */
  readonly ordered: boolean;
  /** Every entry is a noun, whose words may stand in any of their forms (`moyens de transports`). */
  readonly noun: boolean;
  /** Every entry is a name of an article and a capitalised word (`The Valley`, `context.nameArticles`). */
  readonly articleName: boolean;
  /** Its number in the index, which candidates come in the order of. */
  readonly order: number;
};

export type PhraseIndex = {
  /** Whether any phrase has the word. */
  readonly has: (word: string) => boolean;
  /**
   * The phrases, by number, whose rarest word is one of `words`: the word
   * with the fewest phrases (not `sich`, which stands for any reflexive). A
   * phrase matches only where all its words are, so the sentence's words
   * find every phrase that can match there, without the thousands under
   * `die` or `haben`.
   */
  readonly present: (words: Iterable<string>) => ReadonlyArray<number>;
  /**
   * Those of `phrases` that have one of the words `own`: by the first of
   * `own` they have, then in index order.
   */
  readonly having: (
    phrases: ReadonlyArray<number>,
    own: ReadonlyArray<string>,
  ) => ReadonlyArray<Phrase>;
};

/** A word's bits in `Packed.wordFlags`. */
const BREAK = 1;
const JOINED = 2;
const SLOT = 4;

/** A phrase's bits in `Packed.flags`. */
const VERB = 1;
const VERB_ENTRY = 2;
const INTERJECTION = 4;
const NOUN = 8;
const ORDERED = 64;
const ARTICLE_NAME = 16;
const CLAUSE = 32;

/**
 * Every phrase in a few flat arrays, words as numbers, and only the phrases
 * a sentence may have made into objects: Italian has 430,000 phrases (its
 * reflexives' forms), which took 400 MB as objects.
 */
type Packed = {
  /** Every word of a phrase, by its number, and the numbers by word. */
  readonly words: ReadonlyArray<string>;
  readonly numbers: ReadonlyMap<string, number>;
  /** Phrase `i` has the words `tokens[starts[i]]` up to `tokens[starts[i + 1]]`. */
  readonly starts: Int32Array;
  readonly tokens: Int32Array;
  readonly wordFlags: Uint8Array;
  /** And the entries `ids[idStarts[i]]` up to `ids[idEnds[i]]`. */
  readonly idStarts: Int32Array;
  readonly idEnds: Int32Array;
  readonly ids: Int32Array;
  readonly flags: Uint8Array;
  /** The first phrase whose rarest word is the word, and the next with the same one; -1 for none. */
  readonly first: Int32Array;
  readonly next: Int32Array;
};

const indexes = new WeakMap<DictionaryDb, PhraseIndex>();

/**
 * Every multi-word form of a multi-word entry (`in Kraft treten`, `vor allem`,
 * and inflected rows like `Vereinigten Staaten`), indexed by its words and by
 * its rarest word. Built once per file, on first use.
 */
export const phraseIndex = (
  db: DictionaryDb,
  language: Language,
): PhraseIndex => {
  let index = indexes.get(db);
  if (index === undefined) {
    index = indexOf(packPhrases(db, language));
    indexes.set(db, index);
  }
  return index;
};

const indexOf = (packed: Packed): PhraseIndex => {
  const { words, numbers, starts, tokens, wordFlags, flags } = packed;
  const phraseAt = (i: number): Phrase => {
    const range = [starts[i]!, starts[i + 1]!] as const;
    const marks = [...wordFlags.subarray(...range)];
    const has = (flag: number) => (flags[i]! & flag) !== 0;
    return {
      tokens: Array.from(tokens.subarray(...range), (word) => words[word]!),
      breaks: marks.map((mark) => (mark & BREAK) !== 0),
      joined: marks.map((mark) => (mark & JOINED) !== 0),
      slots: marks.map((mark) => (mark & SLOT) !== 0),
      entryIds: [
        ...packed.ids.subarray(packed.idStarts[i]!, packed.idEnds[i]!),
      ],
      verb: has(VERB),
      verbEntry: has(VERB_ENTRY),
      interjection: has(INTERJECTION),
      clause: has(CLAUSE),
      ordered: has(ORDERED),
      noun: has(NOUN),
      articleName: has(ARTICLE_NAME),
      order: i,
    };
  };
  return {
    has: (word) => numbers.has(word),
    present: (sentence) => {
      const found: Array<number> = [];
      for (const word of new Set(sentence)) {
        const number = numbers.get(word);
        if (number === undefined) continue;
        for (let i = packed.first[number]!; i >= 0; i = packed.next[i]!) {
          found.push(i);
        }
      }
      return found;
    },
    having: (phrases, own) => {
      const wanted = own.map((word) => numbers.get(word) ?? -1);
      return phrases
        .flatMap((i) => {
          const end = starts[i + 1]!;
          const first = wanted.findIndex((word) => {
            if (word < 0) return false;
            for (let t = starts[i]!; t < end; t++) {
              if (tokens[t] === word) return true;
            }
            return false;
          });
          return first < 0 ? [] : [{ i, first }];
        })
        .sort((a, b) => a.first - b.first || a.i - b.i)
        .map(({ i }) => phraseAt(i));
    },
  };
};

const packPhrases = (db: DictionaryDb, language: Language): Packed => {
  const locale = language.code;
  // Wiktionary files many verb idioms as untyped phrases (`стелить соломку`,
  // `ihre Tage haben`), so a phrase with a verb's dictionary form counts as a
  // verb phrase too. Not proverbs, which are quoted, not inflected.
  const verbLemmas = new Set<string>();
  for (const { form } of db.$client
    .query<{ form: string }, []>(
      `SELECT DISTINCT f.form AS form FROM forms f JOIN entries e ON e.id = f.entry_id
       WHERE f.source = ${FormSource.Lemma} AND e.pos IN ('VERB', 'AUX')`,
    )
    .iterate()) {
    verbLemmas.add(form);
  }
  const placeholders = new Set(
    language.context.phrasePlaceholders.map(lookupKey),
  );
  const words: Array<string> = [];
  const numbers = new Map<string, number>();
  /** How many phrases have each word. */
  const counts: Array<number> = [];
  const starts: Array<number> = [0];
  const tokens: Array<number> = [];
  const wordFlags: Array<number> = [];
  const idStarts: Array<number> = [];
  const idEnds: Array<number> = [];
  const ids: Array<number> = [];
  const flags: Array<number> = [];

  const numberOf = (word: string): number => {
    let number = numbers.get(word);
    if (number === undefined) {
      number = words.length;
      numbers.set(word, number);
      words.push(word);
      counts.push(0);
    }
    return number;
  };
  /** The phrase `form`, whose entries are the last ones in `ids`, from `idStart`. */
  const add = (form: string, idStart: number, flag: number) => {
    const all = phraseWords(form, locale);
    if (all.length < 2) return;
    // A placeholder at either end may be left out: the word it stands for
    // goes anywhere in the clause (`man asinis sakāpj galvā` of `asinis
    // sakāpj galvā kādam`). In the middle it needs its word.
    const isPlaceholder = (word: PhraseWord) => placeholders.has(word.key);
    const from = isPlaceholder(all[0]!) ? 1 : 0;
    const to = all.length - (isPlaceholder(all.at(-1)!) ? 1 : 0);
    const trimmed = all.slice(from, to);
    const spellings =
      trimmed.length === all.length ||
      trimmed.length < 2 ||
      trimmed.every(isPlaceholder)
        ? [all]
        : [all, trimmed];
    const slotted = all.filter((word) => !isPlaceholder(word)).length >= 2;
    for (const spelling of spellings) {
      const start = tokens.length;
      for (const word of spelling) {
        const number = numberOf(word.key);
        // A word counts once per phrase.
        if (!tokens.includes(number, start)) counts[number]!++;
        tokens.push(number);
        wordFlags.push(
          (word.breakBefore ? BREAK : 0) |
            (word.joinedBefore ? JOINED : 0) |
            (slotted && isPlaceholder(word) ? SLOT : 0),
        );
      }
      starts.push(tokens.length);
      idStarts.push(idStart);
      idEnds.push(ids.length);
      flags.push(flag);
    }
  };

  // A one-word verb's forms of several words are a reflexive's with its
  // pronoun (`me levanto` of `levantarse`, `mi alzo` of `alzarsi`).
  const rows = db.$client
    .query<
      {
        form: string;
        id: number;
        lemma: string;
        pos: UdPos;
        sourcePos: string;
      },
      []
    >(
      `SELECT f.form AS form, e.id AS id, e.lemma AS lemma, e.pos AS pos, e.source_pos AS sourcePos FROM forms f JOIN entries e ON e.id = f.entry_id
       WHERE instr(f.form, ' ') > 0
         AND (instr(e.lemma, ' ') > 0 OR (e.pos = 'VERB' AND f.source = ${FormSource.Inflection}))
         AND f.source <> ${FormSource.Abbreviation}
         -- a construction card matches its own pattern (spaced/constructions.ts)
         AND e.source_pos <> '${CONSTRUCTION_SOURCE_POS}'
       ORDER BY f.form, e.id`,
    )
    .iterate();
  const literal = new Set(language.context.literalPhrases.map(lookupKey));
  const clauses = new Set(language.context.clausePhrases.map(lookupKey));
  const ordered = new Set(language.context.orderedPhrases.map(lookupKey));
  const articles = new Set(language.context.nameArticles.map(lookupKey));
  const isArticleName = (lemma: string): boolean => {
    const [article, name, ...more] = lemma.split(" ");
    return (
      article !== undefined &&
      name !== undefined &&
      more.length === 0 &&
      articles.has(lookupKey(article)) &&
      /^\p{Lu}/u.test(name)
    );
  };
  // The rows of one form come one after another.
  let form: string | undefined;
  let idStart = 0;
  let flag = 0;
  for (const row of rows) {
    if (literal.size > 0 && literal.has(lookupKey(row.lemma))) continue;
    if (row.form !== form) {
      if (form !== undefined) add(form, idStart, flag);
      form = row.form;
      idStart = ids.length;
      flag = INTERJECTION | NOUN | ARTICLE_NAME;
    }
    ids.push(row.id);
    if (row.pos === "VERB") flag |= VERB_ENTRY | VERB;
    else if (
      row.pos === "X" &&
      row.sourcePos === "phrase" &&
      tokenize(row.form, locale).some((token) => verbLemmas.has(token.key))
    ) {
      flag |= VERB;
    }
    if (clauses.has(lookupKey(row.lemma))) flag |= CLAUSE;
    if (ordered.has(lookupKey(row.lemma))) flag |= ORDERED;
    if (row.pos !== "INTJ") flag &= ~INTERJECTION;
    if (row.pos !== "NOUN") flag &= ~NOUN;
    if (!isArticleName(row.lemma)) flag &= ~ARTICLE_NAME;
  }
  if (form !== undefined) add(form, idStart, flag);

  // Each phrase under its rarest word, the last phrase first, so that every
  // chain runs in index order.
  const first = new Int32Array(words.length).fill(-1);
  const next = new Int32Array(flags.length).fill(-1);
  const common = new Set(
    [...placeholders, language.context.reflexive].flatMap((word) =>
      word === undefined ? [] : (numbers.get(word) ?? []),
    ),
  );
  for (let i = flags.length - 1; i >= 0; i--) {
    const all = tokens.slice(starts[i]!, starts[i + 1]!);
    const own = all.filter((word) => !common.has(word));
    const rarest = (own.length > 0 ? own : all).reduce((best, word) =>
      counts[word]! < counts[best]! ? word : best,
    );
    next[i] = first[rarest]!;
    first[rarest] = i;
  }
  return {
    words,
    numbers,
    starts: Int32Array.from(starts),
    tokens: Int32Array.from(tokens),
    wordFlags: Uint8Array.from(wordFlags),
    idStarts: Int32Array.from(idStarts),
    idEnds: Int32Array.from(idEnds),
    ids: Int32Array.from(ids),
    flags: Uint8Array.from(flags),
    first,
    next,
  };
};
