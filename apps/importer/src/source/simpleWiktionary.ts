import { lookupKey } from "@dict/core/lookupKey";
import type { UdPos } from "@dict/core/schema";
import type { GrammarEntry } from "../grammar.ts";
import type { LanguageRules } from "../transform/languages.ts";
import { toUdPos } from "../transform/pos.ts";
import { transformEntry } from "../transform/transform.ts";
import type { SupplementEntry } from "./supplement.ts";
import type { WiktextractEntry, WiktextractSense } from "./wiktextract.ts";

/**
 * The Simple English Wiktionary (`supplements`: `simplewiktionary`; CC BY-SA
 * 4.0), as wiktextract extracts it: common English words defined in plain
 * words ("A cat is a small animal with fur"), with examples. Its lines have
 * wiktextract's shape, but for three things this reads:
 *
 * - labels (`slang`, `old, no longer used`) are only text (`raw_tags`),
 *   given here as wiktextract's tags;
 * - an inflected form has a page of its own whose sense only names the word
 *   ("The plural form of cat; more than one (kind of) cat"), with no
 *   `form-of` tag. Those are left out: Wiktionary's forms reach the word;
 * - names defined only as names ("English is a surname") are left out too:
 *   Wiktionary says as much, and more.
 */

/** The page of a Simple Wiktionary word. */
export const simplePageUrl = (word: string): string =>
  `https://simple.wiktionary.org/wiki/${encodeURIComponent(word.replaceAll(" ", "_"))}`;

/** wiktextract's tag for a label Simple Wiktionary writes otherwise. */
const TAGS: Readonly<Record<string, string>> = {
  "old, no longer used": "obsolete",
  "no longer used": "obsolete",
  old: "dated",
  "internet slang": "slang",
  figurative: "figuratively",
  metaphorical: "figuratively",
  pejorative: "derogatory",
};

/** Tags of senses a reader seldom meets, or meets marked: after the others. */
const MARKED = new Set([
  "slang",
  "vulgar",
  "offensive",
  "derogatory",
  "dated",
  "rare",
  "archaic",
]);

/** A gloss that only names the word it is a form or a spelling of. */
const FORM_GLOSS =
  /^(?:(?:this is )?(?:the |an? )?(?:simple |regular )?(?:plural|singular|present participle|past participle|past tense|past form|simple past|third[- ]person|comparative|superlative|-ing form)\b[^.;:]*\bof\b|(?:.+ is )?an(?:other|\s+(?:alternate|alternative))\s+(?:way (?:of|to) spell|spelling|form)|:?template:)/iu;

/** A name that the gloss says nothing else about. */
const NAME_GLOSS =
  /\bis an? (?:(?:male|female|unisex|common|very|popular|english|and|or|last|family|first)\s+)*(?:given name|surname|name)\b/iu;

/** The gloss without an unopened bracket's rest ("ordinal millionth) The number 1,000,000"). */
const tidy = (gloss: string): string =>
  gloss.replace(/^[^()]*\)\s*/u, "").trim();

/** A sense that says what the word means, as wiktextract writes one; else undefined. */
const readSense = (value: unknown): WiktextractSense | undefined => {
  const sense = value as {
    readonly glosses?: ReadonlyArray<string>;
    readonly raw_tags?: ReadonlyArray<string>;
    readonly tags?: ReadonlyArray<string>;
    readonly examples?: ReadonlyArray<{ readonly text?: string }>;
  };
  const glosses = (sense.glosses ?? []).map(tidy);
  const gloss = glosses.at(-1);
  if (
    gloss === undefined ||
    !/\p{L}/u.test(gloss) ||
    // A stub: ":\n This short section needs someone to add to it."
    gloss.startsWith(":") ||
    FORM_GLOSS.test(gloss) ||
    NAME_GLOSS.test(gloss)
  ) {
    return undefined;
  }
  const tags = [
    ...(sense.tags ?? []),
    ...(sense.raw_tags ?? []).map((label) => {
      const key = label.trim().toLowerCase();
      return TAGS[key] ?? key;
    }),
  ];
  return {
    glosses,
    tags,
    examples: (sense.examples ?? []).flatMap(({ text }) =>
      text === undefined ? [] : [{ text }],
    ),
  };
};

