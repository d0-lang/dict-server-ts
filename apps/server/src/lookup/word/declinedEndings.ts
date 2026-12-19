import type { DictionaryDb } from "@dict/core/DictionaryDb";
import type { Language } from "@dict/core/language";
import { cleanWord, lookupKey } from "@dict/core/lookupKey";
import {
  entryIdOf,
  findEntriesByForm,
  type LookupEntry,
  type LookupResult,
} from "../common/entries.ts";

type Rule = Language["declinedEndings"][number];

/** Fewest letters the stem may have: shorter ones match by chance. */
const MIN_STEM = 2;

/**
 * The lemmas a stem may have under `rule`: as it is, then shifted (`palik` ->
 * `palicis`), in capitals after a stem in capitals (`PALIK` -> `PALICIS`).
 */
const lemmasOf = (stem: string, rule: Rule): ReadonlyArray<string> => {
  const caps = stem !== stem.toLowerCase() && stem === stem.toUpperCase();
  const spell = (letters: string) => (caps ? letters.toUpperCase() : letters);
  const lower = stem.toLowerCase();
  const shift = rule.lemmaShifts.find(([end]) => lower.endsWith(end));
  const shifted =
    shift === undefined
      ? undefined
      : stem.slice(0, stem.length - shift[0].length) + spell(shift[1]);
  return [
    ...new Set([
      stem + spell(rule.lemma),
      ...(shifted === undefined ? [] : [shifted + spell(rule.lemma)]),
    ]),
  ];
};

const hasFeatures = (entry: LookupEntry, wanted: ReadonlyArray<string>) => {
  const own = new Set(entry.features?.split("|") ?? []);
  return wanted.every((feature) => own.has(feature));
};

/**
 * A word with no entry that is a declined form of a word the dictionary
 * stores in its dictionary form only (`declinedEndings`): Latvian
 * `runātajā` finds the participle `runāts`, `palikušo` finds `palicis`.
 * Only the entries with the rule's features are found, so a lemma that is
 * another word too (`kasts` of `kasta`) brings nothing else.
 *
 * Undefined when the word has an entry of its own, or when no rule finds one.
 */
export const declinedResult = (
  db: DictionaryDb,
  rules: ReadonlyArray<Rule>,
  word: string,
  whole: LookupResult,
): LookupResult | undefined => {
  if (rules.length === 0 || whole.entries.length > 0) return undefined;
  const written = cleanWord(word);
  const key = lookupKey(written);
  // The word as written, for the capitals, where its key spells it letter for letter.
  const base = key.length === written.length ? written : key;
  // Each lemma looked up once, though two rules may spell it (`likdama`:
  // `likd` + `ams`, `lik` + `dams`).
  const entriesOf = new Map<string, ReadonlyArray<LookupEntry>>();
  const found = new Map<number | string, LookupEntry>();
  for (const rule of rules) {
    const wanted = Object.entries(rule.features).map(
      ([name, value]) => `${name}=${value}`,
    );
    for (const ending of rule.endings) {
      if (ending === "" || !key.endsWith(ending)) continue;
      const stem = base.slice(0, base.length - ending.length);
      if ([...stem].length < MIN_STEM) continue;
      for (const lemma of lemmasOf(stem, rule)) {
        let entries = entriesOf.get(lemma);
        if (entries === undefined) {
          entries = findEntriesByForm(db, lemma);
          entriesOf.set(lemma, entries);
        }
        for (const entry of entries) {
          // Two etymologies of a lemma are two entries.
          const id =
            entryIdOf(entry) ??
            `${entry.lemma}\t${entry.pos}\t${entry.features ?? ""}`;
          if (hasFeatures(entry, wanted) && !found.has(id)) {
            found.set(id, entry);
          }
        }
      }
    }
  }
  return found.size === 0 ? undefined : { entries: [...found.values()] };
};
