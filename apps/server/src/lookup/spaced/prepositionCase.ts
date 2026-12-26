import type { DictionaryDb } from "@dict/core/DictionaryDb";
import {
  formatReadings,
  narrowReadings,
  parseReadings,
} from "@dict/core/formGrammar";
import type { Language } from "@dict/core/language";
import { lookupKey } from "@dict/core/lookupKey";
import { CaseClass, type UdPos } from "@dict/core/schema";
import type { LookupEntry, LookupResult } from "../common/entries.ts";
import { formRows } from "../common/forms.ts";
import type { Token } from "../common/tokenize.ts";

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
const BETWEEN: ReadonlySet<UdPos> = new Set(["ADJ", "DET", "NUM"]);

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
 * Where a preposition (`isPreposition`) stands before word `at`: right
 * before it, or with `past`, before at most `MAX_BETWEEN` words that can be
 * adjectives, determiners or numbers (`у моего брата`, `у его брата`: `его`
 * is a pronoun first; `в 1990 году`); undefined when none does. A word that is a noun first
 * isn't one of them, though it can be an adjective too.
 */
export const prepositionBefore = (
  db: DictionaryDb,
  tokens: ReadonlyArray<Token>,
  at: number,
  isPreposition: (i: number) => boolean,
  past: boolean,
): number | undefined => {
  for (let i = at - 1; i >= Math.max(0, at - 1 - MAX_BETWEEN); i--) {
    if (tokens[i + 1]!.breakBefore) return undefined;
    if (isPreposition(i)) return i;
    if (past && DIGITS.test(tokens[i]!.key)) continue;
    const rows = formRows(db, tokens[i]!.key);
    if (
      !past ||
      rows[0] === undefined ||
      rows[0].pos === "NOUN" ||
      rows[0].pos === "PROPN" ||
      !rows.some((row) => BETWEEN.has(row.pos))
    ) {
      return undefined;
    }
  }
  return undefined;
};

