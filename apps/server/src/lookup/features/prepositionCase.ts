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
 * takes (`у`: `+gen`). Adjectives, determiners and numbers may stand between
 * (`у моего брата`); a form none of whose readings the preposition takes
 * keeps them all (`по колено`), and so does a word with no preposition before
 * it, whose case the sentence alone can't tell.
 */

/** Words that may stand between a preposition and its noun. */
const BETWEEN: ReadonlySet<UdPos> = new Set(["ADJ", "DET", "NUM"]);

/** Most of them. */
const MAX_BETWEEN = 2;

/** The cases the preposition before word `at` takes, if one stands there. */
const takenCases = (
  db: DictionaryDb,
  numbers: ReadonlySet<string>,
  tokens: ReadonlyArray<Token>,
  at: number,
): ReadonlySet<string> | undefined => {
  for (let i = at - 1; i >= Math.max(0, at - 1 - MAX_BETWEEN); i--) {
    if (tokens[i + 1]!.breakBefore) return undefined;
    const rows = formRows(db, tokens[i]!.key);
    const takes = rows.flatMap((row) =>
      parseReadings(row.grammar, numbers).flatMap((r) =>
        r.takes === undefined ? [] : [r.takes],
      ),
    );
    if (takes.length > 0) return new Set(takes);
    if (rows[0] === undefined || !BETWEEN.has(rows[0].pos)) return undefined;
  }
  return undefined;
};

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
  const taken = takenCases(db, numbers, tokens, clicked[0]!);
  if (taken === undefined) return result;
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
