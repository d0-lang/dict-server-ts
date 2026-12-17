import type { DictionaryDb } from "@dict/core/DictionaryDb";
import {
  formatReadings,
  parseReadings,
  type Reading,
} from "@dict/core/formGrammar";
import type { Language } from "@dict/core/language";
import type { UdPos } from "@dict/core/schema";
import type { LookupResult } from "../common/entries.ts";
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
const takes = (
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
 * preposition before the clicked word takes.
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
  // After such a number, the noun may be in any case the number puts it in.
  const { nominative, genitive, accusative } = language.formGrammar.cases;
  if (
    accusative !== undefined &&
    taken.has(accusative) &&
    tokens
      .slice(at + 1, clicked[0])
      .some((token) => DIGITS.test(token.key) && decidesCase(token.key))
  ) {
    for (const added of [nominative, genitive]) {
      if (added !== undefined) taken.add(added);
    }
  }
  const narrow = (grammar: string): string => {
    const readings = parseReadings(grammar, numbers);
    const kept = readings.filter(
      (r: Reading) => r.case !== undefined && taken.has(r.case),
    );
    return kept.length > 0 ? formatReadings(kept) : grammar;
  };
  return {
    ...result,
    entries: result.entries.map((entry) =>
      entry.formGrammar === undefined
        ? entry
        : { ...entry, formGrammar: narrow(entry.formGrammar) },
    ),
  };
};
