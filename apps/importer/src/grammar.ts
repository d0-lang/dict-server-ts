import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { LANGUAGES_DIR } from "@dict/core/language";
import type { Reading } from "@dict/core/formGrammar";
import { cleanWord, lookupKey } from "@dict/core/lookupKey";
import { type SenseExample, UD_POS, type UdPos } from "@dict/core/schema";

/**
 * Hand-written entries for a language's grammar words (articles, pronouns,
 * contractions), in `languages/<lang>/grammar.tsv` at the repo root. Wiktionary describes these poorly
 * for a reader: `des` only redirects to `der`, defined as "nominative masculine
 * singular definite article", and Polish `mi` to `ja` "I". Here each form says
 * what it means.
 *
 * One line per word as written and part of speech, tab-separated:
 *
 *     des	DET	of the (masculine or neuter, genitive)
 *
 * Senses are separated by ` | `. `#` starts a comment line. Case matters:
 * `Sie` and `sie` are different lines. A sense may end with `→` and words it
 * points at as `see` (`なかった`, "past of ない" → `ない`; `という` → `言う`),
 * which the client looks up when the sense is clicked. A word without an
 * entry, in the file or the dictionary, is dropped (`resolveSee`).
 * A word may have other spellings after a `/`, which find its line
 * (`ようとする/うとする`: `行こうとする` has no `よう`).
 *
 * A `+` after the part of speech adds the line's senses to Wiktionary's entry
 * of the word instead of replacing it, before the senses it has:
 *
 *     spēle	NOUN+	game
 *
 * The entry keeps its forms, pronunciations and labels. Where Wiktionary has
 * no such entry, the line is an entry of its own, as without the `+`.
 * A grammar word can't have both a `+` line and a plain one (`un PRON+`, `un
 * DET`): the plain line replaces all its grammar-word entries.
 *
 * In a language with `formGrammar`, a fourth column may say what the word is
 * in the grammar, by the case labels of `formGrammar.cases`: a pronoun's
 * cases, after the person pronoun it is a form of (`я: dat, prep` for `мне`;
 * `они: dat; он: ins` for `им`), or a preposition's, each after `+` (`+acc,
 * +prep` for `в`). A fifth column gives tags for all of them (`after-prep`
 * for `него`, used only after a preposition).
 *
 *     мне	PRON	me, to me: give me (дай мне)	я: dat, prep
 *     него	PRON	him: его after a preposition	он: gen, acc	after-prep
 */

export type GrammarEntry = {
  readonly lemma: string;
  readonly pos: UdPos;
  readonly senses: ReadonlyArray<string>;
  /** The senses go on Wiktionary's entry of the word (`NOUN+`). */
  readonly adds?: true;
  /** Other spellings that find the line (`うとする` for `ようとする`). */
  readonly forms?: ReadonlyArray<string>;
  /** Each sense's `see` words, by the sense's index, when any has some. */
  readonly see?: ReadonlyArray<ReadonlyArray<string>>;
  /** Each sense's examples, by the sense's index, where they are kept apart (`withLineExamples`). */
  readonly examples?: ReadonlyArray<ReadonlyArray<SenseExample>>;
  /** What the word is in the grammar (the fourth and fifth columns). */
  readonly readings?: ReadonlyArray<Reading>;
};

/** The fourth and fifth columns as readings: `я: dat, prep`, `+gen`. */
const parseReadingColumns = (
  grammar: string,
  tags: string,
  where: string,
): ReadonlyArray<Reading> => {
  const extra = tags.split(" ").filter((tag) => tag !== "");
  return grammar.split(";").flatMap((group) => {
    const colon = group.indexOf(":");
    const of = colon < 0 ? undefined : group.slice(0, colon).trim();
    const cases = (colon < 0 ? group : group.slice(colon + 1))
      .split(",")
      .map((part) => part.trim());
    if (of === "" || cases.some((part) => part === "" || part === "+")) {
      throw new Error(`${where}: empty grammar`);
    }
    return cases.map((part) => ({
      ...(of === undefined ? {} : { of: cleanWord(of) }),
      ...(part.startsWith("+") ? { takes: part.slice(1) } : { case: part }),
      tags: extra,
    }));
  });
};

/**
 * Parts of speech the file owns for the words it lists: Wiktionary's entries
 * with these are dropped for those words, so `ihr` no longer reaches `sein`
 * through the possessive table. Nouns, verbs and other content words stay
 * (`sein` the verb, `je` "eats"), unless the file lists the word with that
 * part of speech too: then its line replaces Wiktionary's (`здесь ADV`, for a
 * sense Wiktionary lacks). `X` lines, such as endings, only add.
 */
export const GRAMMAR_POS: ReadonlySet<UdPos> = new Set([
  "DET",
  "PRON",
  "ADP",
  "CCONJ",
  "SCONJ",
  "PART",
  "AUX",
]);

const POS: ReadonlySet<string> = new Set(UD_POS);

