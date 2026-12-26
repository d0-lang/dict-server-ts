import type { Language } from "@dict/core/language";
import { lookupKey } from "@dict/core/lookupKey";
import type { LookupResult } from "../common/entries.ts";

/**
 * A word written with a common mistake, or in its other spelling
 * (`misspellings`): Arabic `إنتظر` finds `انتظر`, the letter being right in
 * other words (`إلى`), and Ukrainian `утратив` `втратив`. A reader asks it
 * last, for a word nothing else finds. `find` looks a spelling up. A letter
 * typed for another one is it once (`ىحيى` is `يحيى`) or, where that finds
 * nothing, throughout the word (Latin `i` in `вiдповiсти`).
 * The parts of a split word are given as the text spells them.
 *
 * Undefined when no rule finds a word.
 */
export const misspelledResult = (
  rules: Language["misspellings"],
  word: string,
  find: (spelling: string) => LookupResult,
): LookupResult | undefined => {
  if (rules.length === 0) return undefined;
  const key = lookupKey(word);
  for (const { written, meant, atEnd, atStart } of rules) {
    const at = atStart
      ? 0
      : atEnd
        ? key.length - written.length
        : key.indexOf(written);
    if (at < 0 || !key.startsWith(written, at)) continue;
    if (atStart && key.length < written.length + 2) continue;
    const anywhere = atStart !== true && atEnd !== true;
    const once = key.slice(0, at) + meant + key.slice(at + written.length);
    const throughout =
      anywhere && meant.length === written.length
        ? key.replaceAll(written, meant)
        : once;
    for (const spelling of new Set([once, throughout])) {
      const found = find(spelling);
      if (found.entries.length === 0) continue;
      return found.segments === undefined
        ? found
        : { ...found, segments: respelled(found.segments, key, at, spelling) };
    }
  }
  return undefined;
};

/** `segments` of `spelling`, with the letters of `key`, which differs from it at `at`. */
const respelled = (
  segments: NonNullable<LookupResult["segments"]>,
  key: string,
  at: number,
  spelling: string,
): NonNullable<LookupResult["segments"]> => {
  // Parts that don't add up to the word (`لل` is ل and ال) can't be placed.
  if (segments.map(({ text }) => text).join("") !== spelling) return segments;
  const longer = key.length - spelling.length;
  let end = 0;
  let from = 0;
  return segments.map((segment, i) => {
    end += segment.text.length;
    const to = i === segments.length - 1 || end > at ? end + longer : end;
    const text = key.slice(from, to);
    from = to;
    return { ...segment, text };
  });
};
