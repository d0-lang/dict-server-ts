import {
  formatReadings,
  narrowReadings,
  parseReadings,
} from "@dict/core/formGrammar";
import { CaseClass, type UdPos } from "@dict/core/schema";
import type { LookupEntry, LookupResult } from "../common/entries.ts";
import { formRows } from "../common/forms.ts";
import { putFirst } from "../common/putFirst.ts";
import { isSmallNumber } from "./agreement.ts";
import type { Sentence, Word } from "./sentence.ts";

/**
 * The case a preposition before the clicked word puts it in (`у брата`:
 * `бра́та` is genitive or accusative, `у` takes the genitive, so the label
 * says `gen sg`). The preposition's line in the grammar file says what it
 * takes (`у`: `+gen`). Adjectives, determiners and numbers, in words or
 * digits, may stand between (`у моего брата`, `w 1581 roku`); a form none of whose readings the preposition takes
 * keeps them all (`по колено`), and so does a word with no preposition before
 * it, whose case the sentence alone can't tell.
 */

/** Words that may stand between a preposition and its noun. */
const BETWEEN: ReadonlyArray<UdPos> = ["ADJ", "DET", "NUM"];

/** Most of them. */
const MAX_BETWEEN = 2;

/** A number in digits, which no dictionary has (`1581`). */
const DIGITS = /^\p{Nd}+$/u;

/**
 * A number in digits that can decide the case of the noun after it, where
 * the preposition takes the accusative, each language by its own rules:
 * Russian `за 2 недели` (gen sg), Polish `na 5 ludzi` (gen pl), `na 2 osoby`
 * (acc pl). Not `1`, which agrees in all of them (`w 1 domu`), nor a year,
 * an ordinal, which agrees too (`w 1581 roku`, `на 2017 рік`).
 */
const decidesCase = (digits: string): boolean =>
  digits.length !== 4 && digits !== "1";

/**
 * The preposition (`isPreposition`) that stands before `word`: right before it, or with `past`, before at most `MAX_BETWEEN` words that can be
 * adjectives, determiners or numbers (`у моего брата`, `у его брата`: `его`
 * is a pronoun first; `в 1990 году`); undefined when none does. A word that is a noun first
 * isn't one of them, though it can be an adjective too.
 */
export const prepositionBefore = (
  word: Word,
  isPreposition: (word: Word) => boolean,
  past: boolean,
): Word | undefined => {
  let one = word.before;
  for (let n = 0; one !== undefined && n <= MAX_BETWEEN; n++) {
    if (isPreposition(one)) return one;
    if (!past) return undefined;
    const { key, firstPos } = one;
    if (
      !DIGITS.test(key) &&
      (firstPos === "NOUN" || firstPos === "PROPN" || !one.canBe(...BETWEEN))
    ) {
      return undefined;
    }
    one = one.before;
  }
  return undefined;
};

/** The cases a word takes as a preposition (`у`: `gen`; the `за` of `из-за` too, as the whole does). */
export const takes = (
  { wholeRows }: Word,
  numbers: ReadonlySet<string>,
): ReadonlySet<string> =>
  new Set(
    wholeRows.flatMap((row) =>
      parseReadings(row.grammar, numbers).flatMap((r) =>
        r.takes === undefined ? [] : [r.takes],
      ),
    ),
  );

/**
 * `result` with each entry's form grammar narrowed to the cases the
 * preposition before the clicked word takes, a noun that can be in one of
 * them before one that can't (`nounsThatFitFirst`).
 */