/** The cases the word at `i` takes as a preposition (`у`: `gen`). */
export const takes = (
  db: DictionaryDb,
  numbers: ReadonlySet<string>,
  tokens: ReadonlyArray<Token>,
  i: number,
): ReadonlySet<string> =>
  new Set(
    formRows(db, tokens[i]!.key).flatMap((row) =>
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
  db: DictionaryDb,
  language: Language,
  tokens: ReadonlyArray<Token>,
  clicked: ReadonlyArray<number>,
  result: LookupResult,
): LookupResult => {
  if (language.formGrammar === undefined || clicked.length !== 1) {
    return result;
  }
  const numbers = new Set(Object.values(language.formGrammar.numbers));
  const at = prepositionBefore(
    db,
    tokens,
    clicked[0]!,
    (i) => takes(db, numbers, tokens, i).size > 0,
    true,
  );
  if (at === undefined) return result;
  const taken = new Set(takes(db, numbers, tokens, at));
  // After such a number, the noun may be in the genitive too: the accusative
  // and the genitive cover what each language puts it in.
  const { genitive, accusative } = language.formGrammar.cases;
  if (
    accusative !== undefined &&
    genitive !== undefined &&
    taken.has(accusative) &&
    tokens
      .slice(at + 1, clicked[0])
      .some((token) => DIGITS.test(token.key) && decidesCase(token.key))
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
      result.segments === undefined && governs(db, tokens, at, clicked[0]!)
        ? nounsThatFitFirst(
            entries,
            numbers,
            taken,
            tokens[clicked[0]!]!.caseClass === CaseClass.Capitalised,
          )
        : entries,
  };
};

/**
 * Whether the preposition at `at` is sure to be the noun's, enough to choose
 * the noun by: not with an adverb made of it between them (Polish `po prostu
 * tata`, "simply dad"), nor a year, which needs no noun (`w 2006 Amerykanie
 * …`).
 */
const governs = (
  db: DictionaryDb,
  tokens: ReadonlyArray<Token>,
  at: number,
  noun: number,
): boolean => {
  const keys = tokens.slice(at, noun).map((token) => token.key);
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

/** The noun after a preposition: which word, and the cases it can be in. */
export type NounAfter = {
  readonly at: number;
  readonly cases: ReadonlySet<string>;
};

/** The cases of `nounAfter`. */
export const casesAfter = (
  ...of: Parameters<typeof nounAfter>
): ReadonlySet<string> | undefined => nounAfter(...of)?.cases;

/**
 * The noun after the preposition at `at`, with the cases it can be in: the first word
 * after it that has a case, past adjectives, determiners and numbers (`в
 * большом старом доме`: prepositional). After a number that decides the
 * noun's case (`в 5 часов`, `за несколько часов`), the preposition takes the accusative. Undefined
 * where the words say none (`в Бостоне`, a name the dictionary lacks).
 * `wanted` are the cases the preposition takes.
 */
export const nounAfter = (
  db: DictionaryDb,
  language: Language,
  numbers: ReadonlySet<string>,
  tokens: ReadonlyArray<Token>,
  at: number,
  wanted: ReadonlySet<string>,
): NounAfter | undefined => {
  const { cases: names, quantifiers } = language.formGrammar!;
  const { genitive, accusative } = names;
  let counted = false;
  /** Those of a determiner or an adjective no noun follows (`za to, że`). */
  let alone: NounAfter | undefined;
  for (let i = at + 1; i <= at + MAX_AFTER && i < tokens.length; i++) {
    if (tokens[i]!.breakBefore) return alone;
    const { key } = tokens[i]!;
    if (DIGITS.test(key)) {
      counted ||= decidesCase(key);
      continue;
    }
    if (quantifiers.some((word) => lookupKey(word) === key)) {
      counted = true;
      continue;
    }
    const rows = formRows(db, key);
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
    const isName = tokens[i]!.caseClass !== CaseClass.Lower;
    const cases =
      ofFirst.size > 0 && (isName || !ofFirst.isDisjointFrom(wanted))
        ? ofFirst
        : casesOf(rows);
    // `её` is a pronoun first, but after a preposition a determiner (`о её
    // работе`): the pronoun is `неё` there.
    const between =
      rows[0] !== undefined &&
      (BETWEEN.has(rows[0].pos) ||
        (rows[0].pos === "PRON" && rows.some((row) => row.pos === "DET")));
    // A verb first is no noun, whatever rare one it is spelled as (`об этом
    // жалею`).
    if (cases.size > 0 && !between && rows[0]!.pos !== "VERB") {
      return counted && accusative !== undefined && cases.has(genitive ?? "")
        ? { at: i, cases: new Set([accusative]) }
        : { at: i, cases };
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
          ? { at: i, cases: new Set([accusative]) }
          : { at: i, cases: own };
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
  db: DictionaryDb,
  language: Language,
  tokens: ReadonlyArray<Token>,
  clicked: ReadonlyArray<number>,
  result: LookupResult,
): LookupResult => {
  if (language.formGrammar === undefined || clicked.length !== 1) {
    return result;
  }
  const numbers = new Set(Object.values(language.formGrammar.numbers));
  const taken = result.entries.map((entry) =>
    entry.pos === "ADP"
      ? parseReadings(entry.formGrammar, numbers).flatMap((r) =>
          r.takes === undefined ? [] : [r.takes],
        )
      : [],
  );
  const lines = taken.flatMap((cases, i) => (cases.length > 0 ? [i] : []));
  if (lines.length < 2 || result.segments !== undefined) return result;
  const cases = casesAfter(
    db,
    language,
    numbers,
    tokens,
    clicked[0]!,
    new Set(taken.flat()),
  );
  if (cases === undefined) return result;
  const fits = (i: number) => taken[i]!.some((kase) => cases.has(kase));
  const order = [...lines.filter(fits), ...lines.filter((i) => !fits(i))];
  const entries = [...result.entries];
  lines.forEach((position, k) => {
    entries[position] = result.entries[order[k]!]!;
  });
  return { ...result, entries };
};
