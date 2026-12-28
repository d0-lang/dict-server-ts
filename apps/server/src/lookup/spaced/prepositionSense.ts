import { lookupKey } from "@dict/core/lookupKey";
import { parseTaken, type Taken } from "@dict/core/takes";
import { formRows } from "../common/forms.ts";
import {
  type LookupEntry,
  type LookupResult,
  type LookupSense,
  sameEntry,
  takenBy,
} from "../common/entries.ts";
import { contextRules } from "./contextRules.ts";
import { constructionAround } from "./patterns.ts";
import { nounAfter, takes } from "./prepositionCase.ts";
import {
  infinitiveAfter,
  objectsAfter,
  plainPos,
  prepositionOf,
} from "./prepositionObject.ts";
import { elidedHost } from "./phrases/matcher.ts";
import { keysOf, type Sentence, type Word } from "./sentence.ts";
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
 * influence on"), where the word is an adjective here (not `he cambiado el
 * coche por`). A preposition can be a noun first (`a`, the letter).
 */
const reach = (word: Word, isAdjective: boolean): ReadonlyArray<Word> => {
  const ends = (one: Word) =>
    ENDS.has(one.firstPos ?? "X") ||
    (isAdjective && one.firstPos === "NOUN" && !one.canBe("ADP"));
  const words: Array<Word> = [];
  let one = word.after;
  while (one !== undefined && words.length < MAX_WORDS && !ends(one)) {
    words.push(one);
    one = one.after;
  }
  return words;
};

/** Most words from a preposition to its noun of time (`в это самое время`). */
const MAX_TO_TIME = 3;

/**
 * A noun of time stands after the preposition (`context.timeNouns`). What
 * stands between may be a noun first (`в настоящее время`: "the present").
 */
const saysWhen = (s: Sentence, preposition: Word): boolean => {
  const timeNouns = keysOf(s.language.context.timeNouns);
  if (timeNouns.size === 0) return false;
  let one = preposition.after;
  for (let n = 0; one !== undefined && n < MAX_TO_TIME; one = one.after, n++) {
    if (one.rows.some(({ lemma }) => timeNouns.has(lookupKey(lemma)))) {
      return true;
    }
    if (!one.canBe("ADJ", "DET", "NUM")) return false;
  }
  return false;
};

/**
 * The preposition that opens the clicked word's clause, in a question or with
 * its noun put first (`Na kogo liczysz?`, `Na gitarze gra Tom`). It is not
 * the word's where another verb than "to be" stands between, unless the word
 * is an infinitive, which has one (`Na kogo jesteś zły?`, `Do kogo chcesz
 * napisać?`), nor with a noun of time (`context.timeNouns`: `в это время`).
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
  // Else what opens it is seldom the verb's own (`A Tom se le olvidó`, `Por
  // eso se quedó`, `Des activistes tentent de …`): of about 60 on Tatoeba, 4 were.
  if (objectByPlace(s) && !word.inQuestion) return undefined;
  if (saysWhen(s, first)) return undefined;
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

/**
 * The language tells a verb's object by its place, not by a case (French,
 * Spanish, Italian): it stands right after the verb, and a preposition after
 * it is mostly its own (`dar un paseo con`, not `dar con` "to find").
 */
const objectByPlace = ({ language }: Sentence): boolean =>
  language.formGrammar?.pos.length === 0 && !language.context.verbBracket;

/**
 * Whether the verb's object stands between the clicked word and the
 * preposition after it: a noun, or a pronoun that isn't joined to the verb
 * (`so nulla di lui`, not `sers-toi de`). Before an infinitive a pronoun is
 * mostly the subject (`trate usted de descansar`, `si misero tutti a ridere`).
 */
const afterObject = (
  s: Sentence,
  { index }: Word,
  beforeInfinitive: boolean,
): boolean =>
  s.words.slice(s.clicked[0]! + 1, index).some((word) => {
    const pos = plainPos(s, word);
    return (
      pos === "NOUN" ||
      (pos === "PRON" && !beforeInfinitive && !word.joinedBefore)
    );
  });

/** Most words of a set phrase around a preposition (`de vez en cuando`). */
const MAX_PHRASE = 4;

/** What a set phrase a preposition opens is, not an article or a conjunction (`de la`, `de que`). */
const OPENED: ReadonlySet<string> = new Set(["ADV", "ADJ", "INTJ"]);

/**
 * Whether the word belongs to a noun after it, so that it and the preposition
 * are no phrase: `trata de una mujer` (`de una` "in one go"), `dispose de deux
 * heures` (`de deux` "secondly").
 */
