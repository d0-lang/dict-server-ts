import type { AnyOf } from "@dict/core/anyOf";
import {
  MAX_GAP,
  parsePattern,
  type PatternPart,
  patternKey,
  readConstructions,
} from "@dict/core/constructions";
import { parseReadings } from "@dict/core/formGrammar";
import { lookupKey } from "@dict/core/lookupKey";
import { formRows } from "../common/forms.ts";
import type { ContextHit } from "../common/tokenize.ts";
import { cardEntryIds } from "./constructions.ts";
import {
  dictionaryPieces,
  isBreak,
  type TaggedPiece,
  taggedPieces,
} from "./partOfSpeech.ts";
import type { Sentence } from "./sentence.ts";
import { isSomeone } from "./someone.ts";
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
  /** Its title is one word: the card is that word's, not a phrase's. */
  readonly isOneWord: boolean;
  /** The word's own meaning comes before the card's. */
  readonly coreFirst: boolean | undefined;
  /** The words of each part that is nothing else: a sentence without one of them has no match. */
  readonly needs: ReadonlyArray<ReadonlySet<string>>;
};

/** Every way of every card, in the file's order, and which can match a sentence with a word. */
type Patterns = {
  readonly all: ReadonlyArray<Prepared>;
  /** Positions in `all` by each word of a part they need (the one with the fewest). */
  readonly byWord: ReadonlyMap<string, ReadonlyArray<number>>;
  /** Those that need no word: they may match any sentence. */
  readonly anywhere: ReadonlyArray<number>;
};

const prepared = new Map<string, Patterns>();

const indexOf = (all: ReadonlyArray<Prepared>): Patterns => {
  const byWord = new Map<string, Array<number>>();
  const anywhere: Array<number> = [];
  all.forEach(({ needs }, i) => {
    if (needs.length === 0) {
      anywhere.push(i);
      return;
    }
    const fewest = needs.reduce((a, b) => (b.size < a.size ? b : a));
    for (const word of fewest) {
      const list = byWord.get(word);
      if (list === undefined) byWord.set(word, [i]);
      else list.push(i);
    }
  });
  return { all, byWord, anywhere };
};

/** The patterns a sentence of the words `keys` has the needed words of, in the file's order. */
const possible = (
  { all, byWord, anywhere }: Patterns,
  keys: ReadonlySet<string>,
): ReadonlyArray<Prepared> => {
  const found = new Set(anywhere);
  for (const key of keys) for (const i of byWord.get(key) ?? []) found.add(i);
  return [...found]
    .sort((a, b) => a - b)
    .map((i) => all[i]!)
    .filter(({ needs }) => needs.every((words) => !words.isDisjointFrom(keys)));
};

