import { lookupKey } from "@dict/core/lookupKey";
import { parseTaken, type Taken } from "@dict/core/takes";
import {
  type LookupEntry,
  type LookupResult,
  type LookupSense,
  sameEntry,
  takenBy,
} from "../common/entries.ts";
import { constructionAround } from "./patterns.ts";
import { nounAfter, takes } from "./prepositionCase.ts";
import type { Sentence, Word } from "./sentence.ts";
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
const reach = (word: Word): ReadonlyArray<Word> => {
  const ends = ({ firstPos = "X" }: Word) =>
    ENDS.has(firstPos) || (word.firstPos === "ADJ" && firstPos === "NOUN");
  const words: Array<Word> = [];
  let one = word.after;
  while (one !== undefined && words.length < MAX_WORDS && !ends(one)) {
    words.push(one);
    one = one.after;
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
const opening = (s: Sentence, word: Word): Word | undefined => {
  let first = word;
  while (
    first.before !== undefined &&
    !["CCONJ", "SCONJ"].includes(first.before.firstPos ?? "X")
  ) {
    first = first.before;
  }
  const before = s.words.slice(first.index, word.index);
  if (before.length < 2 || before.length > MAX_WORDS + 1) return undefined;
  // An adjective only after "to be", not with its noun (`z tego wzgórza jest
  // dobry widok`).
  if (
    word.firstPos === "ADJ" &&
    (word.next?.firstPos === "NOUN" ||
      !before.some(({ firstPos }) => firstPos === "AUX"))
  ) {
    return undefined;
  }
  const mayHaveVerb = lookupKey(word.rows[0]?.lemma ?? "") === word.key;
  return mayHaveVerb ||
    !before.slice(1).some(({ firstPos }) => firstPos === "VERB")
    ? first
    : undefined;
};

/**
 * The words before the clicked one, nearest first, where a verb ends its
 * clause with its own words before it (`context.verbBracket`): German `du
 * kannst mit mir rechnen`, `dass es daraus besteht`.
 */
const before = (s: Sentence, word: Word): ReadonlyArray<Word> => {
  const { verbBracket, clauseConjunctions } = s.language.context;
  if (!verbBracket) return [];
  const isEnd = ({ firstPos = "X" }: Word) => ENDS.has(firstPos);
  const { after, wordsBefore } = word;
  if (
    after !== undefined &&
    !isEnd(after) &&
    !after.isOneOf(clauseConjunctions)
  ) {
    return [];
  }
  const near = wordsBefore.slice(0, MAX_WORDS);
  const end = near.findIndex(isEnd);
  return end < 0 ? near : near.slice(0, end);
};

/** Whether the preposition is of a construction without the clicked word (`wyjść za godzinę`: `za + time`). */
const isOfAnother = (s: Sentence, { key, index }: Word): boolean =>
  constructionAround({ ...s, word: key, clicked: [index] })?.has(
    s.clicked[0]!,
  ) === false;

/** A reflexive verb without its particle in the clause (`wziąć się` "to come from", in `wziął łyk z puszki`). */
const lacksParticle = (s: Sentence, { lemma }: LookupEntry): boolean =>
  s.language.context.reflexiveParticles.some(
    (particle) =>
      lemma.endsWith(` ${particle}`) &&
      !s.words[s.clicked[0]!]!.clause.some(
        ({ key }) => key === lookupKey(particle),
      ),
  );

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
   * How well a word and its noun are `one`: 2 when it names that
   * noun, 1 when it doesn't name any, 0 when they aren't.
   */
  const fits = (one: Taken, word: Word): 0 | 1 | 2 => {
    if (word.key !== lookupKey(one.preposition)) return 0;
    if (formGrammar === undefined) return one.object === undefined ? 1 : 0;
    if (one.case === undefined && one.object === undefined) return 1;
    const cases = takes(word, numbers);
    const noun = nounAfter(s, word, numbers, cases);
    if (one.case !== undefined && noun?.cases.has(one.case) !== true) return 0;
    // A man's accusative is spelled as the genitive (`za brata`), which the
    // preposition rarely takes: it leaves no doubt.
    const others = [...cases].filter(
      (kase) => kase !== one.case && kase !== formGrammar.cases.genitive,
    );
    if (one.sure && others.some((kase) => noun?.cases.has(kase))) return 0;
    if (one.object === undefined) return 1;
    const { not, someone, lemmas } = one.object;
    const object = noun?.word ?? word.next;
    if (object === undefined) return not ? 1 : 0;
    const { key, rows } = object;
    const isNamed =
      lemmas.has(key) ||
      rows.some((row) => lemmas.has(row.lemma)) ||
      (someone && isSomeone(s.db, numbers, key, one.case));
    return not ? (isNamed ? 0 : 1) : isNamed ? 2 : 0;
  };
  const best = (all: ReadonlyArray<Taken>, word: Word): number =>
    Math.max(0, ...all.map((one) => fits(one, word)));
  // The nearest of them decides (`zwrócił się do nas o pomoc`).
  const word = s.words[s.clicked[0]!]!;
  const first = opening(s, word);
  const found = [
    ...reach(word),
    ...before(s, word),
    ...(first === undefined ? [] : [first]),
  ].find((one) => best(taken, one) > 0 && !isOfAnother(s, one));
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
        : withNote(entry.senses[at]!, found.key, line, s.language.target);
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