const opensNoun = (s: Sentence, word: Word): boolean => {
  const pos = plainPos(s, word);
  const next = word.after && plainPos(s, word.after);
  if (pos === "DET" || pos === "NUM") {
    return next === "NOUN" || next === "ADJ" || next === "DET";
  }
  return pos === "ADV" && next === "NOUN";
};

/**
 * Whether the preposition is in a set phrase without the clicked word: `por
 * favor`, `después de`. Only where the object is told by its place: with
 * cases, phrases go with their verb too (Polish `mówić po angielsku`).
 */
const isInPhrase = (s: Sentence, { index, key }: Word): boolean => {
  const clicked = s.clicked[0]!;
  // One written as a single word (`d'abord`, `d'habitude`).
  if (elidedHost(s.language.elision, key) !== undefined) {
    const own = formRows(s.db, key)[0];
    if (own !== undefined && OPENED.has(own.pos)) return true;
  }
  for (let from = Math.max(index - MAX_PHRASE + 2, 0); from <= index; from++) {
    const last = Math.min(from + MAX_PHRASE, s.words.length) - 1;
    for (let to = Math.max(from + 1, index); to <= last; to++) {
      const words = s.words.slice(from, to + 1);
      // Nor one across a comma, nor one of the clicked word's own.
      if (words.slice(1).some(({ opensClause }) => opensClause)) break;
      if (from <= clicked && clicked <= to) continue;
      const rows = formRows(s.db, words.map(({ key }) => key).join(" "));
      if (
        rows.some(({ pos }) => from < index || OPENED.has(pos)) &&
        !(from === index && opensNoun(s, words.at(-1)!))
      ) {
        return true;
      }
    }
  }
  return false;
};

/** Whether the preposition is of a construction without the clicked word (`wyjść za godzinę`: `za + time`). */
const isOfAnother = (s: Sentence, { key, index }: Word): boolean =>
  constructionAround({ ...s, word: key, clicked: [index] })?.has(
    s.clicked[0]!,
  ) === false;

/** The words of the clicked one's clause that no "and" stands before or after. */
const partAround = (word: Word): ReadonlyArray<Word> => {
  const part = [word];
  const joins = ({ firstPos }: Word) => firstPos === "CCONJ";
  for (let one = word.before; one && !joins(one); one = one.before) {
    part.push(one);
  }
  for (let one = word.after; one && !joins(one); one = one.after) {
    part.push(one);
  }
  return part;
};

/**
 * A reflexive verb without its particle in the clause (`wziąć się` "to come
 * from", in `wziął łyk z puszki`), or without a pronoun, also one written
 * onto another word (`se passer` in `elle passe trop de temps`, not in `je
 * m'en passe`, nor in `il me montre et il passe`; `acostarse` in `acostarme`).
 */
const lacksParticle = (s: Sentence, { lemma, pos }: LookupEntry): boolean => {
  const word = s.words[s.clicked[0]!]!;
  const { isReflexiveLemma, reflexivePronouns } = contextRules(s.language);
  if (pos === "VERB" && reflexivePronouns.size > 0 && isReflexiveLemma(lemma)) {
    const suffix = s.language.import.reflexive === "suffix";
    return !partAround(word).some(({ key, index }) =>
      [...reflexivePronouns].some(
        (pronoun) =>
          key === pronoun ||
          (pronoun.endsWith("'") && key.startsWith(pronoun)) ||
          (suffix && index === s.clicked[0] && key.endsWith(pronoun)),
      ),
    );
  }
  return s.language.context.reflexiveParticles.some(
    (particle) =>
      lemma.endsWith(` ${particle}`) &&
      !word.clause.some(({ key }) => key === lookupKey(particle)),
  );
};

/** What a line's preposition stands with, as its note says it. */
type Named = "someone" | "something" | "verb";

/**
 * How well a line's preposition and what follows it are in the sentence: 2
 * when that is what the line names, 1 when it names none, 0 when they aren't.
 */
type Fit = {
  readonly score: 0 | 1 | 2;
  /** Of what the line names, what stands there; a pronoun (`eso`, `mí`) says enough itself. */
  readonly named?: Named | undefined;
};
const NO_FIT: Fit = { score: 0 };
const PLAIN_FIT: Fit = { score: 1 };

/** The note's words in the languages glosses are written in; one without them gets no note. */
const NOTE: Readonly<
  Record<
    string,
    {
      readonly [word in Named | "with"]: string;
    }
  >
> = {
  en: {
    with: "with",
    someone: "someone",
    something: "something",
    verb: "verb",
  },
};

