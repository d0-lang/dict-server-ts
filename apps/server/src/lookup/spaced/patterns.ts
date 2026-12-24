import {
  NEGATIVE_LABEL,
  MAX_GAP,
  parsePattern,
  type PatternPart,
  patternKey,
  readConstructions,
} from "@dict/core/constructions";
import { lookupKey } from "@dict/core/lookupKey";
import { formRows } from "../common/forms.ts";
import type { ContextHit } from "../common/tokenize.ts";
import { cardEntryIds } from "./constructions.ts";
import { isBreak, type TaggedPiece, taggedPieces } from "./partOfSpeech.ts";
import type { Sentence } from "./sentence.ts";
import { whoOf } from "./who.ts";

/**
 * `pattern` cards (`languages/<lang>/constructions.toml`): words that mean
 * something only together, often apart and written onto other words (`il n'en
 * reste plus`, `elle n'a plus qu'à attendre`). A click on any of them shows
 * the card first, all of them underlined. They are looked for among the
 * tagger's pieces, where an elided word is a word of its own.
 */

type Prepared = {
  readonly key: string;
  readonly parts: ReadonlyArray<PatternPart>;
};

/** Every way of every card, per language. */
const prepared = new Map<string, ReadonlyArray<Prepared>>();

const patternsOf = (code: string): ReadonlyArray<Prepared> => {
  let patterns = prepared.get(code);
  if (patterns === undefined) {
    const file = readConstructions(code);
    patterns = (file?.pattern ?? []).flatMap((card) =>
      card.pattern.map((pattern) => ({
        key: lookupKey(patternKey(card)),
        parts: parsePattern(pattern, file!.sets),
      })),
    );
    prepared.set(code, patterns);
  }
  return patterns;
};

/**
 * Whether a piece hangs on the one before by a hyphen as part of a longer word
 * (`à` of `c'est-à-dire`); a pronoun is a word of its own (`est-ce`,
 * `laisse-moi`).
 */
const isHyphenated = ({ context }: Sentence, piece: TaggedPiece): boolean =>
  piece.tag !== "PRON" &&
  /[-\u2010\u2011]$/u.test(context.slice(0, piece.start));

const isVerb = (tag: string) => /^(?:VERB|AUX)/u.test(tag);

/** Where each part of a pattern stands, from piece `from` on; undefined when it doesn't. */
const matchFrom = (
  s: Sentence,
  pieces: ReadonlyArray<TaggedPiece>,
  parts: ReadonlyArray<PatternPart>,
  from: number,
): ReadonlyArray<number> | undefined => {
  const fits = (part: PatternPart, i: number): boolean => {
    const { key, tag } = pieces[i]!;
    return (
      part.words.has(key) ||
      part.tags.some((one) => tag === one || tag.startsWith(`${one}:`)) ||
      (part.lemmas.size > 0 &&
        isVerb(tag) &&
        formRows(s.db, key).some((row) => part.lemmas.has(row.lemma)))
    );
  };
  if (!fits(parts[0]!, from)) return undefined;
  const at = [from];
  for (const part of parts.slice(1)) {
    let i = at.at(-1)! + 1;
    const last = part.gap === undefined ? i : i + MAX_GAP;
    const beforeVerb = part.tags.some(isVerb);
    while (pieces[i] !== undefined && !fits(part, i)) {
      const { key, tag } = pieces[i]!;
      if (isBreak(pieces[i]!) || part.gap?.not.has(key)) return undefined;
      if (i >= last && !(beforeVerb && /^(?:PRON|ADV)$/u.test(tag))) {
        return undefined;
      }
      i++;
    }
    if (
      pieces[i] === undefined ||
      i > last + MAX_GAP ||
      isHyphenated(s, pieces[i]!)
    ) {
      return undefined;
    }
    at.push(i);
  }
  return at;
};

/** The negation right before the verb at `from`, or before its object pronouns: `no te voy a llamar`. */
const negationBefore = (
  s: Sentence,
  pieces: ReadonlyArray<TaggedPiece>,
  from: number,
): number | undefined => {
  let i = from - 1;
  while (pieces[i]?.tag === "PRON") i--;
  const key = pieces[i]?.key;
  return key !== undefined &&
    s.language.context.constructionNegation.includes(key)
    ? i
    : undefined;
};

