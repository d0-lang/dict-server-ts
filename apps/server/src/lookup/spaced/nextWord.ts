import type { Language } from "@dict/core/language";
import { lookupKey } from "@dict/core/lookupKey";
import type { LookupEntry, LookupResult } from "../common/entries.ts";
import { ownEntries } from "../word/ownEntries.ts";
import type { Sentence } from "./sentence.ts";

type Rule = Language["context"]["nextWord"][number];

/** A word whose first entries hold one of these may be no verb. */
const NOMINAL: ReadonlySet<LookupEntry["pos"]> = new Set([
  "NOUN",
  "PROPN",
  "ADJ",
]);

/** How many of a word's first entries say what it may be: the ones after are rare. */
const FIRST_ENTRIES = 3;

const includes = (words: ReadonlyArray<string>, key: string): boolean =>
  words.some((word) => lookupKey(word) === key);

/** What ends a sentence, Arabic too. */
const SENTENCE_END = /[.!?؟\n]/u;

/** The word at `i` opens a sentence that ends in a question mark. */
const opensQuestion = (s: Sentence, i: number): boolean => {
  const token = s.tokens[i]!;
  if (i > 0 && !token.breakBefore) return false;
  const end = SENTENCE_END.exec(s.context.slice(token.end))?.[0];
  return end === "?" || end === "؟";
};

const holdsAt = (s: Sentence, rule: Rule, i: number): boolean => {
  let at = i + 1;
  const next = () => {
    const token = s.tokens[at];
    return token === undefined || token.breakBefore ? undefined : token;
  };
  const first = next();
  if (first !== undefined && includes(rule.notBefore, first.key)) return false;
  if (rule.opensQuestion && opensQuestion(s, i)) return true;
  if (first !== undefined && includes(rule.nextWords, first.key)) return true;
  if (rule.next === undefined) return false;
  while (next() !== undefined && includes(rule.skipping, next()!.key)) at++;
  const token = next();
  if (token === undefined) return false;
  if (
    rule.begins.length > 0 &&
    !rule.begins.some((letters) => token.key.startsWith(lookupKey(letters)))
  ) {
    return false;
  }
  const { entries } = ownEntries(
    s.db,
    s.language,
    s.context.slice(token.start, token.end),
  );
  const verb = entries[0]?.pos === "VERB" || entries[0]?.pos === "AUX";
  switch (rule.next) {
    case "verb":
      return verb;
    case "onlyVerb":
      return (
        verb &&
        !entries.slice(0, FIRST_ENTRIES).some((entry) => NOMINAL.has(entry.pos))
      );
    case "notVerb":
      return !verb;
  }
};

/**
 * The word's own entries with the one the next word asks for first
 * (`context.nextWord`): `من يعمل` opens on `مَنْ` "who", `من البيت` on `مِنْ`
 * "from". The rule's word is the clicked one, or what is left of it without
 * the short words written onto it (`ومن`: `و` and `من`). The next word is
 * looked up alone, so a sentence is read once and in no circle. Every
 * occurrence of the word must agree, when the click is ambiguous.
 */
export const orderByNextWord = (
  s: Sentence,
  own: LookupResult,
): LookupResult => {
  const rules = s.language.context.nextWord;
  if (rules.length === 0 || s.clicked.length === 0) return own;
  const { entries, segments } = own;
  const main = segments?.find((part) => part.entries?.includes(0));
  const keys = [lookupKey(s.word), lookupKey(main?.text ?? s.word)];
  const rule = rules.find(
    (one) =>
      keys.some((key) => includes(one.words, key)) &&
      s.clicked.every((i) => holdsAt(s, one, i)),
  );
  if (rule === undefined) return own;
  const chosen = entries.findIndex((entry) => entry.lemma === rule.opens);
  // Only within its own segment, so that every segment keeps its positions.
  const part = main?.entries ?? entries.map((_, i) => i);
  if (chosen <= 0 || !part.includes(chosen)) return own;
  const positions = [...part].sort((a, b) => a - b);
  const order = [chosen, ...positions.filter((i) => i !== chosen)];
  const moved = [...entries];
  positions.forEach((position, k) => {
    moved[position] = entries[order[k]!]!;
  });
  return { ...own, entries: moved };
};
