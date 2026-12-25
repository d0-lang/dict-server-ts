import { lookupKey } from "@dict/core/lookupKey";
import {
  type LookupEntry,
  type LookupResult,
  sameEntry,
  takenBy,
} from "../common/entries.ts";
import { formRows } from "../common/forms.ts";
import { constructionAround } from "./patterns.ts";
import { casesAfter, takes } from "./prepositionCase.ts";
import type { Sentence } from "./sentence.ts";

/**
 * The sense a preposition after the word says is meant comes first in its
 * entry: Polish `wyjść` is "to walk out", but `wyszła za kolegę` "to get
 * married". `firstSenses.tsv` names the senses and their prepositions
 * (`senses.takes`).
 */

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

/** Whether the preposition at `i` is of a construction without the clicked word (`wyjść za godzinę`: `za + time`). */
const isOfAnother = (s: Sentence, i: number): boolean =>
  constructionAround({ ...s, word: s.tokens[i]!.key, clicked: [i] })?.has(
    s.clicked[0]!,
  ) === false;

export const sensesByPreposition = (
  s: Sentence,
  result: LookupResult,
): LookupResult => {
  if (s.clicked.length !== 1) return result;
  const taken = new Set(
    result.entries.flatMap((entry) => entry.senses.flatMap(takenBy)),
  );
  if (taken.size === 0) return result;
  const { formGrammar } = s.language;
  const numbers = new Set(Object.values(formGrammar?.numbers ?? {}));
  /** Whether the word at `i` is the preposition `one`, with its case after it. */
  const isAt = (one: string, i: number): boolean => {
    const [preposition, wanted] = one.split("+") as [string, string?];
    if (s.tokens[i]!.key !== lookupKey(preposition)) return false;
    if (wanted === undefined || formGrammar === undefined) return true;
    return (
      casesAfter(
        s.db,
        s.language,
        numbers,
        s.tokens,
        i,
        takes(s.db, numbers, s.tokens, i),
      )?.has(wanted) === true
    );
  };
  // The nearest of them decides (`zwrócił się do nas o pomoc`).
  const found = reach(s).find(
    (i) => [...taken].some((one) => isAt(one, i)) && !isOfAnother(s, i),
  );
  if (found === undefined) return result;
  const ordered = (entry: LookupEntry): LookupEntry => {
    const at = entry.senses.findIndex((sense) =>
      takenBy(sense).some((one) => isAt(one, found)),
    );
    return at <= 0
      ? entry
      : sameEntry(entry, {
          ...entry,
          senses: [
            entry.senses[at]!,
            ...entry.senses.slice(0, at),
            ...entry.senses.slice(at + 1),
          ],
        });
  };
  return { ...result, entries: result.entries.map(ordered) };
};
