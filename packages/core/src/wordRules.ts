import { type AnyOf, anyOf, type Sets, spelledOut } from "./anyOf.ts";
import { UD_POS } from "./schema.ts";

/**
 * How a rule for a word says where the word stands (`context.wordRule`), in
 * the notation of the construction cards: the word itself is bare, the words
 * around it are in parentheses.
 *
 *     zu (VERB:Inf)           `zu gehen`
 *     (wie|als) ihr           `größer als ihr`
 *     , als ($function)       opens a clause: `Als ich klein war`
 *     bitte ,                 ends one
 *     (знаю) …, чи            earlier in the sentence: `не знаю, чи`
 *
 * | Written | Means |
 * |---|---|
 * | `(a\|b)`, `($set)` | one of these words; a set may also hold tags |
 * | `(VERB)`, `(NOUN)`, ... | a word that opens on this part of speech, looked up alone. `VERB` is an auxiliary too. Where nouns have a capital, `NOUN` is a word with one, and no other tag is |
 * | `(VERB:Inf)`, `(VERB:Only)`, `(ADJ:Base)`, `(ADV:Base)` | an infinitive; a verb with no noun, adjective or name among its first entries; one in its dictionary form |
 * | `(ال-)`, `(VERB:ي-)` | a word, or a verb, that starts so |
 * | `(a!b)`, `(!b)`, `(*)` | not this one; any word but this one; any word |
 * | `!b` | no such word here, and maybe none at all |
 * | `,` | the clause starts or ends here, by any punctuation or none left |
 * | `.` | the sentence starts here |
 * | `…`, `…!b`, `…b` | words of the clause, as many as there are; none of them this one; all of them |
 * | `…,` | words of the sentence, commas between them or not |
 * | `?`, `!?` | at the end: the sentence is a question, or none |
 */
export type WordPattern = {
  /** The words it is for, as the file spells them. */
  readonly words: ReadonlyArray<string>;
  /** What stands before the word, the nearest first. */
  readonly before: ReadonlyArray<Beside>;
  /** What stands after it. */
  readonly after: ReadonlyArray<Beside>;
  /** The sentence is a question; or, where false, none. */
  readonly question: boolean | undefined;
};

/** What a word around the clicked one may be; `starts` are the beginnings of words. */
export type Around = Omit<AnyOf, "lemmas"> & {
  readonly starts: ReadonlyArray<string>;
};

export type Beside =
  /** A word: one of `some`, or any, and not one of `not`. */
  | {
      readonly kind: "word";
      readonly some: Around | undefined;
      readonly not: Around | undefined;
    }
  /** Any number of words: only `some`, and none of `not`. */
  | {
      readonly kind: "words";
      readonly some: Around | undefined;
      readonly not: Around | undefined;
      readonly pastCommas: boolean;
    }
  /** Not one of these next. */
  | { readonly kind: "not"; readonly not: Around }
  | { readonly kind: "clause" }
  | { readonly kind: "sentence" };

const FORMS: ReadonlySet<string> = new Set([
  "VERB:Inf",
  "VERB:Only",
  "ADJ:Base",
  "ADV:Base",
]);

/** What a rule may be for: no tag and nothing of the notation. */
const WORD = /^(?!(?:\p{Lu}{3,}|X)$)\p{L}[\p{L}\p{M}'’ʼ-]*$/u;

/** Parts of speech, but `AUX`, which `VERB` covers, with a form or a beginning. */
const isTag = (tag: string): boolean => {
  const [pos, form] = tag.split(":");
  return (
    pos !== "AUX" &&
    UD_POS.some((one) => one === pos) &&
    (form === undefined || form.endsWith("-") || FORMS.has(tag))
  );
};

/** `pattern` as the matcher reads it. Throws when it is not one. */
export const parseWordPattern = (pattern: string, sets: Sets): WordPattern => {
  const fail = (why: string) => new Error(`${pattern}: ${why}`);
  const around = (text: string): Around => {
    const { words, lemmas, tags } = anyOf(pattern, text, sets);
    const wrong = tags.find((tag) => !isTag(tag));
    if (wrong !== undefined) throw fail(`there is no tag ${wrong}`);
    if (lemmas.size > 0) throw fail("a rule names words, not verbs (*)");
    const starts = [...words].filter((word) => word.endsWith("-"));
    return {
      words: words.difference(new Set(starts)),
      starts: starts.map((word) => word.slice(0, -1)),
      tags,
    };
  };
  /** `a|b!c`: some of these, none of those; either may be left out. */
  const someNot = (text: string) => {
    const but = text.indexOf("!");
    const some = but < 0 ? text : text.slice(0, but);
    return {
      some: some === "" ? undefined : around(some),
      not: but < 0 ? undefined : around(text.slice(but + 1)),
    };
  };
  const beside = (text: string): Beside => {
    if (text === ",") return { kind: "clause" };
    if (text === ".") return { kind: "sentence" };
    if (text === "…,") {
      return { kind: "words", pastCommas: true, ...someNot("") };
    }
    if (text.startsWith("…")) {
      return { kind: "words", pastCommas: false, ...someNot(text.slice(1)) };
    }
    if (text.startsWith("!")) {
      return { kind: "not", not: around(text.slice(1)) };
    }
    const inside = /^\((.+)\)$/u.exec(text)?.[1];
    if (inside === "*") return { kind: "word", ...someNot("") };
    if (inside === undefined) throw fail(`${text} is nothing a rule knows`);
    return { kind: "word", ...someNot(inside) };
  };
  const texts = pattern.trim().split(/\s+/u);
  const end = texts.at(-1);
  const question = end === "?" ? true : end === "!?" ? false : undefined;
  if (question !== undefined) texts.pop();
  const isWord = (text: string) => /^[\p{L}$]/u.test(text);
  const at = texts.findIndex(isWord);
  if (at < 0 || texts.findLastIndex(isWord) !== at) {
    throw fail("one word is the rule's own, the others are in parentheses");
  }
  const before = texts.slice(0, at).map(beside).reverse();
  const after = texts.slice(at + 1).map(beside);
  if (
    after.some(({ kind }) => kind === "sentence") ||
    before.slice(0, -1).some(({ kind }) => kind === "sentence")
  ) {
    throw fail("a . only starts a pattern");
  }
  const words = spelledOut(texts[at]!, sets);
  const wrong = words.find((word) => !WORD.test(word));
  if (wrong !== undefined) throw fail(`"${wrong}" is no word`);
  return { words, before, after, question };
};