/** Wiktionary's own notes of a preposition: `[with o (+ accusative) ‘what’]`, `(+ sur)`, `(from: від + genitive)`. */
const NOTES = [/\[with ([^\]]*)\]/g, /\((?:with |[^():]*: |\s*\+ )([^()]*)/g];

/**
 * `sense` with a note of the preposition found, unless Wiktionary's own
 * names it (`[with o (+ accusative) ‘what’]`). Where the line names the noun
 * after it, the note says whether that is someone or something: `wpadł na
 * kolegę` is "to run into (with na + someone)", `wpadł na pomysł` "to hit upon
 * (with na + something)".
 */
const withNote = (
  sense: LookupSense,
  preposition: string,
  object: Named | undefined,
  target: string,
): LookupSense => {
  const last = sense.glosses.at(-1)!;
  const words = NOTE[target];
  const named = NOTES.some((note) =>
    [...sense.glosses.join(" ").matchAll(note)].some(([, inside]) =>
      inside!.split(/[^\p{L}\p{M}]+/u).includes(preposition),
    ),
  );
  if (words === undefined || named) return sense;
  const noun = object === undefined ? "" : ` + ${words[object]}`;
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
  const fits = (one: Taken, word: Word): Fit => {
    if (prepositionOf(s, word) !== lookupKey(one.preposition)) return NO_FIT;
    // The noun a line names is the preposition's; an infinitive may be of
    // another (`vuelvo a casa a comer` is not "to do again").
    const names =
      one.object !== undefined && !one.object.not && !one.object.verb;
    if (
      !names &&
      !one.past &&
      objectByPlace(s) &&
      afterObject(s, word, one.object?.verb === true && !one.object.not)
    )
      return NO_FIT;
    if (formGrammar === undefined) {
      return one.object === undefined ? PLAIN_FIT : NO_FIT;
    }
    if (one.case === undefined && one.object === undefined) return PLAIN_FIT;
    const cases = takes(word, numbers);
    const noun = nounAfter(s, word, numbers, cases);
    if (one.case !== undefined && noun?.cases.has(one.case) !== true) {
      return NO_FIT;
    }
    // A man's accusative is spelled as the genitive (`za brata`), which the
    // preposition rarely takes: it leaves no doubt.
    const others = [...cases].filter(
      (kase) => kase !== one.case && kase !== formGrammar.cases.genitive,
    );
    if (one.sure && others.some((kase) => noun?.cases.has(kase))) {
      return NO_FIT;
    }
    if (one.object === undefined) return PLAIN_FIT;
    const { not, someone, verb, lemmas } = one.object;
    const object = noun?.word ?? word.next;
    // Without cases, any word up to the noun (`à la porte`).
    const objects =
      formGrammar.pos.length === 0
        ? objectsAfter(s, word)
        : object === undefined
          ? []
          : [object];
    const byName = objects.find(
      ({ key, rows }) =>
        lemmas.has(key) ||
        rows.some((row) => lemmas.has(lookupKey(row.lemma))) ||
        (someone && isSomeone(s.db, numbers, key, one.case)),
    );
    if (byName === undefined && !(verb && infinitiveAfter(s, word))) {
      return not ? PLAIN_FIT : NO_FIT;
    }
    if (not) return NO_FIT;
    if (byName === undefined) return { score: 2, named: "verb" };
    if (someone) return { score: 2, named: "someone" };
    const pos = byName.rows[0]?.pos;
    if (pos === "PRON") return { score: 2 };
    return {
      score: 2,
      named: pos === "VERB" || pos === "AUX" ? "verb" : "something",
    };
  };
  const best = (all: ReadonlyArray<Taken>, word: Word): number =>
    Math.max(0, ...all.map((one) => fits(one, word).score));
  // The nearest of them decides (`zwrócił się do nas o pomoc`).
  const word = s.words[s.clicked[0]!]!;
  const first = opening(s, word);
  const found = [
    ...reach(word, result.entries[0]?.pos === "ADJ"),
    ...before(s, word),
    ...(first === undefined ? [] : [first]),
  ].find((one) => {
    const most = best(taken, one);
    // One that names the noun is surely meant.
    return (
      most > 0 &&
      (objectByPlace(s)
        ? most === 2 || (!isOfAnother(s, one) && !isInPhrase(s, one))
        : !isOfAnother(s, one))
    );
  });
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
      .find((one) => fits(one, found).score === most);
    // The importer's note says it already (`import.prepositionNotes`).
    const sense =
      s.language.import.prepositionNotes !== undefined
        ? entry.senses[at]!
        : withNote(
            entry.senses[at]!,
            prepositionOf(s, found),
            line && fits(line, found).named,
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