type Found = {
  readonly key: string;
  /** The pieces of its words, and those with its verb. */
  readonly words: ReadonlyArray<number>;
  readonly covered: ReadonlyArray<number>;
  /** What its own verb says of who does it (`voy a`: `=who: I`), after `=negative` with a negation before it; or empty. */
  readonly grammar: string;
  /** How many parts it has, and how far apart the outer ones are. */
  readonly parts: number;
  readonly length: number;
};

/** Whether `a` says more than `b`: more words, then more around them (`il faut` with a verb), then closer together. */
const isBetter = (a: Found, b: Found): boolean =>
  a.words.length !== b.words.length
    ? a.words.length > b.words.length
    : a.parts !== b.parts
      ? a.parts > b.parts
      : a.length < b.length;

/**
 * The card of the clicked word's construction; the best one when it is in
 * several (`ne … plus que`, not `ne … plus`). One whose verb is negated covers
 * the negation and says so (`no voy a comer`). The verb a construction takes
 * (`está durmiendo`) and one with a word of it written onto it (`n'oublie
 * pas`) were clicked for themselves: the card comes after their entries, and
 * says what they do there. Their own card still comes first (`n'ai` of `je
 * n'ai jamais vu`).
 */
export const patternHits = (s: Sentence): ReadonlyArray<ContextHit> => {
  // A word the grammar file has as the construction itself (`c'è`) says it already.
  const own = lookupKey(patternKey({ headword: s.word }));
  const patterns = patternsOf(s.language.code).filter(({ key }) => key !== own);
  if (patterns.length === 0) return [];
  const pieces = taggedPieces(s);
  if (pieces === undefined) return [];
  const clickedTokens = s.clicked.map((i) => s.tokens[i]!);
  const clicked = new Set(
    pieces.flatMap(({ start }, i) =>
      clickedTokens.some((token) => start >= token.start && start < token.end)
        ? [i]
        : [],
    ),
  );
  const host = Math.max(...clicked);
  const hostIsVerb = clicked.size > 0 && isVerb(pieces[host]!.tag);
  let best: Found | undefined;
  /** The best of those the clicked word was not clicked for. */
  let beside: Found | undefined;
  for (const { key, parts } of patterns) {
    for (let from = 0; from < pieces.length; from++) {
      const at = matchFrom(s, pieces, parts, from);
      if (at === undefined) continue;
      const of = (role: PatternPart["role"]) =>
        at.filter((_, k) => parts[k]!.role === role);
      const words = of("word");
      const covered = [...words, ...of("verb")].sort((a, b) => a - b);
      const verb = parts.findIndex((part) => part.lemmas.size > 0);
      const not = verb === 0 ? negationBefore(s, pieces, from) : undefined;
      if (not !== undefined) covered.unshift(not);
      if (!covered.some((i) => clicked.has(i))) continue;
      const found = {
        key,
        words,
        covered,
        grammar: [
          not === undefined ? undefined : `=${NEGATIVE_LABEL}`,
          verb < 0
            ? undefined
            : whoOf(s.db, s.language, pieces[at[verb]!]!.key, (lemma) =>
                parts[verb]!.lemmas.has(lemma),
              ),
        ]
          .filter((one) => one !== undefined)
          .join(", "),
        parts: parts.length,
        length: at.at(-1)! - at[0]!,
      };
      const clickedForItself =
        !words.includes(host) &&
        (hostIsVerb || !words.some((i) => clicked.has(i)));
      if (clickedForItself) {
        if (beside === undefined || isBetter(found, beside)) beside = found;
      } else if (best === undefined || isBetter(found, best)) {
        best = found;
      }
    }
  }
  const tokensOf = (at: ReadonlyArray<number>) =>
    new Set(
      at
        .map((i) =>
          s.tokens.findIndex(
            ({ start, end }) =>
              pieces[i]!.start >= start && pieces[i]!.start < end,
          ),
        )
        .filter((i) => i >= 0),
    );
  const hitsOf = (
    found: Found | undefined,
    after: boolean,
  ): ReadonlyArray<ContextHit> =>
    found === undefined
      ? []
      : cardEntryIds(s.db, found.key).map((id) => ({
          id,
          tokens: [...tokensOf(found.covered)],
          spans: found.covered.map((i): readonly [number, number] => [
            pieces[i]!.start,
            pieces[i]!.start + pieces[i]!.length,
          ]),
          construction: tokensOf(found.words),
          ...(found.grammar === "" ? {} : { grammar: found.grammar }),
          ...(after ? { after } : {}),
        }));
  return [...hitsOf(best, false), ...hitsOf(beside, true)];
};
