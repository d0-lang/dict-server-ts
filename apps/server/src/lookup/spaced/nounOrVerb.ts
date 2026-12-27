import type { Language } from "@dict/core/language";
import { lookupKey } from "@dict/core/lookupKey";
import type { LookupEntry, LookupResult } from "../common/entries.ts";
import { capitalisedInside } from "../common/tokenize.ts";
import type { Sentence } from "./sentence.ts";

/**
 * A noun and a verb spelled alike, told apart by the noun's capital
 * (`context.nounOrVerb`).
 */

const isVerb = ({ pos }: LookupEntry) => pos === "VERB" || pos === "AUX";
const isNoun = ({ pos }: LookupEntry) => pos === "NOUN" || pos === "PROPN";

/**
 * A lowercase word that is a noun without its capital sooner than a verb
 * without its vowel (`die steuer ist hoch`; `ich steuere` has one): the noun
 * goes before the verb.
 */
export const nounBeforeShortForm = (
  { context: { nounOrVerb } }: Language,
  word: string,
  own: LookupResult,
): LookupResult => {
  const key = lookupKey(word);
  if (
    nounOrVerb === undefined ||
    own.segments !== undefined ||
    word !== word.toLowerCase() ||
    !nounOrVerb.shortForms.some((ending) => key.endsWith(ending))
  ) {
    return own;
  }
  const { entries } = own;
  const noun = entries.findIndex(
    ({ pos, lemma }) => pos === "NOUN" && lookupKey(lemma) === key,
  );
  const isShort = (entry: LookupEntry) =>
    isVerb(entry) && lookupKey(entry.lemma.split(" ").at(-1)!) === `${key}n`;
  if (noun < 0 || !entries.some(isShort)) return own;
  // `ein alter Mann` keeps its adjective.
  const overAdjective = nounOrVerb.overAdjective.includes(key);
  const at = entries.findIndex(
    (entry) => isShort(entry) || (overAdjective && entry.pos === "ADJ"),
  );
  if (noun < at) return own;
  const others = entries.toSpliced(noun, 1);
  return { ...own, entries: others.toSpliced(at, 0, entries[noun]!) };
};

/** The word's own entries as the sentence says it is a noun or a verb. */
export const nounOrVerb = (s: Sentence, own: LookupResult): LookupResult => {
  const rule = s.language.context.nounOrVerb;
  if (
    rule === undefined ||
    own.segments !== undefined ||
    own.entries.length === 0 ||
    s.clicked.length === 0
  ) {
    return own;
  }
  const key = lookupKey(s.word);
  const only = (keep: (entry: LookupEntry) => boolean): LookupResult => {
    const entries = own.entries.filter(keep);
    return entries.length === own.entries.length ? own : { ...own, entries };
  };
  const [first] = own.entries;
  if (capitalisedInside(s.context, s.tokens, s.clicked)) {
    return first!.pos !== "NOUN"
      ? own
      : only(
          (entry) =>
            !isVerb(entry) ||
            lookupKey(entry.lemma.split(" ").at(-1)!) === key ||
            rule.keep.some((label) => entry.formGrammar === `=${label}`),
        );
  }
  if (s.word !== s.word.toLowerCase()) return own;
  const includes = (words: ReadonlyArray<string>, i: number) =>
    s.tokens[i] !== undefined &&
    words.some((word) => lookupKey(word) === s.tokens[i]!.key);
  // `heute hab ich hunger`: only a pronoun that opens the clause.
  const afterSubject = s.clicked.every(
    (i) =>
      !s.tokens[i]!.breakBefore &&
      includes(rule.subjects, i - 1) &&
      (i === 1 || s.tokens[i - 1]!.breakBefore),
  );
  if (afterSubject && own.entries.some(isVerb)) {
    return only((entry) => !isNoun(entry));
  }
  const beforeObject = s.clicked.every(
    (i) =>
      s.tokens[i + 1]?.breakBefore === false &&
      includes(rule.shortBefore, i + 1),
  );
  return beforeObject ? own : nounBeforeShortForm(s.language, s.word, own);
};
