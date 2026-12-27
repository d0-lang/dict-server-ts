import { lookupKey } from "@dict/core/lookupKey";
import {
  type LookupEntry,
  type LookupResult,
  weighedEntries,
} from "../common/entries.ts";
import { tokenInfos } from "../common/forms.ts";
import { opensSentence, readByNextWord } from "./nextWord.ts";
import type { Sentence } from "./sentence.ts";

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
  if (rule === undefined || s.clicked.length === 0) return own;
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
  const asks = (i: number) =>
    rule.after.some((word) => lookupKey(word) === s.tokens[i]!.key) &&
    (readByNextWord(s, i) !== undefined ||
      !nextWord.some(({ words }) =>
        words.some((word) => lookupKey(word) === s.tokens[i]!.key),
      ));
  const opens = (i: number) =>
    opensSentence(s, i) || (!s.tokens[i]!.breakBefore && asks(i - 1));
  if (!s.clicked.every(opens)) return own;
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
  // Only within its own segment, so that every segment keeps its positions.
  const positions = [...part].sort((a, b) => a - b);
  const order = [chosen, ...positions.filter((i) => i !== chosen)];
  const moved = [...entries];
  positions.forEach((position, k) => {
    moved[position] = entries[order[k]!]!;
  });
  return { ...own, entries: moved };
};

/**
 * The word's own entries with a verb first, where a clause opens on the word
 * and one of `context.verbOpensBefore` follows: German `Hast du Zeit?` opens
 * on `haben`, not on `die Hast` "haste", whose capital the sentence's first
 * word has too. Only a noun gives way: `Weil ich` stays "because", though
 * `weil` is also a form of `weilen`.
 */
export const orderVerbOpening = (
  s: Sentence,
  own: LookupResult,
): LookupResult => {
  const { verbOpensBefore } = s.language.context;
  const { entries } = own;
  if (
    verbOpensBefore.length === 0 ||
    s.clicked.length === 0 ||
    own.segments !== undefined ||
    !NOMINAL.has(entries[0]?.pos ?? "X")
  ) {
    return own;
  }
  const opens = (i: number) => {
    const next = s.tokens[i + 1];
    return (
      (i === 0 || s.tokens[i]!.breakBefore) &&
      next !== undefined &&
      !next.breakBefore &&
      verbOpensBefore.some((word) => lookupKey(word) === next.key)
    );
  };
  if (!s.clicked.every(opens)) return own;
  const verb = entries.find(({ pos }) => pos === "VERB" || pos === "AUX");
  if (verb === undefined) return own;
  return {
    ...own,
    entries: [verb, ...entries.filter((entry) => entry !== verb)],
  };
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
  const first = (one: LookupEntry): LookupResult => ({
    ...own,
    entries: [one, ...entries.filter((entry) => entry !== one)],
  });
  const info = tokenInfos(s.db);
  const isTenseVerb = (i: number) =>
    [...info(s.tokens[i]!.key).words].some(
      ({ lemma, pos }) =>
        (pos === "VERB" || pos === "AUX") && rule.after.includes(lemma),
    );
  const conjunctions = s.language.context.clauseConjunctions;
  const makesTense = (i: number) => {
    const { clause } = s.tokens[i]!;
    const next = s.tokens[i + 1];
    if (next !== undefined && next.clause === clause) {
      if (isTenseVerb(i + 1)) return true;
      if (!conjunctions.includes(next.key)) return false;
    }
    return s.tokens.some(
      (token, k) => k < i && token.clause === clause && isTenseVerb(k),
    );
  };
  if (s.clicked.every(makesTense)) {
    return verb === undefined ? own : first(verb);
  }
  // No verb of its clause takes a participle.
  const hasAuxiliary = s.clicked.some((i) =>
    s.tokens.some(
      ({ key, clause }, k) =>
        k !== i &&
        clause === s.tokens[i]!.clause &&
        info(key).words.some(({ pos }) => pos === "AUX"),
    ),
  );
  return only !== undefined &&
    only === entries[0] &&
    partly !== undefined &&
    !hasAuxiliary
    ? first(partly)
    : own;
};
