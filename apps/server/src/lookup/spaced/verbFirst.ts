import { lookupKey } from "@dict/core/lookupKey";
import {
  type LookupEntry,
  type LookupResult,
  weighedEntries,
} from "../common/entries.ts";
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
