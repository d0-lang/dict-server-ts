import type { DictionaryDb } from "@dict/core/DictionaryDb";
import { lookupKey } from "@dict/core/lookupKey";
import type { UdPos } from "@dict/core/schema";
import { type FormRow, formRows } from "../common/forms.ts";
import type { SentenceQuery } from "../common/reader.ts";
import {
  capitalisedInside,
  capitalisedNext,
  positionsOf,
  preceded,
  type Token,
  tokenize,
} from "../common/tokenize.ts";
import type { Capitals } from "../word/ownEntries.ts";

const keySets = new WeakMap<ReadonlyArray<string>, ReadonlySet<string>>();

/** A setting's words as a sentence's are compared with them, made once per list. */
const keysOf = (words: ReadonlyArray<string>): ReadonlySet<string> => {
  let keys = keySets.get(words);
  if (keys === undefined) {
    keys = new Set(words.map(lookupKey));
    keySets.set(words, keys);
  }
  return keys;
};

/**
 * A word of a sentence, with what the sentence and the dictionary say of it.
 * Each fact is worked out when a rule asks for it. A fact belongs here when
 * more than one rule needs it. It says what the word can be, never what it
 * is: that is only decided for the clicked word.
 */
export class Word {
  readonly #db: DictionaryDb;
  readonly #context: string;
  readonly #words: ReadonlyArray<Word>;
  readonly #tokens: ReadonlyArray<Token>;
  readonly index: number;

  constructor(
    { db, context }: SentenceQuery,
    tokens: ReadonlyArray<Token>,
    words: ReadonlyArray<Word>,
    index: number,
  ) {
    this.#db = db;
    this.#context = context;
    this.#tokens = tokens;
    this.#words = words;
    this.index = index;
  }

  get #token(): Token {
    return this.#tokens[this.index]!;
  }

  /** The word as the dictionary's forms are spelled (`lookupKey`). */
  get key(): string {
    return this.#token.key;
  }

  /** It is one of a setting's words. */
  isOneOf(words: ReadonlyArray<string>): boolean {
    return keysOf(words).has(this.key);
  }

  /** The word before it in its clause. */
  get before(): Word | undefined {
    return this.opensClause ? undefined : this.#words[this.index - 1];
  }

  /** The word after it in its clause. */
  get after(): Word | undefined {
    return this.endsClause ? undefined : this.#words[this.index + 1];
  }

  /** Nothing, or punctuation, stands before it. */
  get opensClause(): boolean {
    return this.index === 0 || this.#token.breakBefore;
  }

  /** Nothing, or punctuation, stands after it. */
  get endsClause(): boolean {
    return this.#tokens[this.index + 1]?.breakBefore !== false;
  }

  /** Only a comma stands before it. */
  get afterComma(): boolean {
    return this.#token.commaBefore;
  }

  /** The words of its clause, itself too. */
  get clause(): ReadonlyArray<Word> {
    const { clause } = this.#token;
    return this.#words.filter((word) => word.#token.clause === clause);
  }

  /** The words before it in its clause, the nearest first. */
  get wordsBefore(): ReadonlyArray<Word> {
    return this.clause.filter((word) => word.index < this.index).reverse();
  }

  /** Its capital is its own, not the sentence's first letter's. */
  get capitalInside(): boolean {
    return capitalisedInside(this.#context, this.#tokens, [this.index]);
  }

  /** The dictionary's entries it is a form of, the likeliest first. */
  get rows(): ReadonlyArray<FormRow> {
    return formRows(this.#db, this.key);
  }

  /** One of its entries is a `pos`. */
  canBe(...pos: ReadonlyArray<UdPos>): boolean {
    return this.rows.some((row) => pos.includes(row.pos));
  }
}

/**
 * A word clicked in a sentence of a language written with spaces, with the
 * sentence cut into words once: `clicked` are the indexes of the clicked
 * word among `words` and `tokens` (one, when the client says where).
 */
export type Sentence = SentenceQuery & {
  readonly tokens: ReadonlyArray<Token>;
  readonly words: ReadonlyArray<Word>;
  readonly clicked: ReadonlyArray<number>;
};

export const sentenceOf = (query: SentenceQuery): Sentence => {
  const { context, at, word, language } = query;
  const tokens = tokenize(context, language.code);
  const words: Array<Word> = [];
  for (let i = 0; i < tokens.length; i++) {
    words.push(new Word(query, tokens, words, i));
  }
  return {
    ...query,
    tokens,
    words,
    clicked: positionsOf(tokens, word, language.code, { context, at }),
  };
};

/**
 * `holds` for the clicked word: for every copy of it, when the client doesn't
 * say which was clicked, and for none when the sentence hasn't got it.
 */
export const clickedIs = (
  s: Sentence,
  holds: (word: Word) => boolean,
): boolean =>
  s.clicked.length > 0 && s.clicked.every((i) => holds(s.words[i]!));

/**
 * What the sentence says of the clicked word's capitals. In a language that
 * capitalises nouns (`context.capitalNouns`), a capital inside the sentence
 * makes it a noun, before another capital maybe a name, after a nominalizer
 * (`das Laufen`) a nominalized verb; in others, a name (`asName`).
 */
export const capitalsOf = (s: Sentence): Capitals => {
  const inside = capitalisedInside(s.context, s.tokens, s.clicked);
  const capitalInside = s.language.context.capitalNouns && inside;
  return {
    asName: inside && !capitalInside,
    capitalInside,
    capitalNext: capitalInside && capitalisedNext(s.tokens, s.clicked),
    nominalized:
      capitalInside &&
      preceded(s.tokens, s.clicked, new Set(s.language.context.nominalizers)),
  };
};