/**
 * One line of the extract as a wiktextract line of English that says what
 * the word means, plain senses before marked ones (`MARKED`), or undefined
 * when it has none.
 */
export const readSimpleLine = (line: string): WiktextractEntry | undefined => {
  let raw: {
    readonly word?: string;
    readonly pos?: string;
    readonly lang_code?: string;
    readonly senses?: ReadonlyArray<unknown>;
  };
  try {
    raw = JSON.parse(line);
  } catch {
    return undefined;
  }
  const { word, pos } = raw;
  if (raw.lang_code !== "en" || word === undefined || pos === undefined) {
    return undefined;
  }
  const senses = (raw.senses ?? []).flatMap((sense) => readSense(sense) ?? []);
  if (senses.length === 0) return undefined;
  const marked = (sense: WiktextractSense) =>
    (sense.tags ?? []).some((tag) => MARKED.has(tag));
  return {
    word,
    pos,
    lang_code: "en",
    senses: [
      ...senses.filter((sense) => !marked(sense)),
      ...senses.filter(marked),
    ],
    page_url: simplePageUrl(word),
  };
};

/**
 * The lines as `supplementSenses` takes them, each through the same steps as
 * a Wiktionary line (`transformEntry`), one item per line.
 */
export const simpleSupplements = (
  rules: LanguageRules,
  lines: ReadonlyArray<WiktextractEntry>,
): ReadonlyArray<SupplementEntry> =>
  lines.flatMap((line): ReadonlyArray<SupplementEntry> => {
    const { entry } = transformEntry(rules, line);
    return entry === undefined
      ? []
      : [
          {
            spellings: [lookupKey(entry.lemma)],
            stems: [],
            entries: [entry],
            before: true,
          },
        ];
  });

/** Parts of speech a word keeps beside its grammar lines (`can` the box). */
const CONTENT_POS: ReadonlySet<UdPos> = new Set(["NOUN", "VERB", "ADJ", "ADV"]);

/**
 * The lines without those about words the grammar file explains: Simple
 * Wiktionary is at its weakest there ("If you have you join something", "A
 * word that has no meaning"). The word's nouns, verbs, adjectives and adverbs
 * stay (`can` "a metal container"), but for the verb of an auxiliary (`have`).
 */
export const withoutGrammarWords = (
  lines: ReadonlyArray<WiktextractEntry>,
  grammar: ReadonlyArray<GrammarEntry>,
): ReadonlyArray<WiktextractEntry> => {
  const listed = new Set(grammar.map((line) => line.lemma));
  const auxiliaries = new Set(
    grammar.filter((line) => line.pos === "AUX").map((line) => line.lemma),
  );
  return lines.filter(({ word, pos }) => {
    const udPos = toUdPos(pos);
    return (
      !listed.has(word) ||
      (CONTENT_POS.has(udPos) && !(udPos === "VERB" && auxiliaries.has(word)))
    );
  });
};

/** A word and part of speech, as `orderPage` compares them. */
const wordKey = (word: string, pos: string): string =>
  `${word}\u0000${toUdPos(pos)}`;

/** The words, each with its part of speech, that the lines define. */
export const simpleWords = (
  lines: ReadonlyArray<WiktextractEntry>,
): ReadonlySet<string> =>
  new Set(lines.map((line) => wordKey(line.word, line.pos)));

/**
 * A Wiktionary page's lines with those Simple Wiktionary defines too first:
 * it has the parts of speech a word is used as (`reveal` the verb), where
 * Wiktionary may open on a rare one (`reveal` "the side of a window
 * opening"). Lookups show a word's entries in the order they are written.
 */
export const orderPage = (
  words: ReadonlySet<string>,
  lines: ReadonlyArray<WiktextractEntry>,
): ReadonlyArray<WiktextractEntry> => {
  const has = (line: WiktextractEntry) =>
    words.has(wordKey(line.word, line.pos));
  return [...lines.filter(has), ...lines.filter((line) => !has(line))];
};
