import type { Language } from "@dict/core/language";
import { lookupKey } from "@dict/core/lookupKey";
import type { LookupEntry, LookupResult } from "../common/entries.ts";
import { putFirst } from "../common/putFirst.ts";
import { agreesWithDeterminer } from "./determiners.ts";
import { clickedIs, type Sentence } from "./sentence.ts";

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
  if (clickedIs(s, (word) => word.capitalInside)) {
    s.because?.("its capital makes it a noun");
    // `das Leben` has a noun of its own, `das Tragen` only the verb's.
    if (isVerb(first!)) {
      const noun = own.entries.findIndex(
        (entry) =>
          entry.pos === "NOUN" &&
          clickedIs(
            s,
            (word) =>
              // Spelled so: `Mint` is no `MINT`.
              entry.lemma.split(" ").at(-1) === word.text &&
              agreesWithDeterminer(s, word, entry),
          ),
      );
      return noun < 0 ? own : putFirst(own, [noun]);
    }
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
  // `heute hab ich hunger`: only a pronoun that opens the clause.
  const afterSubject = clickedIs(
    s,
    ({ before }) =>
      before !== undefined &&
      before.isOneOf(rule.subjects) &&
      before.opensClause,
  );
  if (afterSubject && own.entries.some(isVerb)) {
    s.because?.("it comes after a pronoun that opens the clause");
    return only((entry) => !isNoun(entry));
  }
  const beforeObject = clickedIs(
    s,
    ({ after }) => after?.isOneOf(rule.shortBefore) === true,
  );
  if (!beforeObject) s.because?.('its verb is rarely written without the "e"');
  return beforeObject ? own : nounBeforeShortForm(s.language, s.word, own);
};
