import { lookupKey } from "./lookupKey.ts";

/** What a word may be: one of the words, as keys, a form of one of the verbs, or of a tag. */
export type AnyOf = {
  readonly words: ReadonlySet<string>;
  readonly lemmas: ReadonlySet<string>;
  readonly tags: ReadonlyArray<string>;
};

/** Named lists of words and tags, which a pattern names with `$`. */
export type Sets = Readonly<Record<string, ReadonlyArray<string>>>;

const TAG = /^(?:\p{Lu}{3,}|X)(?::\p{L}+-?)*$/u;

/** A pattern's words, with its `$sets` spelled out: `ich|du|$modal`. */
export const spelledOut = (text: string, sets: Sets): ReadonlyArray<string> =>
  text.split("|").flatMap((one) => {
    if (!one.startsWith("$")) return [one];
    const set = sets[one.slice(1)];
    if (set === undefined) throw new Error(`there is no set ${one}`);
    return set;
  });

/** What `text`, a part of `pattern`, may be: `aller*`, `[$dat]`, `ADJ|ADV`. Throws when it names nothing. */
export const anyOf = (pattern: string, text: string, sets: Sets): AnyOf => {
  if (text.includes("!") || text.split("|").includes("")) {
    throw new Error(`${pattern}: nothing is named, or ! stands twice`);
  }
  const all = spelledOut(text, sets);
  const isTag = (one: string) => TAG.test(one);
  const isVerb = (one: string) => one.endsWith("*");
  return {
    words: new Set(
      all.filter((one) => !isTag(one) && !isVerb(one)).map(lookupKey),
    ),
    lemmas: new Set(all.filter(isVerb).map((one) => one.slice(0, -1))),
    tags: all.filter(isTag),
  };
};