const patternsOf = (code: string): Patterns => {
  let patterns = prepared.get(code);
  if (patterns === undefined) {
    const file = readConstructions(code);
    const all = (file?.pattern ?? []).flatMap((card) =>
      card.pattern.map((pattern) => {
        const parts = parsePattern(pattern, file!.sets);
        return {
          key: lookupKey(patternKey(card)),
          parts,
          isOneWord: !/[ …]/u.test(card.headword),
          coreFirst: card.coreFirst,
          needs: parts
            .filter((part) => part.tags.length === 0 && part.lemmas.size === 0)
            .map((part) => part.words),
        };
      }),
    );
    patterns = indexOf(all);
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

/**
 * Tags of ours: a person or an animal in a case, in the accusative for sure
 * (`za kolegę`, not `za nią`, which is the instrumental too, "after her"), and
 * a noun that can be in the instrumental (`został lekarzem`, "became a
 * doctor", not `został rok`, "a year is left") or the genitive (`сміється з
 * брата`, "laughs at", not `сміється з братом`, "with").
 */
const IN_CASE = [
  "SOMEONE:Acc",
  "SOMEONE:Ins",
  "SOMEONE:Gen",
  "NOUN:Ins",
  "NOUN:Gen",
] as const;

const isInCase = (
  { db, language: { formGrammar } }: Sentence,
  key: string,
  tag: (typeof IN_CASE)[number],
): boolean => {
  if (formGrammar === undefined) return false;
  const { accusative, instrumental, genitive } = formGrammar.cases;
  const kase = {
    "SOMEONE:Acc": accusative,
    "SOMEONE:Ins": instrumental,
    "SOMEONE:Gen": genitive,
    "NOUN:Ins": instrumental,
    "NOUN:Gen": genitive,
  }[tag];
  const numbers = new Set(Object.values(formGrammar.numbers));
  if (tag.startsWith("NOUN:")) {
    const rows = formRows(db, key);
    return (
      rows[0]?.pos === "NOUN" &&
      rows.some(
        (row) =>
          row.pos === "NOUN" &&
          parseReadings(row.grammar, numbers).some((r) => r.case === kase),
      )
    );
  }
  if (kase === undefined || !isSomeone(db, numbers, key, kase)) return false;
  return (
    kase !== accusative ||
    !formRows(db, key).some((row) =>
      parseReadings(row.grammar, numbers).some((r) => r.case === instrumental),
    )
  );
};

const isTagged = (tag: string, one: string): boolean =>
  tag === one || tag.startsWith(`${one}:`);

const QUOTE = /^[\p{Pi}\p{Pf}\p{Ps}\p{Pe}"']+$/u;

/**
 * Quotes, brackets and the dot of an ordinal are inside a clause: `wird oft als
 * „Gesetz“ bezeichnet`, `wurde im 17. Jahrhundert zerstört`, not `Er wird 18.
 * Gäste kamen …`.
 */
const isInsideClause = (
  { context }: Sentence,
  pieces: ReadonlyArray<TaggedPiece>,
  i: number,
): boolean => {
  const { key } = pieces[i]!;
  const next = pieces[i + 1];
  return (
    QUOTE.test(key) ||
    (key === "." &&
      /^\p{Nd}{1,2}$/u.test(pieces[i - 1]?.key ?? "") &&
      next !== undefined &&
      ((/^(?:NOUN|PROPN)/u.test(next.tag) &&
        /^(?:ADP|DET|CCONJ)/u.test(pieces[i - 2]?.tag ?? "")) ||
        /^\p{Ll}/u.test(context.slice(next.start))))
  );
};

const isVerb = (tag: string) => /^(?:VERB|AUX)/u.test(tag);

/**
 * The verbs each piece is a form of, looked up once per sentence; one that is
 * only reflexive without its particle too (`śmiać` of `śmiać się`).
 */
const verbsOf = (
  { db, language }: Sentence,
  pieces: ReadonlyArray<TaggedPiece>,
): ((i: number) => ReadonlyArray<string>) => {
  const particles = (language.context.reflexiveParticles ?? []).map(
    (particle) => ` ${particle}`,
  );
  const bare = (lemma: string): ReadonlyArray<string> => {
    const particle = particles.find((one) => lemma.endsWith(one));
    return particle === undefined
      ? [lemma]
      : [lemma, lemma.slice(0, -particle.length)];
  };
  const known: Array<ReadonlyArray<string> | undefined> = [];
  return (i) =>
    (known[i] ??= isVerb(pieces[i]!.tag)
      ? formRows(db, pieces[i]!.key).flatMap((row) => bare(row.lemma))
      : []);
};

/** Where each part of a pattern stands, from piece `from` on; undefined when it doesn't. */
const matchFrom = (
  s: Sentence,
  pieces: ReadonlyArray<TaggedPiece>,
  parts: ReadonlyArray<PatternPart>,
  from: number,
  verbs: (i: number) => ReadonlyArray<string>,
): ReadonlyArray<number> | undefined => {
  const isAnyOf = ({ words, lemmas, tags }: AnyOf, i: number): boolean => {
    const { key, tag } = pieces[i]!;
    return (
      words.has(key) ||
      tags.some(
        (one) =>
          isTagged(tag, one) ||
          IN_CASE.some((tag) => tag === one && isInCase(s, key, tag)),
      ) ||
      (lemmas.size > 0 && verbs(i).some((lemma) => lemmas.has(lemma)))
    );
  };
  // What may not follow is asked of each word a gap may end at: in `wird
  // bestimmt morgen geliefert` the participle is the one that ends the clause.
  const fits = (part: PatternPart, i: number): boolean => {
    if (!isAnyOf(part, i) || isAnyOf(part.not, i)) return false;
    let next = i + 1;
    // past a quote that opened in the gap: `wird als „gebaut“ gelten`
    if (
      part.gap?.whole &&
      pieces.slice(from, i).some(({ key }) => QUOTE.test(key))
    ) {
      while (QUOTE.test(pieces[next]?.key ?? "")) next++;
    }
    return !(part.notBefore && pieces[next] && isAnyOf(part.notBefore, next));
  };
  if (!fits(parts[0]!, from) || isHyphenated(s, pieces[from]!)) {
    return undefined;
  }
  const { notAfter } = parts[0]!;
  if (notAfter && pieces[from - 1] && isAnyOf(notAfter, from - 1)) {
    return undefined;
  }
  const at = [from];
  for (const part of parts.slice(1)) {
    let i = at.at(-1)! + 1;
    const last =
      part.gap === undefined ? i : part.gap.whole ? Infinity : i + MAX_GAP;
    const beforeVerb = part.tags.some(isVerb);
    while (pieces[i] !== undefined && !fits(part, i)) {
      const piece = pieces[i]!;
      if (part.gap?.whole && isInsideClause(s, pieces, i)) {
        i++;
        continue;
      }
      if (isBreak(piece) || (part.gap && isAnyOf(part.gap.not, i))) {
        return undefined;
      }
      if (i >= last && !(beforeVerb && /^(?:PRON|ADV)$/u.test(piece.tag))) {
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

type Found = {
  readonly key: string;
  /** The pieces of its words, and those with its verb. */
  readonly words: ReadonlyArray<number>;
  readonly covered: ReadonlyArray<number>;
  /** The pieces of all its parts, those around it too (`(grać*) na [gitarze]`). */
  readonly all: ReadonlyArray<number>;
  /** What its own verb says of who does it (`voy a`: `=1st person`); or empty. */
  readonly grammar: string;
  /** How many parts it has, and how far apart the outer ones are. */
  readonly parts: number;
  readonly length: number;
  /** A preposition's own card: of two, only the better is shown. */
  readonly isPreposition: boolean;
};

/** Whether `a` says more than `b`: more words, then more around them (`il faut` with a verb), then closer together. */
const isBetter = (a: Found, b: Found): boolean =>
  a.words.length !== b.words.length
    ? a.words.length > b.words.length
    : a.parts !== b.parts
      ? a.parts > b.parts
      : a.length < b.length;

/** The constructions the clicked word is in, and the pieces they are found among. */
type OfWord = {
  readonly pieces: ReadonlyArray<TaggedPiece>;
  readonly best?: Found | undefined;
  /** The best of those that are one of the word's uses, after its core meaning. */
  readonly second?: Found | undefined;
  /** The best of those the clicked word was not clicked for. */
  readonly beside?: Found | undefined;
};

/** The words of the sentence the pieces `at` are in. */
const tokensOf = (
  s: Sentence,
  pieces: ReadonlyArray<TaggedPiece>,
  at: ReadonlyArray<number>,
): ReadonlySet<number> =>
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

/**
 * The words of the clicked word's construction, those around it too (`na` of
 * `gra na gitarze`: the verb as well); undefined when it is in none.
 */
export const constructionAround = (
  s: Sentence,
): ReadonlySet<number> | undefined => {
  const { pieces, best, second } = constructionsOf(s);
  const found =
    best !== undefined && second !== undefined && isBetter(second, best)
      ? second
      : (best ?? second);
  return found && tokensOf(s, pieces, found.all);
};

/**
 * The card of the clicked word's construction; the best one when it is in
 * several (`ne … plus que`, not `ne … plus`). The verb a construction takes
 * (`está durmiendo`) and one with a word of it written onto it (`n'oublie
 * pas`, `de l'eau`) were clicked for themselves: the card comes after their entries, and
 * says what they do there. Their own card still comes first (`n'ai` of `je
 * n'ai jamais vu`). A preposition's own card, and one with `coreFirst`, comes right after the
 * word's core meaning.
 */
export const patternHits = (s: Sentence): ReadonlyArray<ContextHit> => {
  const { pieces, best, second, beside } = constructionsOf(s);
  const hitsOf = (
    found: Found | undefined,
    place: Pick<ContextHit, "after" | "second">,
  ): ReadonlyArray<ContextHit> =>
    found === undefined
      ? []
      : cardEntryIds(s.db, found.key).map((id) => ({
          id,
          tokens: [...tokensOf(s, pieces, found.covered)],
          spans: found.covered.map((i): readonly [number, number] => [
            pieces[i]!.start,
            pieces[i]!.start + pieces[i]!.length,
          ]),
          construction: tokensOf(s, pieces, found.words),
          ...(found.grammar === "" ? {} : { grammar: found.grammar }),
          ...place,
        }));
  return [
    ...hitsOf(best, {}),
    ...hitsOf(second, { second: true }),
    ...hitsOf(beside, { after: true }),
  ];
};

const constructionsOf = (s: Sentence): OfWord => {
  // A word the grammar file has as the construction itself (`c'è`) says it already.
  const own = lookupKey(patternKey({ headword: s.word }));
  const patterns = patternsOf(s.language.code);
  if (patterns.all.length === 0) return { pieces: [] };
  const pieces = taggedPieces(s) ?? dictionaryPieces(s);
  const clickedTokens = s.clicked.map((i) => s.tokens[i]!);
  const clicked = new Set(
    pieces.flatMap(({ start }, i) =>
      clickedTokens.some((token) => start >= token.start && start < token.end)
        ? [i]
        : [],
    ),
  );
  const host = Math.max(...clicked);
  const hostIsContent =
    clicked.size > 0 && /^(?:VERB|AUX|NOUN|ADJ|PROPN)/u.test(pieces[host]!.tag);
  const keys = new Set(pieces.map((piece) => piece.key));
  const verbs = verbsOf(s, pieces);
  let best: Found | undefined;
  let second: Found | undefined;
  let beside: Found | undefined;
  for (const { key, parts, isOneWord, coreFirst } of possible(patterns, keys)) {
    if (key === own) continue;
    for (let from = 0; from < pieces.length; from++) {
      const at = matchFrom(s, pieces, parts, from, verbs);
      if (at === undefined) continue;
      const of = (role: PatternPart["role"]) =>
        at.filter((_, k) => parts[k]!.role === role);
      const words = of("word");
      const covered = [...words, ...of("verb")].sort((a, b) => a - b);
      // One only around it says nothing of the card (`na` of `czekam na ciebie`).
      const verb = parts.findIndex(
        (part) => part.lemmas.size > 0 && part.role !== "around",
      );
      if (!covered.some((i) => clicked.has(i))) continue;
      const found = {
        key,
        words,
        covered,
        all: at,
        grammar:
          verb < 0
            ? ""
            : (whoOf(s.db, s.language, pieces[at[verb]!]!.key, (lemma) =>
                parts[verb]!.lemmas.has(lemma),
              ) ?? ""),
        parts: parts.length,
        length: at.at(-1)! - at[0]!,
        isPreposition: isOneWord && pieces[words[0]!]!.tag.startsWith("ADP"),
      };
      const clickedForItself =
        !words.includes(host) &&
        (hostIsContent || !words.some((i) => clicked.has(i)));
      // A preposition's card names one of its uses, and its core meaning is
      // right too (`za rok` "for", then "in, from now").
      const isUse = coreFirst ?? found.isPreposition;
      if (!clickedForItself && isUse) {
        if (second === undefined || isBetter(found, second)) second = found;
      } else if (clickedForItself) {
        if (beside === undefined || isBetter(found, beside)) beside = found;
      } else if (best === undefined || isBetter(found, best)) {
        best = found;
      }
    }
  }
  // `вірю в тебе` is "believe in", not `у тебе` "at your place".
  if (best?.isPreposition && second !== undefined) {
    if (isBetter(second, best)) best = undefined;
    else second = undefined;
  }
  return { pieces, best, second, beside };
};
