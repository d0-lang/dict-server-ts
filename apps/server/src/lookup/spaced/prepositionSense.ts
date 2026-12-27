import { lookupKey } from "@dict/core/lookupKey";
import { parseTaken, type Taken } from "@dict/core/takes";
import {
  type LookupEntry,
  type LookupResult,
  type LookupSense,
  sameEntry,
  takenBy,
} from "../common/entries.ts";
import { formRows } from "../common/forms.ts";
import { constructionAround } from "./patterns.ts";
import { nounAfter, takes } from "./prepositionCase.ts";
import type { Sentence } from "./sentence.ts";
import { isSomeone } from "./someone.ts";

/**
 * The sense a preposition with the word says is meant comes second in its
 * entry, after the plain one, which a reader needs to follow it and which
 * a wrong guess leaves in place: Polish `wyjść` is "to walk out", and in
 * `wyszła za kolegę` "to get married". `firstSenses.tsv` names the senses and their prepositions
 * (`senses.takes`), with the noun after them where that decides: `wyszedł za
 * drzwi` is "out the door", and `wyszedł za nią` can be "after her". The
 * sense says which preposition it is with, or a reader can't tell why it is
 * so far from the plain one: "to get married (with za + someone)". A line
 * with `^` puts it first (`an der Wache vorbeikommen`: "to get past").
 */

/** The lines of a sense, read. */
const read = new Map<string, Taken>();
const takenOf = (text: string): Taken => {
  let taken = read.get(text);
  if (taken === undefined) {
    taken = parseTaken(text) ?? { preposition: text, sure: false };
    read.set(text, taken);
  }
  return taken;
};

/** Most words from the word to the preposition (`wyszła wczoraj za kolegę`). */
const MAX_WORDS = 4;

/** Words the preposition can't belong to the clicked one across: another verb, or "and". */
const ENDS = new Set(["VERB", "AUX", "CCONJ"]);

/**
 * The words after the clicked one, as far as a preposition can be its own.
 * One after an adjective's noun is the noun's (`zły wpływ na dzieci`, "a bad
 * influence on").
 */
const reach = (s: Sentence): ReadonlyArray<number> => {
  const from = s.clicked[0]! + 1;
  const posOf = (i: number) => formRows(s.db, s.tokens[i]!.key)[0]?.pos;
  const isAdjective = posOf(from - 1) === "ADJ";
  const words: Array<number> = [];
  for (let i = from; i < from + MAX_WORDS && i < s.tokens.length; i++) {
    const pos = posOf(i) ?? "X";
    if (s.tokens[i]!.breakBefore || ENDS.has(pos)) break;
    if (isAdjective && pos === "NOUN") break;
    words.push(i);
  }
  return words;
};

/**
 * The preposition that opens the clicked word's clause, in a question or with
 * its noun put first (`Na kogo liczysz?`, `Na gitarze gra Tom`). It is not
 * the word's where another verb than "to be" stands
 * between, unless the word is an
 * infinitive, which has one (`Na kogo jesteś zły?`, `Do kogo chcesz
 * napisać?`).
 */
const opening = (s: Sentence): number | undefined => {
  const at = s.clicked[0]!;
  const rowsOf = (i: number) => formRows(s.db, s.tokens[i]!.key);
  const isA = (i: number, ...some: ReadonlyArray<string>) =>
    some.includes(rowsOf(i)[0]?.pos ?? "X");
  let start = at;
  while (
    start > 0 &&
    !s.tokens[start]!.breakBefore &&
    !isA(start - 1, "CCONJ", "SCONJ")
  ) {
    start--;
  }
  if (at - start < 2 || at - start > MAX_WORDS + 1) return undefined;
  // An adjective only after "to be", not with its noun (`z tego wzgórza jest
  // dobry widok`).
  if (
    isA(at, "ADJ") &&
    ((s.tokens[at + 1] !== undefined && isA(at + 1, "NOUN")) ||
      !s.tokens.slice(start, at).some((_, i) => isA(start + i, "AUX")))
  ) {
    return undefined;
  }
  const mayHaveVerb =
    lookupKey(rowsOf(at)[0]?.lemma ?? "") === s.tokens[at]!.key;
  for (let i = start + 1; i < at; i++) {
    if (!mayHaveVerb && isA(i, "VERB")) return undefined;
  }
  return start;
};

/**
 * The words before the clicked one, nearest first, where a verb ends its
 * clause with its own words before it (`context.verbBracket`): German `du
 * kannst mit mir rechnen`, `dass es daraus besteht`.
 */
const before = (s: Sentence): ReadonlyArray<number> => {
  if (!s.language.context.verbBracket) return [];
  const at = s.clicked[0]!;
  const posOf = (i: number) => formRows(s.db, s.tokens[i]!.key)[0]?.pos ?? "X";
  const next = s.tokens[at + 1];
  if (
    next !== undefined &&
    !next.breakBefore &&
    !ENDS.has(posOf(at + 1)) &&
    !s.language.context.clauseConjunctions.includes(next.key)
  ) {
    return [];
  }
  const words: Array<number> = [];
  for (let i = at - 1; i >= 0 && words.length < MAX_WORDS; i--) {
    if (s.tokens[i + 1]!.breakBefore || ENDS.has(posOf(i))) break;
    words.push(i);
  }
  return words;
};

/** Whether the preposition at `i` is of a construction without the clicked word (`wyjść za godzinę`: `za + time`). */
const isOfAnother = (s: Sentence, i: number): boolean =>
  constructionAround({ ...s, word: s.tokens[i]!.key, clicked: [i] })?.has(
    s.clicked[0]!,
  ) === false;