export const narrowedByPreposition = (
  s: Sentence,
  result: LookupResult,
): LookupResult => {
  const { formGrammar } = s.language;
  if (formGrammar === undefined || s.clicked.length !== 1) return result;
  const numbers = new Set(Object.values(formGrammar.numbers));
  const word = s.words[s.clicked[0]!]!;
  const preposition = prepositionBefore(
    word,
    (one) => takes(one, numbers).size > 0,
    true,
  );
  if (preposition === undefined) return result;
  const taken = new Set(takes(preposition, numbers));
  const between = s.words.slice(preposition.index + 1, word.index);
  // After such a number, the noun may be in the genitive too: the accusative
  // and the genitive cover what each language puts it in.
  const { genitive, accusative } = formGrammar.cases;
  if (
    accusative !== undefined &&
    genitive !== undefined &&
    taken.has(accusative) &&
    between.some(
      (one) =>
        (DIGITS.test(one.key) && decidesCase(one.key)) ||
        isSmallNumber(one, formGrammar.smallNumbers),
    )
  ) {
    taken.add(genitive);
  }
  const narrow = (grammar: string): string => {
    const readings = parseReadings(grammar, numbers);
    const kept = narrowReadings(readings, taken);
    return kept === readings ? grammar : formatReadings(kept);
  };
  const entries = result.entries.map((entry) =>
    entry.formGrammar === undefined
      ? entry
      : { ...entry, formGrammar: narrow(entry.formGrammar) },
  );
  return {
    ...result,
    entries:
      result.segments === undefined && governs(s, preposition, between)
        ? nounsThatFitFirst(
            entries,
            numbers,
            taken,
            word.caseClass === CaseClass.Capitalised,
          )
        : entries,
  };
};

/**
 * Whether a preposition is sure to be the noun's, enough to choose
 * the noun by: not with an adverb made of it between them (Polish `po prostu
 * tata`, "simply dad"), nor a year, which needs no noun (`w 2006 Amerykanie
 * …`).
 */
const governs = (
  { db }: Sentence,
  preposition: Word,
  between: ReadonlyArray<Word>,
): boolean => {
  const keys = [preposition, ...between].map(({ key }) => key);
  return (
    !keys.some((key) => DIGITS.test(key) && key.length === 4) &&
    !keys.some(
      (_, i) =>
        i > 0 && formRows(db, keys.slice(0, i + 1).join(" ")).length > 0,
    )
  );
};

/**
 * Of two nouns, the one that can be in a case the preposition takes comes
 * first: `из пластика` is `пластик`, "plastic", not `пластика`, whose
 * nominative it is. Only when the first noun can't, and a name written as one
 * stays it (`w Stanach`, "the States", not "states"), as a word that isn't
 * stays a word.
 */
const nounsThatFitFirst = (
  entries: ReadonlyArray<LookupEntry>,
  numbers: ReadonlySet<string>,
  taken: ReadonlySet<string>,
  capitalised: boolean,
): ReadonlyArray<LookupEntry> => {
  const cases = entries.map((entry) =>
    entry.pos === "NOUN" || entry.pos === "PROPN"
      ? parseReadings(entry.formGrammar, numbers).flatMap((r) =>
          r.case === undefined ? [] : [r.case],
        )
      : [],
  );
  const first = cases.findIndex((some) => some.length > 0);
  const fits = (some: ReadonlyArray<string>) => some.some((c) => taken.has(c));
  if (first < 0 || fits(cases[first]!)) return entries;
  const isName = (i: number) => /^\p{Lu}/u.test(entries[i]!.lemma);
  const better = cases.findIndex(
    (some, i) => fits(some) && (capitalised || !isName(i)),
  );
  if (better < 0) return entries;
  if (capitalised && isName(first) && !isName(better)) return entries;
  return [
    ...entries.slice(0, first),
    entries[better]!,
    ...entries.slice(first, better),
    ...entries.slice(better + 1),
  ];
};

/** Most words looked at for the noun after a preposition. */
const MAX_AFTER = MAX_BETWEEN + 2;

/** The noun after a preposition, and the cases it can be in. */
type NounAfter = {
  readonly word: Word;
  readonly cases: ReadonlySet<string>;
};

/**
 * The noun after `preposition`, with the cases it can be in: the first word
 * after it that has a case, past adjectives, determiners and numbers (`в
 * большом старом доме`: prepositional). After a number that decides the
 * noun's case (`в 5 часов`, `за несколько часов`), the preposition takes the accusative. Undefined
 * where the words say none (`в Бостоне`, a name the dictionary lacks).
 * `wanted` are the cases the preposition takes.
 */
