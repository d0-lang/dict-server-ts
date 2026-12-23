import type { LookupResult } from "../common/entries.ts";
import { isBreak, type TaggedPiece, taggedPieces } from "./partOfSpeech.ts";
import type { Sentence } from "./sentence.ts";

const isTag = (pattern: string) => /^\p{Lu}/u.test(pattern);

const fits = (piece: TaggedPiece, pattern: string): boolean =>
  pattern
    .split("|")
    .some((one) =>
      isTag(one)
        ? piece.tag === one || piece.tag.startsWith(`${one}:`)
        : piece.key === one,
    );

/** `patterns` stand from piece `at` on, a step of `direction` each; the negation (`il ne faut pas`), and pronouns and adverbs before a verb, are passed over. */
const stand = (
  pieces: ReadonlyArray<TaggedPiece>,
  negation: ReadonlyArray<string>,
  patterns: ReadonlyArray<string>,
  at: number,
  direction: 1 | -1,
): boolean => {
  let i = at;
  for (const pattern of patterns) {
    i += direction;
    const verb = /^(?:VERB|AUX)/u.test(pattern);
    while (
      pieces[i] !== undefined &&
      !fits(pieces[i]!, pattern) &&
      (negation.includes(pieces[i]!.key) ||
        (verb && /^(?:PRON|ADV)$/u.test(pieces[i]!.tag)))
    ) {
      i += direction;
    }
    if (pieces[i] === undefined || !fits(pieces[i]!, pattern)) return false;
  }
  return true;
};

/**
 * Of an entry's senses, the one the words around the word ask for first
 * (`context.firstSenses`): `je vais partir` opens on "going to", `il n'en
 * reste plus` on "no longer". Which entries are shown, and their order,
 * stays.
 */
export const orderSenses = (s: Sentence, found: LookupResult): LookupResult => {
  const { firstSenses: rules, preverbalNegation: negation } =
    s.language.context;
  if (rules.length === 0 || found.entries.length === 0) return found;
  const pieces = taggedPieces(s);
  if (pieces === undefined) return found;
  const clicked = s.clicked[0];
  if (s.clicked.length !== 1 || clicked === undefined) return found;
  const { start, end } = s.tokens[clicked]!;
  for (let at = 0; at < pieces.length; at++) {
    const piece = pieces[at]!;
    if (piece.start < start || piece.start >= end) continue;
    const fitting = rules.filter((rule) => {
      if (!rule.words.includes(piece.key)) return false;
      if (!stand(pieces, negation, rule.previous, at, -1)) return false;
      if (!stand(pieces, negation, rule.next, at, 1)) return false;
      if (rule.clause.length === 0) return true;
      for (let i = at - 1; i >= 0 && !isBreak(pieces[i]!); i--) {
        if (rule.clause.includes(pieces[i]!.key)) return true;
      }
      return false;
    });
    if (fitting.length === 0) continue;
    return {
      ...found,
      entries: found.entries.map((entry) => {
        // The first rule that names one of its senses: the word's and a
        // phrase's (`venir de`) may each have their own.
        const i = fitting
          .map((rule) =>
            entry.senses.findIndex((sense) =>
              sense.glosses[0]?.startsWith(rule.sense),
            ),
          )
          .find((i) => i >= 0);
        return i === undefined || i === 0
          ? entry
          : {
              ...entry,
              senses: [
                entry.senses[i]!,
                ...entry.senses.filter((_, k) => k !== i),
              ],
            };
      }),
    };
  }
  return found;
};