/** A reflexive verb without its particle in the clause (`wziąć się` "to come from", in `wziął łyk z puszki`). */
const lacksParticle = (s: Sentence, { lemma }: LookupEntry): boolean => {
  const { clause } = s.tokens[s.clicked[0]!]!;
  return s.language.context.reflexiveParticles.some(
    (particle) =>
      lemma.endsWith(` ${particle}`) &&
      !s.tokens.some(
        (token) => token.clause === clause && token.key === lookupKey(particle),
      ),
  );
};

/** The note's words in the languages glosses are written in; one without them gets no note. */
const NOTE: Readonly<
  Record<
    string,
    {
      readonly with: string;
      readonly someone: string;
      readonly something: string;
    }
  >
> = { en: { with: "with", someone: "someone", something: "something" } };

/**
 * `sense` with a note of the preposition `line` found, unless Wiktionary's own
 * names it (`[with o (+ accusative) ‘what’]`). Where the line names the noun
 * after it, the note says whether that is someone or something: `wpadł na
 * kolegę` is "to run into (with na + someone)", `wpadł na pomysł` "to hit upon
 * (with na + something)".
 */
const withNote = (
  sense: LookupSense,
  preposition: string,
  line: Taken | undefined,
  target: string,
): LookupSense => {
  const last = sense.glosses.at(-1)!;
  const words = NOTE[target];
  const named = [
    ...sense.glosses.join(" ").matchAll(/\[with ([^\]]*)\]/g),
  ].some(([, note]) => note!.split(/[^\p{L}\p{M}]+/u).includes(preposition));
  if (words === undefined || named) return sense;
  const object = line?.object;
  const noun =
    object === undefined || object.not
      ? ""
      : ` + ${object.someone ? words.someone : words.something}`;
  return {
    ...sense,
    glosses: [
      ...sense.glosses.slice(0, -1),
      `${last} (${words.with} ${preposition}${noun})`,
    ],
  };
};

export const sensesByPreposition = (
  s: Sentence,
  result: LookupResult,
): LookupResult => {
  if (s.clicked.length !== 1) return result;
  const sensesOf = (entry: LookupEntry) =>
    lacksParticle(s, entry) ? [] : entry.senses;
  const taken = [
    ...new Set(
      result.entries.flatMap((entry) => sensesOf(entry).flatMap(takenBy)),
    ),
  ].map(takenOf);
  if (taken.length === 0) return result;
  const { formGrammar } = s.language;
  const numbers = new Set(Object.values(formGrammar?.numbers ?? {}));
  /**
   * How well the word at `i` and its noun are `one`: 2 when it names that
   * noun, 1 when it doesn't name any, 0 when they aren't.
   */
  const fits = (one: Taken, i: number): 0 | 1 | 2 => {
    if (s.tokens[i]!.key !== lookupKey(one.preposition)) return 0;
    if (formGrammar === undefined) return one.object === undefined ? 1 : 0;
    if (one.case === undefined && one.object === undefined) return 1;
    const cases = takes(s.db, numbers, s.tokens, i);
    const noun = nounAfter(s.db, s.language, numbers, s.tokens, i, cases);
    if (one.case !== undefined && noun?.cases.has(one.case) !== true) return 0;
    // A man's accusative is spelled as the genitive (`za brata`), which the
    // preposition rarely takes: it leaves no doubt.
    const others = [...cases].filter(
      (kase) => kase !== one.case && kase !== formGrammar.cases.genitive,
    );
    if (one.sure && others.some((kase) => noun?.cases.has(kase))) return 0;
    if (one.object === undefined) return 1;
    const { not, someone, lemmas } = one.object;
    const at = noun?.at ?? i + 1;
    if (s.tokens[at] === undefined) return not ? 1 : 0;
    const { key } = s.tokens[at];
    const isNamed =
      lemmas.has(key) ||
      formRows(s.db, key).some((row) => lemmas.has(row.lemma)) ||
      (someone && isSomeone(s.db, numbers, key, one.case));
    return not ? (isNamed ? 0 : 1) : isNamed ? 2 : 0;
  };
  const best = (all: Iterable<Taken>, i: number): number =>
    Math.max(0, ...[...all].map((one) => fits(one, i)));
  // The nearest of them decides (`zwrócił się do nas o pomoc`).
  const first = opening(s);
  const found = [
    ...reach(s),
    ...before(s),
    ...(first === undefined ? [] : [first]),
  ].find((i) => best(taken, i) > 0 && !isOfAnother(s, i));
  if (found === undefined) return result;
  const ordered = (entry: LookupEntry): LookupEntry => {
    if (lacksParticle(s, entry)) return entry;
    // One that names the noun before one that takes any (`zrywać z kimś`,
    // "break up with", `zrywać z nałogiem`, "quit").
    const scores = entry.senses.map((sense) =>
      best(takenBy(sense).map(takenOf), found),
    );
    const most = Math.max(0, ...scores);
    if (most === 0) return entry;
    const at = scores.indexOf(most);
    const line = takenBy(entry.senses[at]!)
      .map(takenOf)
      .find((one) => fits(one, found) === most);
    // The importer's note says it already (`import.prepositionNotes`).
    const sense =
      s.language.import.prepositionNotes !== undefined
        ? entry.senses[at]!
        : withNote(
            entry.senses[at]!,
            s.tokens[found]!.key,
            line,
            s.language.target,
          );
    const others = entry.senses.filter((_, i) => i !== at);
    return sameEntry(entry, {
      ...entry,
      senses:
        at === 0 || line?.first
          ? [sense, ...others]
          : [others[0]!, sense, ...others.slice(1)],
    });
  };
  return { ...result, entries: result.entries.map(ordered) };
};