export const nounAfter = (
  s: Sentence,
  preposition: Word,
  numbers: ReadonlySet<string>,
  wanted: ReadonlySet<string>,
): NounAfter | undefined => {
  const { cases: names, quantifiers } = s.language.formGrammar!;
  const { genitive, accusative } = names;
  let counted = false;
  /** Those of a determiner or an adjective no noun follows (`za to, że`). */
  let alone: NounAfter | undefined;
  let word = preposition.after;
  for (let n = 0; word !== undefined && n < MAX_AFTER; word = word.after, n++) {
    const { key, rows } = word;
    if (DIGITS.test(key)) {
      counted ||= decidesCase(key);
      continue;
    }
    if (word.isOneOf(quantifiers)) {
      counted = true;
      continue;
    }
    const casesOf = (some: typeof rows) =>
      new Set(
        some.flatMap((row) =>
          parseReadings(row.grammar, numbers).flatMap((r) =>
            r.case === undefined ? [] : [r.case],
          ),
        ),
      );
    // A noun that comes first is meant, not a rarer one spelled the same
    // (Polish `na stole`, "on the table", not the plural of `stola`), if the
    // preposition can take it there (Russian `с пола`: `пол`, not `пола`).
    // Not where it can be a pronoun too (`о том`: `тот`, not "volume").
    const ofFirst =
      rows[0]?.pos === "NOUN" &&
      !rows.some((row) => row.pos === "DET" || row.pos === "PRON")
        ? casesOf(rows.filter((row) => row.id === rows[0]!.id))
        : new Set<string>();
    // A name keeps the first noun's, which say nothing of it (`z Mary`).
    const cases =
      ofFirst.size > 0 && (!word.lowercase || !ofFirst.isDisjointFrom(wanted))
        ? ofFirst
        : casesOf(rows);
    // `её` is a pronoun first, but after a preposition a determiner (`о её
    // работе`): the pronoun is `неё` there.
    const between =
      rows[0] !== undefined &&
      (BETWEEN.includes(rows[0].pos) ||
        (rows[0].pos === "PRON" && rows.some((row) => row.pos === "DET")));
    // A verb first is no noun, whatever rare one it is spelled as (`об этом
    // жалею`).
    if (cases.size > 0 && !between && rows[0]!.pos !== "VERB") {
      return counted && accusative !== undefined && cases.has(genitive ?? "")
        ? { word, cases: new Set([accusative]) }
        : { word, cases };
    }
    if (!between) return alone;
    // An adjective alone may be a noun (`ze złota`, "of gold"). A possessive
    // has no case of its own, only the pronoun it is too (`с их оружием`).
    const kinds = rows[0]!.pos === "ADJ" ? ["NOUN", "PROPN"] : ["DET"];
    const own = casesOf(rows.filter((row) => kinds.includes(row.pos)));
    if (own.size > 0) {
      // Counted, as a noun below (`za dziesięć złotych`: `złoty`, "golden" first).
      alone ??=
        counted && accusative !== undefined && own.has(genitive ?? "")
          ? { word, cases: new Set([accusative]) }
          : { word, cases: own };
    }
    counted ||= rows[0]!.pos === "NUM";
  }
  return alone;
};

/**
 * A preposition with a line for each case it takes (`в` + prepositional "in",
 * + accusative "to") opens on the one its noun is in: `в школе`, `в школу`.
 * The noun may be in a case of both (`в степь`, spelled as the nominative
 * too): then, and where nothing says the case, the lines keep their order.
 */
export const orderedByCaseAfter = (
  s: Sentence,
  result: LookupResult,
): LookupResult => {
  const { formGrammar } = s.language;
  if (formGrammar === undefined || s.clicked.length !== 1) return result;
  const numbers = new Set(Object.values(formGrammar.numbers));
  const taken = result.entries.map((entry) =>
    entry.pos === "ADP"
      ? parseReadings(entry.formGrammar, numbers).flatMap((r) =>
          r.takes === undefined ? [] : [r.takes],
        )
      : [],
  );
  const lines = taken.flatMap((cases, i) => (cases.length > 0 ? [i] : []));
  if (lines.length < 2 || result.segments !== undefined) return result;
  const preposition = s.words[s.clicked[0]!]!;
  const noun = nounAfter(s, preposition, numbers, new Set(taken.flat()));
  if (noun === undefined) return result;
  const fits = (i: number) => taken[i]!.some((kase) => noun.cases.has(kase));
  return putFirst(result, lines.filter(fits), lines);
};
