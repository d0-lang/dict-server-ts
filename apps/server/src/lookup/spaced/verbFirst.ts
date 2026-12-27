import { lookupKey } from "@dict/core/lookupKey";
import {
  type LookupEntry,
  type LookupResult,
  weighedEntries,
} from "../common/entries.ts";
import { formRows } from "../common/forms.ts";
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

/** What a clause after a comma opens on when it has a verb of its own: `wenn es regnet`, `die ihn interessiert`. */
const OPENS_CLAUSE: ReadonlySet<LookupEntry["pos"]> = new Set([
  "SCONJ",
  "CCONJ",
  "PRON",
  "DET",
  "ADP",
  "ADV",
]);

/** What can be a verb's subject, or stand before it. */
const SUBJECT: ReadonlySet<LookupEntry["pos"]> = new Set([
  "PRON",
  "DET",
  "NOUN",
  "PROPN",
]);

/**
 * `word` is the only one of its clause that can be its verb. A clause that is
 * only the rest of one a comma cuts has its verb there: `Ich war, gelinde
 * gesagt, überrascht`, `Sie hat Geld, Familie und Freunde verloren`.
 */
const isOnlyVerb = (s: Sentence, word: Word): boolean => {
  const { clauseConjunctions, infinitiveMarkers } = s.language.context;
  const [opening] = word.clause;
  if (opening === undefined || word.clause.length < 2) return false;
  if (word.endsClause && !opening.opensSentence) {
    if (
      !OPENS_CLAUSE.has(opening.firstPos ?? "X") ||
      opening.isOneOf(clauseConjunctions)
    ) {
      return false;
    }
    // `warum dich das interessiert` has a subject, `sehr überrascht` none.
    if (
      opening.firstPos === "ADV" &&
      !word.clause.some(
        (one) => one !== word && SUBJECT.has(one.firstPos ?? "X"),
      )
    ) {
      return false;
    }
  }
  // `Er war, ehrlich, überrascht von mir`; `wenn es regnet, überrascht mich das`.
  if (
    opening === word &&
    !word.opensSentence &&
    word.after?.firstPos === "ADP"
  ) {
    return false;
  }
  return !word.clause.some((one) => {
    if (one.index === word.index) return false;
    const { firstPos, before } = one;
    if (firstPos === "VERB" || firstPos === "AUX") return true;
    return (
      one.canBe("VERB", "AUX") &&
      // `Tom klang müde`, no `der Klang` (but `schöne` is an adjective);
      // `verliebt zu sein`, no "his".
      ((one.lowercase &&
        (firstPos === "NOUN" || firstPos === "PROPN") &&
        !one.canBe("ADJ")) ||
        before?.isOneOf(infinitiveMarkers) === true)
    );
  });
};

/**
 * The word's own entries with the verb it is a participle of first, before
 * the adjective spelled alike, where the clause makes a tense with it
 * (`context.participle`): `hast du das gelernt?` opens on `lernen`, not on
 * `gelernt` "skilled". It ends the clause, or that verb comes after it (`dass
 * ich es gelernt habe`); elsewhere the adjective is as likely (`er hat mich
 * verrückt gemacht`). A verb it is only the participle of comes after one it is
 * another form of where the clause has no auxiliary: `das gehört mir`. So does
 * the adjective where the word is the only verb its clause has: `das
 * interessiert mich` is no "interested".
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
  // `bei bestimmten Fragen`: declined, before its noun, or before another
  // adjective of it (`verliebte und glückliche Paare`).
  const { clauseConjunctions } = s.language.context;
  const isDeclined =
    lookupKey(entries[0].lemma) !== lookupKey(s.word) &&
    clickedIs(s, ({ after }) =>
      after?.isOneOf(clauseConjunctions) === true
        ? after.after?.firstPos === "ADJ"
        : after?.canBe("NOUN", "PROPN", "ADJ") === true,
    );
  if (
    entries[0].pos === "ADJ" &&
    !isDeclined &&
    clickedIs(s, (word) => isOnlyVerb(s, word))
  ) {
    // The verb the adjective is the participle of (`verliebt`, `verliebten`),
    // not one that is spelled alike (`besser`, `schnell`).
    const verbs = formRows(s.db, lookupKey(entries[0].lemma)).flatMap(
      ({ pos, lemma, grammar }) =>
        pos === "VERB" && grammar?.includes(rule.label) === true ? [lemma] : [],
    );
    const finite = entries.find(
      (entry) =>
        isVerb(entry) &&
        entry.formGrammar !== `=${rule.label}` &&
        verbs.includes(entry.lemma),
    );
    if (finite === undefined) return own;
    s.because?.("it is the only verb of its clause");
    return first(finite);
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
