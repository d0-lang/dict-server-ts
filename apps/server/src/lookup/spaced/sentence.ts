import type { DictionaryDb } from "@dict/core/DictionaryDb";
import { lookupKey } from "@dict/core/lookupKey";
import { CaseClass, type UdPos } from "@dict/core/schema";
import type { LookupResult } from "../common/entries.ts";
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
import { type Capitals, ownEntries } from "../word/ownEntries.ts";

const keySets = new WeakMap<ReadonlyArray<string>, ReadonlySet<string>>();

/** A setting's words as a sentence's are compared with them, made once per list. */
export const keysOf = (words: ReadonlyArray<string>): ReadonlySet<string> => {
  let keys = keySets.get(words);
  if (keys === undefined) {
    keys = new Set(words.map(lookupKey));
    keySets.set(words, keys);
  }
  return keys;
};

/** What ends a sentence, Arabic too. */
const SENTENCE_END = /[.!?؟\n]/u;

/**
 * A word of a sentence, with what the sentence and the dictionary say of it.
 * Each fact is worked out when a rule asks for it. A fact belongs here when
 * more than one rule needs it. It says what the word can be, never what it
 * is: that is only decided for the clicked word.
 */
export class Word {
  readonly #query: SentenceQuery;
  readonly #words: ReadonlyArray<Word>;
  readonly #tokens: ReadonlyArray<Token>;
  readonly #token: Token;
  #alone: LookupResult | undefined;
  readonly index: number;
  /** The word as the dictionary's forms are spelled (`lookupKey`). */
  readonly key: string;

  constructor(
    query: SentenceQuery,
    tokens: ReadonlyArray<Token>,
    words: ReadonlyArray<Word>,
    index: number,
  ) {
    this.#query = query;
    this.#tokens = tokens;
    this.#words = words;
    this.#token = tokens[index]!;
    this.index = index;
    this.key = this.#token.key;
  }

  get #db(): DictionaryDb {
    return this.#query.db;
  }

  /** The word as the sentence writes it. */
  get text(): string {
    return this.#query.context.slice(this.#token.start, this.#token.end);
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

  /** The word after it in the text, past the end of its clause too. */
  get next(): Word | undefined {
    return this.#words[this.index + 1];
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

  /** Only a hyphen stands between it and the word before (`что-нибудь`). */
  get joinedBefore(): boolean {
    return this.#token.joinedBefore;
  }

  /** The words of its clause, itself too. */
  get clause(): ReadonlyArray<Word> {
    const { clause } = this.#token;
    return this.#words.filter((word) => word.#token.clause === clause);
  }

  /** Both stand in one clause. */
  sharesClause(other: Word): boolean {
    return this.#token.clause === other.#token.clause;
  }

  /**
   * It ends its clause, or one of `conjunctions` comes next, which opens the
   * next part of it (`ich mache das | und das freut mich`).
   */
  endsPart(conjunctions: ReadonlySet<string>): boolean {
    const next = this.after;
    return next === undefined || conjunctions.has(next.key);
  }

  /** It is the first word of its sentence. */
  get opensSentence(): boolean {
    const last = this.#tokens[this.index - 1];
    return (
      last === undefined ||
      (!this.#token.ordinalBefore &&
        SENTENCE_END.test(
          this.#query.context.slice(last.end, this.#token.start),
        ))
    );
  }

  /** Its sentence ends in a question mark. */
  get inQuestion(): boolean {
    const { context } = this.#query;
    let from = this.#token.end;
    for (const token of this.#tokens.slice(this.index + 1)) {
      if (
        !token.ordinalBefore &&
        SENTENCE_END.test(context.slice(from, token.start))
      )
        break;
      from = token.end;
    }
    const end = SENTENCE_END.exec(context.slice(from))?.[0];
    return end === "?" || end === "؟";
  }

  /** The words before it in its clause, the nearest first. */
  get wordsBefore(): ReadonlyArray<Word> {
    return this.clause.filter((word) => word.index < this.index).reverse();
  }

  /** How its capitals are written. */
  get caseClass(): CaseClass {
    return this.#token.caseClass;
  }

  /** It is written without a capital. */
  get lowercase(): boolean {
    return this.caseClass === CaseClass.Lower;
  }

  /** Its capital is its own, not the sentence's first letter's. */
  get capitalInside(): boolean {
    return capitalisedInside(this.#query.context, this.#tokens, [this.index]);
  }

  /** The dictionary's entries it is a form of, the likeliest first. */
  get rows(): ReadonlyArray<FormRow> {
    return formRows(this.#db, this.key);
  }

  /** The parts of the hyphen-joined word it is in, in order (`из-за`), or it alone. */
  get hyphenParts(): ReadonlyArray<Word> {
    let first = this.index;
    let last = this.index;
    while (this.#words[first]!.joinedBefore) first--;
    while (this.#words[last + 1]?.joinedBefore === true) last++;
    return this.#words.slice(first, last + 1);
  }

  /** `rows` of the whole hyphen-joined word it is in: `из-за` for its `за`. */
  get wholeRows(): ReadonlyArray<FormRow> {
    const parts = this.hyphenParts;
    return parts.length === 1
      ? this.rows
      : formRows(this.#db, parts.map(({ key }) => key).join("-"));
  }

  /** What the likeliest of them is. */
  get firstPos(): UdPos | undefined {
    return this.rows[0]?.pos;
  }

  /** What a click on it finds without the sentence. */
  get alone(): LookupResult {
    const { db, language } = this.#query;
    return (this.#alone ??= ownEntries(db, language, this.text));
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
  const tokens = tokenize(context, language.code, language.context.ordinals);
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
