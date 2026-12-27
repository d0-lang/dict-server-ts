import { lookupKey } from "@dict/core/lookupKey";
import {
  type LookupEntry,
  type LookupResult,
  weighedEntries,
} from "../common/entries.ts";
import { putFirst } from "../common/putFirst.ts";
import { readByNextWord } from "./nextWord.ts";
import { clickedIs, type Sentence, type Word } from "./sentence.ts";

/** What a verb opening the sentence is mistaken for. No adjective: one opens it as often (`سهل جدا`, "very easy"). */
const NOMINAL: ReadonlySet<LookupEntry["pos"]> = new Set(["NOUN", "PROPN"]);

/**
 * The word's own entries with its verb first, where a sentence opens with it
 * and the language puts the verb before its subject (`context.verbFirst`):
 * `طلب المدير` "the director asked", not "a request". Only a verb whose
 * headword is spelled as the word (Arabic's is "he asked"), and only one
 * common enough beside the first entry: `عام` opens on "year", not on "to
 * swim". A short word may be written before it (`وطلب`), none after it: `حلمه`
 * is "his dream". A word of the grammar file keeps its place.
 */
export const orderVerbFirst = (
  s: Sentence,
  own: LookupResult,
): LookupResult => {
  const rule = s.language.context.verbFirst;
  if (rule === undefined) return own;
  const { entries, segments } = own;
  const [first] = entries;
  if (first === undefined || !NOMINAL.has(first.pos)) return own;
  const main = segments?.at(-1);
  if (main !== undefined && main.entries?.includes(0) !== true) return own;
  if (
    segments
      ?.slice(0, -1)
      .some((part) => part.entries?.some((i) => entries[i]!.pos !== "CCONJ"))
  ) {
    return own;
  }
  const { nextWord } = s.language.context;
  // `من` opens on "who" only where its rule holds; elsewhere it is "from".
  const asks = (word: Word) =>
    word.isOneOf(rule.after) &&
    (readByNextWord(s, word) !== undefined ||
      !nextWord.some(({ words }) => word.isOneOf(words)));
  const opens = (word: Word) =>
    word.opensSentence || (word.before !== undefined && asks(word.before));
  if (!clickedIs(s, opens)) return own;
  const word = main?.text ?? s.word;
  const key = lookupKey(word);
  const part = main?.entries ?? entries.map((_, i) => i);
  const chosen = part.find(
    (i) => entries[i]!.pos === "VERB" && lookupKey(entries[i]!.lemma) === key,
  );
  if (chosen === undefined) return own;
  const weighed = weighedEntries(s.db, word, word);
  const weightOf = ({ lemma, pos }: LookupEntry) =>
    weighed.find(({ entry }) => entry.lemma === lemma && entry.pos === pos);
  const noun = weightOf(first);
  const verb = weightOf(entries[chosen]!);
  if (
    noun === undefined ||
    verb === undefined ||
    noun.line ||
    verb.weight < noun.weight * rule.share
  ) {
    return own;
  }
  s.because?.(
    clickedIs(s, ({ opensSentence }) => opensSentence)
      ? "a sentence opens on its verb"
      : "it comes after a word that verbs follow",
  );
  return putFirst(own, [chosen], part);
};

/**
 * The word's own entries with a verb first, where a clause opens on the word
 * and one of `context.afterOpeningVerb` follows: German `Hast du Zeit?` opens
 * on `haben`, not on `die Hast` "haste", whose capital the sentence's first
 * word has too. Only a noun gives way: `Weil ich` stays "because", though
 * `weil` is also a form of `weilen`.
 */
export const orderVerbOpening = (
  s: Sentence,
  own: LookupResult,
): LookupResult => {
  const { afterOpeningVerb } = s.language.context;
  const { entries } = own;
  if (
    afterOpeningVerb.length === 0 ||
    own.segments !== undefined ||
    !NOMINAL.has(entries[0]?.pos ?? "X")
  ) {
    return own;
  }
  const opens = ({ opensClause, after }: Word) =>
    opensClause && after?.isOneOf(afterOpeningVerb) === true;
  if (!clickedIs(s, opens)) return own;
  const verb = entries.findIndex(({ pos }) => pos === "VERB" || pos === "AUX");
  if (verb < 0) return own;
  s.because?.("it opens the clause, before a word that follows its verb");
  return putFirst(own, [verb]);
};

/**
 * The word's own entries with the verb it is a participle of first, before
 * the adjective spelled alike, where the clause makes a tense with it
 * (`context.participle`): `hast du das gelernt?` opens on `lernen`, not on
 * `gelernt` "skilled". It ends the clause, or that verb comes after it (`dass
 * ich es gelernt habe`); elsewhere the adjective is as likely (`er hat mich
 * verrückt gemacht`). A verb it is only the participle of comes after one it is
 * another form of where the clause has no auxiliary: `das gehört mir`.
 */
export const orderParticiple = (
  s: Sentence,
  own: LookupResult,
): LookupResult => {
  const rule = s.language.context.participle;
  const { entries } = own;
  if (
    rule === undefined ||
    s.clicked.length === 0 ||
    own.segments !== undefined ||
    entries[0] === undefined ||
    !["ADJ", "ADV", "VERB"].includes(entries[0].pos)
  ) {
    return own;
  }
  // `gehört` is only the participle of `hören`, and of `gehören` other forms too.
  const isVerb = (entry: LookupEntry) => entry.pos === "VERB";
  const only = entries.find(
    (entry) => isVerb(entry) && entry.formGrammar === `=${rule.label}`,
  );
  const partly = entries.find(
    (entry) =>
      isVerb(entry) &&
      entry.formGrammar !== `=${rule.label}` &&
      entry.formGrammar?.includes(rule.label) === true,
  );
  const verb = isVerb(entries[0]) ? undefined : (only ?? partly);
  const first = (one: LookupEntry) => putFirst(own, [entries.indexOf(one)]);
  const isTenseVerb = (word: Word) =>
    word.rows.some(
      ({ lemma, pos }) =>
        (pos === "VERB" || pos === "AUX") && rule.after.includes(lemma),
    );
  const makesTense = ({ after, wordsBefore }: Word) => {
    if (after !== undefined) {
      if (isTenseVerb(after)) return true;
      if (!after.isOneOf(s.language.context.clauseConjunctions)) return false;
    }
    return wordsBefore.some(isTenseVerb);
  };
  if (clickedIs(s, makesTense)) {
    if (verb === undefined) return own;
    s.because?.("it makes a tense with a verb of its clause");
    return first(verb);
  }
  // No verb of its clause takes a participle.
  const hasAuxiliary = s.clicked.some((i) =>
    s.words[i]!.clause.some((word) => word.index !== i && word.canBe("AUX")),
  );
  if (only === undefined || only !== entries[0] || hasAuxiliary) return own;
  if (partly === undefined) return own;
  s.because?.("no verb of its clause takes a participle");
  return first(partly);
};