export const parseGrammarFile = (
  text: string,
  file: string,
): ReadonlyArray<GrammarEntry> => {
  const seen = new Set<string>();
  const entries = text.split("\n").flatMap((raw, i) => {
    const line = raw.trimEnd();
    if (line.trim() === "" || line.trimStart().startsWith("#")) return [];
    const where = `${file}:${i + 1}`;
    const columns = line.split("\t");
    if (columns.length < 3 || columns.length > 5) {
      throw new Error(`${where}: expected 3 to 5 tab-separated columns`);
    }
    const [word, posColumn, meanings, grammar = "", tags = ""] = columns as [
      string,
      string,
      string,
      string?,
      string?,
    ];
    if (grammar.trim() === "" && tags.trim() !== "") {
      throw new Error(`${where}: tags without grammar`);
    }
    const readings =
      grammar.trim() === "" ? [] : parseReadingColumns(grammar, tags, where);
    const [lemma = "", ...forms] = word.split("/").map(cleanWord);
    if (lemma === "" || forms.includes("")) {
      throw new Error(`${where}: empty word`);
    }
    const adds = posColumn.endsWith("+");
    const pos = adds ? posColumn.slice(0, -1) : posColumn;
    if (adds && readings.length > 0) {
      throw new Error(`${where}: a + line takes no grammar`);
    }
    if (!POS.has(pos))
      throw new Error(`${where}: unknown part of speech ${pos}`);
    const key = `${lemma}\u0000${pos}`;
    if (seen.has(key))
      throw new Error(`${where}: ${lemma} ${pos} is listed twice`);
    seen.add(key);
    const parts = meanings.split(" | ").map((s) => {
      const [sense = "", targets] = s.split("→");
      return {
        sense: sense.trim(),
        see:
          targets === undefined
            ? []
            : targets.split(",").map((target) => cleanWord(target)),
      };
    });
    if (parts.some(({ sense, see }) => sense === "" || see.includes(""))) {
      throw new Error(`${where}: empty sense`);
    }
    const senses = parts.map(({ sense }) => sense);
    const see = parts.map(({ see }) => see);
    return [
      {
        lemma,
        pos: pos as UdPos,
        senses,
        ...(adds ? { adds } : {}),
        ...(forms.length > 0 ? { forms } : {}),
        ...(see.some((words) => words.length > 0) ? { see } : {}),
        ...(readings.length > 0 ? { readings } : {}),
      },
    ];
  });
  const spellings = ({ lemma, forms = [] }: GrammarEntry) =>
    [lemma, ...forms].map(lookupKey);
  // Each spelling a plain line replaces, alone and with its part of speech.
  const replaced = new Set(
    entries
      .filter(({ adds, pos }) => adds === undefined && pos !== "X")
      .flatMap((entry) =>
        spellings(entry).flatMap((word) => [word, `${word}\t${entry.pos}`]),
      ),
  );
  for (const entry of entries) {
    if (entry.adds === undefined) continue;
    const taken = GRAMMAR_POS.has(entry.pos) ? "" : `\t${entry.pos}`;
    if (spellings(entry).some((word) => replaced.has(word + taken))) {
      throw new Error(
        `${file}: ${entry.lemma} ${entry.pos}+ adds to an entry the word's other line replaces`,
      );
    }
  }
  return entries;
};

/** The grammar entries of a language; none when it has no file. */
export const loadGrammar = (
  lang: string,
  dir = LANGUAGES_DIR,
): ReadonlyArray<GrammarEntry> => {
  const file = join(dir, lang, "grammar.tsv");
  return existsSync(file)
    ? parseGrammarFile(
        readFileSync(file, "utf8"),
        `languages/${lang}/grammar.tsv`,
      )
    : [];
};

/** Most examples a sense shows, as the protocol allows. */
const MAX_EXAMPLES = 3;

/** `at home (집에), on Monday (월요일에)`, whole. */
const EXAMPLES = /^(?:[^()]+ \([^()]+\)(?:, |$))+$/u;
const EXAMPLE = /([^()]+) \(([^()]+)\)(?:, |$)/gu;

/** A sense's text without the examples it ends with, and those: after its last colon, each the English and the phrase in brackets, in another script. */
const lineExamples = (
  sense: string,
): { readonly sense: string; readonly examples: Array<SenseExample> } => {
  for (
    let at = sense.lastIndexOf(": ");
    at > 0;
    at = sense.lastIndexOf(": ", at - 1)
  ) {
    const rest = sense.slice(at + 2);
    if (!EXAMPLES.test(rest)) continue;
    const examples = [...rest.matchAll(EXAMPLE)].map(([, english, text]) => ({
      text: text!,
      translation: english!,
    }));
    // `(neuter)` is a note: it has no letter of the language's own script.
    if (!examples.every(({ text }) => /[^\p{Script=Latin}\P{L}]/u.test(text))) {
      continue;
    }
    return {
      sense: sense.slice(0, at),
      examples: examples.slice(0, MAX_EXAMPLES),
    };
  }
  return { sense, examples: [] };
};

/**
 * The entries with each sense's examples taken out of its text
 * (`Pair.grammarExamples`): `if: a condition: if it rains (비가 오면)` is `if: a
 * condition`, with the example `비가 오면` "if it rains".
 */
export const withLineExamples = (
  entries: ReadonlyArray<GrammarEntry>,
): ReadonlyArray<GrammarEntry> =>
  entries.map((entry) => {
    const split = entry.senses.map(lineExamples);
    return split.some(({ examples }) => examples.length > 0)
      ? {
          ...entry,
          senses: split.map(({ sense }) => sense),
          examples: split.map(({ examples }) => examples),
        }
      : entry;
  });
