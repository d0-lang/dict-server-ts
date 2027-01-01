import type { DictionaryDb } from "@dict/core/DictionaryDb";
import type { Language } from "@dict/core/language";
import {
  findEntriesByForm,
  isArchaic,
  type LookupResult,
} from "../common/entries.ts";
import { attachedResult } from "./attached.ts";
import { attachedPronounsResult } from "./attachedPronouns.ts";
import { findEntriesWithCompounds } from "./compounds/lookup.ts";
import { compoundRules } from "./compounds/split.ts";
import { declinedResult } from "./declinedEndings.ts";
import { elidedResult } from "./elision.ts";
import { encliticResult } from "./enclitics.ts";
import { katakanaResult } from "./katakana.ts";
import { misspelledResult } from "./misspellings.ts";
import { negatedResult } from "./negationPrefix.ts";
import { rareFormsLast } from "./rareForms.ts";
import { usualFirst } from "./usualWords.ts";
import { prefixedVerb } from "./verbPrefix.ts";

const withoutPrefix = new WeakMap<Language, Language>();

/** The language with no `verbPrefix`; the same object each time, as others keep what they made of it. */
const withoutVerbPrefix = (language: Language): Language => {
  const known = withoutPrefix.get(language);
  if (known !== undefined) return known;
  const { verbPrefix: _verbPrefix, ...others } = language;
  withoutPrefix.set(language, others);
  return others;
};

/** What the sentence says of the word's capitals (`compounds/`), for a language that capitalises nouns. */
export type Capitals = Parameters<typeof findEntriesWithCompounds>[3];

/**
 * The word's own entries, with no sentence around it: by its forms, or by
 * its parts as a compound (`compounds/`), or as a declined form of a word
 * stored in its dictionary form only (`runātajā`, `declinedEndings.ts`), or
 * as the negation and the word it is written onto (`nesanāca`,
 * `negationPrefix.ts`), or as a verb and the prefix written onto it
 * (`почитати`, `verbPrefix.ts`), or as an elided word and the word it is written onto
 * (`l'homme`, `elision.ts`), where the language writes them as one, or by
 * its hiragana spelling (`タマ`, `katakana.ts`), or as a word and the
 * enclitic written onto it (`dog's`, `enclitics.ts`), or as a verb and the
 * pronouns written onto it (`verlo`, `attachedPronouns.ts`), or as a word and
 * the short words written onto it (`وكتابه`, `attached.ts`).
 * Both readers start from these. `nounNext` says whether the sentence goes
 * on with a noun, for the last of them.
 */
export const ownEntries = (
  db: DictionaryDb,
  language: Language,
  word: string,
  capitals?: Capitals,
  nounNext?: () => boolean,
): LookupResult => {
  const own = usualFirst(
    language.usualWords,
    word,
    rareFormsLast(
      language,
      word,
      findEntriesWithCompounds(db, word, compoundRules(language), capitals),
    ),
    capitals?.capitalInside
      ? "inside"
      : capitals !== undefined &&
          language.context.capitalNouns &&
          word === word.toLowerCase()
        ? "none"
        : undefined,
  );
  const found = declinedResult(db, language.declinedEndings, word, own) ?? own;
  const negated = negatedResult(
    db,
    language.negationPrefix,
    word,
    found,
    (rest) => ownEntries(db, language, rest, capitals),
  );
  const whole =
    (negated !== undefined ? archaicLast(negated) : undefined) ??
    prefixedVerb(
      db,
      language.verbPrefix,
      word,
      // Another spelling is no prefix: `утратив` is `втратив`, not `тратив`.
      (language.verbPrefix !== undefined && found.entries.length === 0
        ? misspelledResult(language.misspellings, word, (spelling) => ({
            entries: findEntriesByForm(db, spelling),
          }))
        : undefined) ?? found,
      // One prefix: with more, each way to split `попопо…` would be tried.
      (rest) => ownEntries(db, withoutVerbPrefix(language), rest, capitals),
    ) ??
    katakanaResult(language.katakanaWords, word, found, (spelling) =>
      ownEntries(db, language, spelling, capitals),
    ) ??
    attachedResult(db, language.attached, word, found, nounNext) ??
    encliticResult(db, language.enclitics, word, found, (host) =>
      ownEntries(db, language, host, capitals),
    ) ??
    attachedPronounsResult(db, language, word, found, (host) =>
      ownEntries(db, language, host, capitals),
    ) ??
    found;
  if (!language.elision) return whole;
  const elided = elidedResult(db, word, whole, (host) =>
    ownEntries(db, language, host, capitals),
  );
  return elided === undefined ? whole : archaicLast(elided);
};

/**
 * A split word's result with its archaic entries after all the others, each
 * still in its segment: `d'enfoirés` gives `enfoiré`, then `d'`, then
 * archaic `enfoirer`, which the host's own lookup put last of its entries,
 * so before the `d'`. Only where a word in use shares the segment: archaic
 * `ensuivre` alone keeps `S'ensuivent`'s host the main segment.
 */
const archaicLast = (result: LookupResult): LookupResult => {
  const { entries, segments } = result;
  if (segments === undefined) return result;
  const moves = new Set(
    segments.flatMap((segment) => {
      const own = segment.entries ?? [];
      return own.some((i) => !isArchaic(entries[i]!))
        ? own.filter((i) => isArchaic(entries[i]!))
        : [];
    }),
  );
  if (moves.size === 0) return result;
  const order = [
    ...entries.keys().filter((i) => !moves.has(i)),
    ...entries.keys().filter((i) => moves.has(i)),
  ];
  const moved = new Map(order.map((i, k) => [i, k]));
  return {
    entries: order.map((i) => entries[i]!),
    segments: segments.map((segment) =>
      segment.entries === undefined
        ? segment
        : {
            ...segment,
            entries: segment.entries
              .map((i) => moved.get(i)!)
              .sort((a, b) => a - b),
          },
    ),
  };
};
