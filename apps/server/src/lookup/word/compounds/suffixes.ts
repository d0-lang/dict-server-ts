import type { DictionaryDb } from "@dict/core/DictionaryDb";
import { lookupKey } from "@dict/core/lookupKey";
import {
  entryIdOf,
  findEntriesByForm,
  type LookupEntry,
} from "../../common/entries.ts";
import { type CompoundSplit, distinctEntries } from "./parts.ts";
import type { CompoundRules } from "./split.ts";

/** Fewest letters before a suffix: shorter ones match by chance. */
const MIN_STEM = 3;

/** Adjectives of one stem, at most. */
const MAX_BASES = 3;

/** A word's end that reads as one of the `suffixes`, and what is before it. */
type SuffixMatch = {
  readonly lemma: string;
  /** Whether the word it makes is an adjective. */
  readonly adjective: boolean;
  readonly stem: string;
  /** The suffix with its ending, as written (`оватой`). */
  readonly written: string;
};

/** The suffix `key` ends with, with one of the endings it may have. */
export const suffixOf = (
  key: string,
  rules: CompoundRules,
): SuffixMatch | undefined => {
  for (const suffix of rules.suffixes ?? []) {
    const endings = [
      ...(suffix.adjective ? (rules.adjectiveEndings ?? []) : []),
      ...suffix.endings,
    ];
    for (const ending of endings) {
      const written = suffix.stem + ending;
      if (!key.endsWith(written)) continue;
      const stem = key.slice(0, -written.length);
      if ([...stem].length < MIN_STEM) continue;
      const { lemma, adjective } = suffix;
      return { lemma, adjective, stem, written };
    }
  }
  return undefined;
};

/**
 * A word made from an adjective with a suffix (`suffixes`): `нудноватой` is
 * `нудный` "tedious" and `-оватый` "-ish", with a segment each. `byStem`
 * gives the entries with that stem. Undefined when none is an adjective: a
 * noun with the stem is mostly another word (`ран|овато` isn't `рана`
 * "wound"). Nor is a word only said of something, with no adjective
 * ending after the stem (`дорого` "it's expensive" for `дороговато`); one
 * without endings is its own stem (`беж`, `бежеватый`), where no other has
 * it (`малый`, not `мал`).
 */
export const suffixedAdjective = (
  db: DictionaryDb,
  suffix: SuffixMatch,
  adjectiveEndings: ReadonlyArray<string>,
  byStem: (stem: string) => ReadonlyArray<LookupEntry>,
): CompoundSplit | undefined => {
  const adjectives = byStem(suffix.stem).filter(({ pos }) => pos === "ADJ");
  const ending = ({ lemma }: LookupEntry) =>
    lookupKey(lemma).slice(suffix.stem.length);
  const declined = adjectives.filter((entry) =>
    adjectiveEndings.includes(ending(entry)),
  );
  const bases = distinctEntries(
    declined.length > 0
      ? declined
      : adjectives.filter((entry) => ending(entry) === ""),
  ).slice(0, MAX_BASES);
  if (bases.length === 0) return undefined;
  return {
    pieces: [
      { text: suffix.stem, part: true },
      { text: suffix.written, part: true },
    ],
    perPart: [
      bases,
      // In import order, which puts the grammar file's line first. A lookup of
      // the ending itself puts it last.
      [...findEntriesByForm(db, suffix.lemma, { abbreviations: false })].sort(
        (a, b) => entryIdOf(a)! - entryIdOf(b)!,
      ),
    ],
  };
};
