import type { WiktextractSense } from "../source/wiktextract.ts";
import type { LanguageRules } from "./languages.ts";

/**
 * Which preposition goes with a sense, said after it (`import.prepositionNotes`):
 * "to wait (for) (with auf)", or "(also with nach)" where an object without
 * one does as well. From Wiktionary's `+obj` template, whose text wiktextract
 * takes out of most glosses.
 */

/** `text` cut at each `by` that stands in no brackets. */
const splitOutside = (text: string, by: string): ReadonlyArray<string> => {
  const parts = [""];
  let depth = 0;
  for (const letter of text) {
    if ("<([{".includes(letter)) depth++;
    if (">)]}".includes(letter)) depth--;
    if (letter === by && depth === 0) parts.push("");
    else parts[parts.length - 1] += letter;
  }
  return parts;
};

export type PrepositionNote = {
  readonly prepositions: ReadonlyArray<string>;
  /** The sense is as good without them. */
  readonly optional: boolean;
};

/**
 * A `+obj` text read: what stands with the word, joined by `+`, each its
 * alternatives (`acc<money> + :an(acc)<to someone>`, `acc/:nach(dat)`). A
 * preposition may be left out where another object stands beside it or
 * instead of it. `:zu(inf)` is an infinitive's.
 */
export const parseObjects = (
  text: string,
  known: ReadonlyArray<string>,
): PrepositionNote | undefined => {
  const prepositionOf = (one: string): string | undefined => {
    const [, word, rest] = /^:(\p{L}+)(.*)$/u.exec(one.trim()) ?? [];
    return word === undefined ||
      !known.includes(word) ||
      /^\((?:[^)]*&)?(?:inf|clause|reflexive)/u.test(rest!)
      ? undefined
      : word;
  };
  const objects = splitOutside(text, "+").map((object) =>
    splitOutside(object, "/").map(prepositionOf),
  );
  const prepositions = [
    ...new Set(objects.flat().filter((one) => one !== undefined)),
  ];
  return prepositions.length === 0
    ? undefined
    : {
        prepositions,
        optional: objects.flat().some((one) => one === undefined),
      };
};

const NOTE = / \((also )?with ([\p{L}, ]+)\)$/u;

/** `gloss` without the note, where all it names are prepositions. */
export const withoutPrepositions = (
  { prepositionNotes }: LanguageRules,
  gloss: string,
): string => {
  const named = NOTE.exec(gloss)?.[2]?.split(", ") ?? [];
  return named.length > 0 &&
    named.every((one) => prepositionNotes?.prepositions.includes(one))
    ? gloss.replace(NOTE, "")
    : gloss;
};

/**
 * `gloss` with the note after it, together with one it has. None where the
 * text names the preposition itself (`[with an (+ dative) ‘past someone’]`).
 */
export const withPrepositions = (
  rules: LanguageRules,
  lemma: string,
  gloss: string,
  note: PrepositionNote,
): string => {
  const settings = rules.prepositionNotes;
  if (settings === undefined) return gloss;
  const written = NOTE.exec(gloss);
  const bare = gloss.replace(NOTE, "");
  const named = [...bare.matchAll(/\[with ([^\]]*)\]/gu)].flatMap(([, text]) =>
    text!.split(/[^\p{L}\p{M}]+/u),
  );
  // `sich freuen` has the notes of `freuen`.
  const word = lemma.split(" ").at(-1)!;
  const isOptional = (preposition: string) =>
    [word, `${word} ${preposition}`].some((one) =>
      settings.optional.includes(one),
    );
  const before = written?.[2]?.split(", ") ?? [];
  const added = note.prepositions.filter(
    (one) => !named.includes(one) && !before.includes(one),
  );
  if (added.length === 0) return gloss;
  const all = [...before, ...added];
  const optional =
    written?.[1] !== undefined || note.optional || all.every(isOptional);
  return `${bare} (${optional ? "also " : ""}with ${all.join(", ")})`;
};

/** The note of a sense as Wiktionary gives it. A noun does without one (`die Chance`). */
export const prepositionNote = (
  rules: LanguageRules,
  sense: WiktextractSense,
  pos: string,
): PrepositionNote | undefined => {
  if (rules.prepositionNotes === undefined) return undefined;
  for (const { name, args } of sense.info_templates ?? []) {
    const text = args?.["2"];
    if (name !== "+obj" || typeof text !== "string") continue;
    const note = parseObjects(text, rules.prepositionNotes.prepositions);
    if (note !== undefined) {
      return { ...note, optional: note.optional || pos === "NOUN" };
    }
  }
  return undefined;
};
