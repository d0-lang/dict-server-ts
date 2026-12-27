import { lookupKey } from "@dict/core/lookupKey";
import type { LookupEntry, LookupResult } from "../common/entries.ts";
import { formRows } from "../common/forms.ts";
import { putFirst } from "../common/putFirst.ts";
import { clickedIs, keysOf, type Sentence, type Word } from "./sentence.ts";

/** What can be a verb's subject, or stand before it. */
const SUBJECT: ReadonlySet<LookupEntry["pos"]> = new Set([
  "PRON",
  "DET",
  "NOUN",
  "PROPN",
]);

/** A name the dictionary doesn't have can be one too. */
const isSubject = ({ firstPos }: Word): boolean =>
  firstPos === undefined || SUBJECT.has(firstPos);

/** No other word of the clause can be its verb. */
const isOnlyVerb = (s: Sentence, word: Word): boolean =>
  !word.clause.some((one) => {
    if (one.index === word.index) return false;
    const { firstPos, before, after } = one;
    if (firstPos === "VERB" || firstPos === "AUX") return true;
    // `Tom klang müde`, `Klang er müde?`, no `der Klang` (but `schöne` is an
    // adjective).
    const spelledAsVerb =
      one.lowercase || (one.opensSentence && after?.firstPos === "PRON");
    return (
      (one.canBe("VERB", "AUX") &&
        ((spelledAsVerb &&
          (firstPos === "NOUN" || firstPos === "PROPN") &&
          !one.canBe("ADJ")) ||
          // `verliebt zu sein`, no "his".
          before?.isOneOf(s.language.context.infinitiveMarkers) === true)) ||
      // `Er kann überrascht sein`.
      (before === word &&
        after === undefined &&
        one.lowercase &&
        one.rows.some(
          ({ pos, lemma }) => pos === "VERB" && lookupKey(lemma) === one.key,
        ))
    );
  });

/**
 * `word` stands where a clause has its verb, and the clause has a subject for
 * it. What else has no other verb is no clause of its own: `Er war müde, sehr
 * überrascht`, `mit einem Messer bewaffnet`, `Zutritt verboten`.
 */
const standsAsVerb = (s: Sentence, word: Word): boolean => {
  const { clauseConjunctions, infinitiveMarkers } = s.language.context;
  const { after } = word;
  // `zu kompliziert` is "too".
  if (word.before?.isOneOf(infinitiveMarkers)) return false;
  const before = word.wordsBefore.toReversed();
  if (before[0]?.isOneOf(clauseConjunctions)) before.shift();
  // `Überrascht dich das?`, not `überrascht von mir`.
  if (before.length === 0) return after !== undefined && isSubject(after);
  // `Das Buch interessiert mich`, not `total überrascht von mir`.
  if (!word.endsPart(keysOf(clauseConjunctions))) {
    return before.some(isSubject) || after?.firstPos !== "ADP";
  }
  return endsItsClause(s, word, before);
};

/** `standsAsVerb` for the last word of a clause, after the words `before`. */
const endsItsClause = (
  s: Sentence,
  { next }: Word,
  before: readonly Word[],
): boolean => {
  const { clauseConjunctions, nounOrVerb } = s.language.context;
  // `dass mich das interessiert`, `auch wenn es überrascht`; not `Käse und
  // Brot`.
  const isJoining = (one: Word) =>
    (one.firstPos === "SCONJ" || one.firstPos === "CCONJ") &&
    !one.isOneOf(clauseConjunctions);
  const joins = before.findIndex(isJoining);
  if (joins >= 0) return before.slice(joins + 1).some(isSubject);
  // `Mein Vater erwartet, dass …`, not `Das Gesicht verzerrt, rannte er`; after
  // a noun only before such a word, not in `Geld verloren, nichts verloren`.
  const opening = before[0]!;
  if (
    opening.opensSentence &&
    isSubject(opening) &&
    next?.opensSentence === false &&
    next.opensClause &&
    (opening.firstPos === "NOUN"
      ? isJoining(next)
      : next.firstPos !== "VERB" && next.firstPos !== "AUX")
  ) {
    return true;
  }
  const isPronoun = (one: Word) => one.canBe("PRON");
  const isSubjectPronoun = opening.isOneOf(nounOrVerb?.subjects ?? []);
  // `die überlebt`, `es interessiert`, not `etwas überrascht`.
  if (before.length === 1) {
    return (
      isSubjectPronoun ||
      (opening.firstPos === "DET" && isPronoun(opening)) ||
      (opening.opensSentence && opening.canBe("PRON", "PROPN"))
    );
  }
  // `ich total überrascht`.
  if (isSubjectPronoun) return false;
  // A clause that a pronoun or a question word joins: `was Tom interessiert`,
  // `mit dem man verreist`, `die nur mich interessiert`; not `mein Bruder
  // verheiratet`, `in ihn verliebt`.
  const [link, then] = opening.firstPos === "ADP" ? before.slice(1) : before;
  if (link === undefined || then === undefined) return false;
  switch (link.firstPos) {
    case "PRON":
      return true;
    case "DET":
      return (
        isPronoun(link) && !["NOUN", "ADJ", undefined].includes(then.firstPos)
      );
    case "ADV":
      return ["PRON", "DET", "PROPN"].includes(then.firstPos ?? "PROPN");
    default:
      return false;
  }
};

/**
 * The word's own entries with the verb it is a participle of first, before
 * the adjective spelled alike, where the clause makes a tense with it
 * (`context.participle`): `hast du das gelernt?` opens on `lernen`, not on
 * `gelernt` "skilled". It ends the clause, or that verb comes after it (`dass
 * ich es gelernt habe`); elsewhere the adjective is as likely (`er hat mich
 * verrückt gemacht`). A verb it is only the participle of comes after one it is
 * another form of where the clause has no auxiliary: `das gehört mir`. So does
 * the adjective where the word is the only verb its clause has and stands as
 * one: `das interessiert mich` is no "interested".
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
    clickedIs(s, (word) => isOnlyVerb(s, word) && standsAsVerb(s, word))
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
