import { caseClass, lookupKey } from "@dict/core/lookupKey";
import { CaseClass } from "@dict/core/schema";

/** A word of the context, with what separates it from the word before. */
export type Token = {
  readonly key: string;
  /** How the word is capitalised in the context. */
  readonly caseClass: CaseClass;
  /** Clauses are split at punctuation, so a match can't reach across one. */
  readonly clause: number;
  /** The text between this word and the one before ends a clause. */
  readonly breakBefore: boolean;
  /** Only a hyphen stands between this word and the one before (`что-нибудь`). */
  readonly joinedBefore: boolean;
  /** Only a period, and at most one space, stands between this word and the one before (`т.д.`, `z. B.`). */
  readonly dottedBefore: boolean;
  /** A period that ends nothing stands before it: an ordinal's (`am 17. Oktober`) or an abbreviation's (`bzw. im Mai`). */
  readonly periodInside: boolean;
  /** Only a comma stands between this word and the one before. */
  readonly commaBefore: boolean;
  /** Where the word starts and ends in the text, as UTF-16 indexes. */
  readonly start: number;
  readonly end: number;
};

/** Punctuation that ends a clause, Arabic too. */
const CLAUSE_BREAK = /[.!?;:,،؛؟()[\]{}"„“”«»‹›–—]/u;

/** A hyphen joining two words with no space, which the segmenter splits apart. */
export const JOINING_HYPHEN = /^[-\u2010\u2011]$/u;

/** A period inside an abbreviation (`т.д.`, `z. B.`): with no space, or one. */
const ABBREVIATION_PERIOD = /^\.\s?$/u;

/**
 * A period between letters, where browsers' word segmenters split a word and
 * the server's (Bun's) doesn't: Chromium sends `т` for a click on `т.д.`, and
 * `lenta` for `lenta.ru`. Splitting here too keeps the context's words the
 * client's words.
 */
const INNER_PERIOD = /(?<=\p{L})\.(?=\p{L})/u;

/** `context.ordinals`: what shows that a number with a period is an ordinal. */
export type Ordinals = {
  /** Words it stands after (`am 17. Oktober`), as keys. */
  readonly after: ReadonlyArray<string>;
  /** Words it counts, with nothing of `after` before it (`Köln, 5. September`), as keys. */
  readonly before: ReadonlyArray<string>;
};

/** What of a language's settings (`context`) says that a period ends no clause. */
export type Periods = {
  readonly ordinals?: Ordinals;
  readonly abbreviations: ReadonlyArray<string>;
};

/** A number of up to three digits, or a date (`17.10.`); a year ends its sentence (`bis 1866.`). */
const ORDINAL = /^\p{Nd}{1,3}(?:\.\p{Nd}{1,2})?$/u;

/** Its period, or an abbreviation's, often with a no-break space after it. */
const PERIOD = /^\.\s*$/u;

/** How many words with a period an abbreviation has at most (`z. B.`). */
const MAX_ABBREVIATION_PIECES = 3;

const segmenters = new Map<string, Intl.Segmenter>();

export const segmenterFor = (locale: string): Intl.Segmenter => {
  let segmenter = segmenters.get(locale);
  if (segmenter === undefined) {
    segmenter = new Intl.Segmenter(locale, { granularity: "word" });
    segmenters.set(locale, segmenter);
  }
  return segmenter;
};

/**
 * Most tokenizations kept. A lookup tokenizes its sentence once per feature
 * (phrases, abbreviations, hyphen-joined words, separable verbs), and a
 * reader clicks several words of one sentence: the most recent are kept, the
 * oldest dropped first. At most 500 characters each, as the extension sends.
 */
const RECENT_TOKENIZATIONS = 4096;

const recentTokens = new Map<string, ReadonlyArray<Token>>();

/** The words of `text`, normalized with `lookupKey`. `periods` are the locale's. */
export const tokenize = (
  text: string,
  locale: string,
  periods?: Periods,
): ReadonlyArray<Token> => {
  const key = `${locale}${periods ? "." : ""}\u0000${text}`;
  const kept = recentTokens.get(key);
  if (kept !== undefined) return kept;
  const tokens = wordsOf(text, locale, periods);
  if (recentTokens.size >= RECENT_TOKENIZATIONS) {
    recentTokens.delete(recentTokens.keys().next().value!);
  }
  recentTokens.set(key, tokens);
  return tokens;
};

/** The last of `tokens` is one of `abbreviations`, or ends one of several words (`z. B`). */
const endsInAbbreviation = (
  tokens: ReadonlyArray<Token>,
  abbreviations: ReadonlyArray<string>,
): boolean => {
  let pieces = "";
  for (let n = 1; n <= MAX_ABBREVIATION_PIECES && n <= tokens.length; n++) {
    const token = tokens.at(-n)!;
    pieces = n === 1 ? token.key : `${token.key}. ${pieces}`;
    if (abbreviations.includes(pieces)) return true;
    if (!token.dottedBefore) return false;
  }
  return false;
};

const wordsOf = (
  text: string,
  locale: string,
  periods: Periods | undefined,
): ReadonlyArray<Token> => {
  const ordinals = periods?.ordinals;
  const tokens: Array<Token> = [];
  /** The words that stand after an ordinal. */
  const afterOrdinal = new Set<Token | undefined>();
  let clause = 0;
  let between = "";
  // A period inside a word (`comp.os.minix`, `т.д`) splits it, but ends no clause:
  // `kündigte es in comp.os.minix an` keeps its particle.
  const segments = [...segmenterFor(locale).segment(text)].flatMap(
    ({ segment, isWordLike }) =>
      isWordLike && INNER_PERIOD.test(segment)
        ? segment
            .split(INNER_PERIOD)
            .flatMap((piece, i) => [
              ...(i > 0
                ? [{ segment: ".", isWordLike: false, inner: true }]
                : []),
              { segment: piece, isWordLike: true, inner: false },
            ])
        : [{ segment, isWordLike: isWordLike === true, inner: false }],
  );
  let innerOnly = true;
  let offset = 0;
  for (const { segment, isWordLike, inner } of segments) {
    const start = offset;
    offset += segment.length;
    if (!isWordLike) {
      between += segment;
      innerOnly &&= inner;
      continue;
    }
    const key = lookupKey(segment);
    // A sentence starts with a capital, so `3. und` is an ordinal either way.
    const ordinalBefore =
      ordinals !== undefined &&
      PERIOD.test(between) &&
      ORDINAL.test(tokens.at(-1)?.key ?? "") &&
      (/^\p{Ll}/u.test(segment) ||
        ordinals.before.includes(key) ||
        ordinals.after.includes(tokens.at(-2)?.key ?? "") ||
        // `am 3. und 4. Mai`
        afterOrdinal.has(tokens.at(-2)));
    const periodInside =
      ordinalBefore ||
      (periods !== undefined &&
        PERIOD.test(between) &&
        endsInAbbreviation(tokens, periods.abbreviations));
    const breakBefore =
      tokens.length > 0 &&
      !periodInside &&
      !(innerOnly && between !== "") &&
      CLAUSE_BREAK.test(between);
    if (breakBefore) clause++;
    tokens.push({
      key,
      caseClass: caseClass(segment),
      clause,
      breakBefore,
      joinedBefore: tokens.length > 0 && JOINING_HYPHEN.test(between),
      dottedBefore: tokens.length > 0 && ABBREVIATION_PERIOD.test(between),
      periodInside,
      commaBefore: tokens.length > 0 && /^[,،]$/u.test(between.trim()),
      start,
      end: offset,
    });
    if (ordinalBefore) afterOrdinal.add(tokens.at(-1));
    between = "";
    innerOnly = true;
  }
  return tokens;
};

/** What a phrase of the dictionary keeps of each of its words. */
export type PhraseWord = Pick<Token, "key" | "breakBefore" | "joinedBefore">;

/** Words of lowercase letters with one space between them. */
const PLAIN_WORDS = /^\p{Ll}+(?: \p{Ll}+)*$/u;

/**
 * The words of a stored form (`forms.form`, a `lookupKey`), as `tokenize`
 * cuts them. Most are lowercase letters and spaces, which need no segmenter:
 * a server opening its files reads about a million.
 */
export const phraseWords = (
  form: string,
  locale: string,
): ReadonlyArray<PhraseWord> =>
  PLAIN_WORDS.test(form)
    ? form
        .split(" ")
        .map((key) => ({ key, breakBefore: false, joinedBefore: false }))
    : wordsOf(form, locale, undefined);

/** Where the client clicked: the context as sent, and `at` from the protocol. */
export type Click = {
  readonly context: string;
  /** Which copy of the word in `context` was clicked, from 1. */
  readonly at?: number;
};

/**
 * Where the `at`-th copy of `word` starts in `context`: copies are counted
 * left to right without overlap, on the string as sent, as the protocol says.
 */
export const copyStart = (
  context: string,
  word: string,
  at: number,
): number => {
  let start = -word.length;
  for (let n = 0; n < at; n++) {
    start = context.indexOf(word, start + word.length);
    if (start < 0) return -1;
  }
  return start;
};

/**
 * Context words equal to `word`; a word the client sent with spaces is not
 * looked for. With `at`, only the clicked one, if `at` points at such a word;
 * an `at` that points elsewhere is ignored.
 */
export const positionsOf = (
  tokens: ReadonlyArray<Token>,
  word: string,
  locale: string,
  click?: Click,
): ReadonlyArray<number> => {
  const own = tokenize(word, locale);
  if (own.length !== 1) return [];
  const all = tokens.flatMap((token, i) =>
    token.key === own[0]!.key ? [i] : [],
  );
  if (click?.at === undefined || word === "") return all;
  const start = copyStart(click.context, word, click.at);
  const clicked = all.find((i) => tokens[i]!.start === start);
  return clicked === undefined ? all : [clicked];
};

/** What can come before a sentence's first word inside the context: its end, or an opening quote. */
const SENTENCE_START = /[.!?:…„“"«»‹›]/u;

/**
 * The clicked word is capitalised, and the context shows it inside a
 * sentence rather than at the start of one (or of a quote), so the capital is
 * the word's own. Every occurrence must be, when the click is ambiguous. A
 * single letter (`Vitamin A`) says nothing, nor does one of a script without
 * capitals (Arabic), which counts as capitalised.
 */
export const capitalisedInside = (
  context: string,
  tokens: ReadonlyArray<Token>,
  positions: ReadonlyArray<number>,
): boolean =>
  positions.length > 0 &&
  positions.every(
    (i) =>
      i > 0 &&
      tokens[i]!.caseClass === CaseClass.Capitalised &&
      [...tokens[i]!.key].length > 1 &&
      /^\P{L}*[\p{Ll}\p{Lu}\p{Lt}]/u.test(tokens[i]!.key) &&
      (tokens[i]!.periodInside ||
        !SENTENCE_START.test(
          context.slice(tokens[i - 1]!.end, tokens[i]!.start),
        )),
  );

/** Every occurrence follows, in its clause, one of `words` (`zum Binden`). */
export const preceded = (
  tokens: ReadonlyArray<Token>,
  positions: ReadonlyArray<number>,
  words: ReadonlySet<string>,
): boolean =>
  positions.length > 0 &&
  positions.every(
    (i) => i > 0 && !tokens[i]!.breakBefore && words.has(tokens[i - 1]!.key),
  );

/** Every occurrence is followed, in its clause, by a capitalised word (`der Deutschen Bahn`). */
export const capitalisedNext = (
  tokens: ReadonlyArray<Token>,
  positions: ReadonlyArray<number>,
): boolean =>
  positions.length > 0 &&
  positions.every((i) => {
    const next = tokens[i + 1];
    return (
      next !== undefined &&
      !next.breakBefore &&
      next.caseClass === CaseClass.Capitalised
    );
  });

/** An entry the context adds, and the context words (token indexes) it covers. */
export type ContextHit = {
  readonly id: number;
  readonly tokens: ReadonlyArray<number>;
  /** What it covers when that is less than its words (`n'` of `n'a`), as offsets in the context. */
  readonly spans?: ReadonlyArray<readonly [start: number, end: number]>;
  /** The words a construction is made of (`ne`, `plus`), without the verb it takes; set on a `pattern` card. */
  readonly construction?: ReadonlySet<number>;
  /** What the construction's own verb says of who does it (`voy a`: `=1st person`). */
  readonly grammar?: string;
  /** Shown after the word's own entries, not before (an impersonal `se dice`). */
  readonly after?: boolean;
  /** Shown right after the word's first own entry: one of its uses (`za rok`: "for", then "in, from now"). */
  readonly second?: boolean;
  /** A reflexive's form opening with `context.impersonal.pronoun` (`se vende`): its plain verb gets the rule's label. */
  readonly impersonal?: boolean;
};

/** `hits` with each entry once, at its first hit. */
export const uniqueHits = (
  hits: ReadonlyArray<ContextHit>,
): ReadonlyArray<ContextHit> => {
  const seen = new Set<number>();
  return hits.filter((hit) => !seen.has(hit.id) && seen.add(hit.id));
};

/**
 * The protocol's `match`: what is covered as runs of `context` as sent, a run
 * being words next to each other with what stands between them (`ухо
 * востро`, `кого-нибудь`), in order. `spans` are the covered words' offsets.
 */
export const matchStrings = (
  context: string,
  spans: ReadonlyArray<readonly [start: number, end: number]>,
): ReadonlyArray<string> => {
  const runs: Array<[number, number]> = [];
  for (const [start, end] of [...spans].sort((a, b) => a[0] - b[0])) {
    const last = runs.at(-1);
    if (
      last !== undefined &&
      !/[\p{L}\p{N}]/u.test(context.slice(last[1], start))
    ) {
      last[1] = Math.max(last[1], end);
    } else {
      runs.push([start, end]);
    }
  }
  return runs.map(([start, end]) => context.slice(start, end));
};
