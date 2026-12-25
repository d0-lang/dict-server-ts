import type { LanguageRules } from "./languages.ts";
import type {
  WiktextractEntry,
  WiktextractForm,
} from "../source/wiktextract.ts";
import { cleanWord, lookupKey, withoutVowelPoints } from "@dict/core/lookupKey";
import { toUdPos } from "./pos.ts";
import type { ImportSense, Line } from "./types.ts";

/** How an entry's lemma is shown, its etymology number, and whether it only names a letter. */

export const toEtymology = (value: number | string | undefined): number => {
  const n = typeof value === "string" ? Number.parseInt(value, 10) : value;
  return n !== undefined && Number.isInteger(n) && n >= 0 ? n : 0;
};

/**
 * What `lemmaSuffixes` adds to this line's lemma (`する` for a `ja-verb-suru`
 * line), or "" when nothing is, or the word already ends with it (`以てする`).
 */
const addedToLemma = (rules: LanguageRules, raw: WiktextractEntry): string => {
  const suffixes = rules.lemmaSuffixes ?? {};
  const added =
    (raw.head_templates ?? [])
      .map((template) => suffixes[template.name])
      .find((suffix) => suffix !== undefined) ?? "";
  return raw.word.endsWith(added) ? "" : added;
};

/** A reading with the added suffix, when the suffix is kana and so its own reading. */
export const withAdded = (
  reading: string | undefined,
  added: string,
): string | undefined =>
  reading === undefined || !/^[\p{scx=Hiragana}\p{scx=Katakana}]*$/u.test(added)
    ? reading
    : reading + added;

/** Combining acute and grave, the stress marks of Russian and other Cyrillic dictionaries. */
const STRESS_MARKS = /[\u0300\u0301]/gu;

/** `written` without the marks a dictionary adds: stress, Arabic vowel points. */
const withoutMarks = (written: string): string =>
  withoutVowelPoints(
    written.normalize("NFD").replace(STRESS_MARKS, "").normalize("NFC"),
  );

/**
 * The first `canonical` headword form that is `lemma` with stress marks
 * (`соба́ка`) or vowel points (`كِتَاب`), or `lemma` itself. A canonical form that differs otherwise
 * (`к (k)`, a stray mark after a space) is not the lemma.
 */
const stressedLemma = (
  lemma: string,
  forms: ReadonlyArray<WiktextractForm>,
): string => {
  for (const form of forms) {
    if (!(form.tags ?? []).includes("canonical")) continue;
    const written = cleanWord(form.form);
    const plain = withoutMarks(written);
    if (plain === lemma && written !== lemma) return written;
  }
  return lemma;
};

/**
 * `entries.source_pos` of a one-letter noun about the letter: its first sense
 * names it (Russian `а` "the name of the Cyrillic letter А", then "the sound
 * expressed by the letter", "the first item in a list"). Lookups rank it with
 * the letter entries, after the word (`а` "but, and").
 */
export const LETTER_NAME_POS = "letter-name";

const LETTER_NAME = /^the name of the .*\bletter\b/i;

export const isLetterName = (
  lemma: string,
  senses: ReadonlyArray<ImportSense>,
): boolean =>
  [...lemma].length === 1 && LETTER_NAME.test(senses[0]?.glosses[0] ?? "");

/** The word of `raw`, a line with a word (`cleanWord(raw.word)` is not empty). */
export const lineOf = (rules: LanguageRules, raw: WiktextractEntry): Line => {
  const lemma = cleanWord(raw.word);
  const added = addedToLemma(rules, raw);
  return {
    raw,
    lemma,
    lemmaKey: lookupKey(lemma),
    added,
    shownLemma: rules.stressedLemmas
      ? stressedLemma(lemma, raw.forms ?? [])
      : lemma + added,
    pos: toUdPos(raw.pos),
  };
};
