import type { DictionaryDb } from "@dict/core/DictionaryDb";
import { lookupKey } from "@dict/core/lookupKey";
import { FormSource, GRAMMAR_SOURCE_POS } from "@dict/core/schema";
import type { Piece } from "./morpheme.ts";

/** The longest word `wordPieces` looks for, in letters: chengyu have 4, most set phrases fewer than 8. */
const MAX_WORD = 8;

/** The tags of `wordPieces`: a letter that starts a dictionary word, and one inside it. */
export const WORD_START = "B";
export const WORD_INSIDE = "I";

/**
 * The text cut into the dictionary's own words (`dictionary = "words"`), for a
 * script without spaces whose words don't inflect (Chinese), where an
 * analyzer's dictionary would only be a second word list beside this one.
 * Each run of Han letters is cut into the fewest words with an entry, a
 * single letter always counting as one. On a tie, the cut with the fewest
 * letters standing alone that have no grammar-file line wins (`城市|里`, not
 * `城|市里`: `里` "in" is a word by itself, `城` alone is a letter), then the
 * one whose last word is longer (reverse maximum matching: `研究生命` is
 * `研究|生命`, not `研究生|命`). Measured on the corpus's reference words:
 * 82.8% of words, against 82.0% for the last word alone. Each letter is a piece, tagged `WORD_START` where a word
 * starts and `WORD_INSIDE` inside one, so a `join` rule makes the words of
 * them and a word's letters are its parts (`手|机`). A run of other letters or
 * digits is one piece (`iPhone`, `18`), with no tag, and so is each other
 * character.
 */
export const wordPieces = (
  db: DictionaryDb,
  text: string,
  from: number,
): ReadonlyArray<Piece> => {
  const known = db.$client.query<{ found: number }, [string]>(
    `SELECT 1 AS found FROM forms WHERE form = ?1 AND source <> ${FormSource.Abbreviation} LIMIT 1`,
  );
  const isWord = (word: string) => known.get(lookupKey(word)) !== null;
  // A letter with a grammar-file line is a word by itself (`的`, `了`, `里`).
  const line = db.$client.query<{ found: number }, [string]>(
    `SELECT 1 AS found FROM forms f JOIN entries e ON e.id = f.entry_id
     WHERE f.form = ?1 AND e.source_pos = '${GRAMMAR_SOURCE_POS}' LIMIT 1`,
  );
  const loose = (letter: string) =>
    line.get(lookupKey(letter)) === null ? 1 : 0;
  const pieces: Array<Piece> = [];
  const add = (start: number, end: number, pos = "") => {
    const surface = text.slice(start, end);
    pieces.push({
      surface,
      start: from + start,
      end: from + end,
      pos,
      parts: [{ base: surface, pos }],
    });
  };
  // Letters or digits of other scripts stop at a Han letter (`10|天`).
  const runs =
    /([\p{Script=Han}〇]+)|((?:(?![\p{Script=Han}〇])[\p{L}\p{M}\p{N}])+)|(\S)/gu;
  for (const run of text.matchAll(runs)) {
    const start = run.index;
    if (run[1] === undefined) {
      add(start, start + run[0].length);
      continue;
    }
    // Letters, not UTF-16 units: a rare character outside the BMP is one.
    const letters = [...run[1]];
    const at = [0];
    for (const letter of letters) at.push(at.at(-1)! + letter.length);
    const fewest = [0];
    const alone = [0];
    const last = [0];
    for (let end = 1; end <= letters.length; end++) {
      fewest.push(Number.POSITIVE_INFINITY);
      alone.push(Number.POSITIVE_INFINITY);
      last.push(0);
      for (let size = 1; size <= Math.min(MAX_WORD, end); size++) {
        const word = run[1].slice(at[end - size], at[end]);
        if (size > 1 && !isWord(word)) continue;
        const count = fewest[end - size]! + 1;
        const lone = alone[end - size]! + (size === 1 ? loose(word) : 0);
        if (
          count < fewest[end]! ||
          (count === fewest[end] &&
            (lone < alone[end]! || (lone === alone[end] && size > last[end]!)))
        ) {
          fewest[end] = count;
          alone[end] = lone;
          last[end] = size;
        }
      }
    }
    const cuts: Array<number> = [];
    for (let end = letters.length; end > 0; end -= last[end]!) cuts.push(end);
    let begin = 0;
    for (const end of cuts.reverse()) {
      for (let letter = begin; letter < end; letter++) {
        add(
          start + at[letter]!,
          start + at[letter + 1]!,
          letter === begin ? WORD_START : WORD_INSIDE,
        );
      }
      begin = end;
    }
  }
  return pieces;
};
