import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { ConstructionEntry } from "@dict/core/constructions";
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
 *
 * A preposition that means something else with another case has a line for
 * each, and a sentence shows the one its noun's case says first:
 *
 *     в	ADP	in, at: in the house (в доме)	+prep
 *     в	ADP	to, into: to Moscow (в Москву)	+acc
 *
 * After `=`, a label with no case: what `formGrammar.tagged` gives other
 * words' forms.
 *
 *     мои	DET	my: my friends (мои друзья)	=plural
 *
 * A word Wiktionary has no page for, `like` one it has of the same part of
 * speech: the line gets that word's forms and their labels, with its own
 * beginning in place of what the two don't share (`пропав` from `пав`,
 * `розсмішу` from `грішу`). A form in brackets says which of two words spelled
 * alike, and the fifth column a verb's own aspect, `perf` or `imp`.
 *
 *     пропа́сти	VERB	to disappear	like па́сти (пав)	perf
 */

/** The word a line's forms are spelled like (`like па́сти (пав)`). */
export type LikeWord = {
  readonly lemma: string;
  /** A form that word has, to tell it from another spelled alike. */
  readonly form?: string;
  readonly aspect?: "Perf" | "Imp";
};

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
  readonly like?: LikeWord;
};

/** Fewest letters a word and the one it is `like` end in: `-ка`. */
const MIN_SHARED = 2;

/** The letters two words end in alike. */
export const sharedEnding = (a: string, b: string): string => {
  let shared = 0;
  while (
    shared < Math.min(a.length, b.length) &&
    a.at(-1 - shared) === b.at(-1 - shared)
  ) {
    shared++;
  }
  return shared === 0 ? "" : a.slice(-shared);
};

const LIKE = /^like ([^()]+?)(?: \(([^()]+)\))?$/u;
const ASPECTS = { perf: "Perf", imp: "Imp" } as const;

/** The fourth and fifth columns of a word inflected `like` another. */
const parseLike = (
  word: string,
  grammar: string,
  tags: string,
  where: string,
): LikeWord | undefined => {
  const like = LIKE.exec(grammar.trim());
  if (like === null) return undefined;
  const [, lemma = "", form] = like;
  if (sharedEnding(lookupKey(word), lookupKey(lemma)).length < MIN_SHARED) {
    throw new Error(`${where}: ${word} doesn't end like ${lemma}`);
  }
  const aspect = tags.trim();
  if (aspect !== "" && !(aspect in ASPECTS)) {
    throw new Error(`${where}: unknown aspect ${aspect}`);
  }
  return {
    lemma: cleanWord(lemma),
    ...(form === undefined ? {} : { form: cleanWord(form) }),
    ...(aspect === ""
      ? {}
      : { aspect: ASPECTS[aspect as keyof typeof ASPECTS] }),
  };
};

/** The fourth and fifth columns as readings: `я: dat, prep`, `+gen`, `=plural`. */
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
    if (of === "" || cases.some((part) => /^[+=]?$/u.test(part))) {
      throw new Error(`${where}: empty grammar`);
    }
    return cases.map((part) => {
      if (part.startsWith("=")) return { label: part.slice(1), tags: [] };
      return {
        ...(of === undefined ? {} : { of: cleanWord(of) }),
        ...(part.startsWith("+") ? { takes: part.slice(1) } : { case: part }),
        tags: extra,
      };
    });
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
  /** The words listed so far, each with the cases its lines take (`+acc`). */
  const seen = new Map<string, ReadonlyArray<string>>();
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
    const like = parseLike(word, grammar, tags, where);
    const readings =
      grammar.trim() === "" || like !== undefined
        ? []
        : parseReadingColumns(grammar, tags, where);
    const [lemma = "", ...forms] = word.split("/").map(cleanWord);
    if (lemma === "" || forms.includes("")) {
      throw new Error(`${where}: empty word`);
    }
    const adds = posColumn.endsWith("+");
    const pos = adds ? posColumn.slice(0, -1) : posColumn;
    if (like !== undefined && GRAMMAR_POS.has(pos as UdPos)) {
      throw new Error(`${where}: a grammar word is like no other`);
    }
    if (adds && like !== undefined) {
      throw new Error(`${where}: a + line has its entry's forms`);
    }
    if (adds && readings.length > 0) {
      throw new Error(`${where}: a + line takes no grammar`);
    }
    if (!POS.has(pos))
      throw new Error(`${where}: unknown part of speech ${pos}`);
    const key = `${lemma}\u0000${pos}`;
    const takes = readings.flatMap((r) =>
      r.takes === undefined ? [] : r.takes,
    );
    const before = seen.get(key);
    const otherCase =
      before !== undefined &&
      before.length > 0 &&
      takes.length > 0 &&
      !takes.some((kase) => before.includes(kase));
    if (before !== undefined && !otherCase) {
      throw new Error(`${where}: ${lemma} ${pos} is listed twice`);
    }
    seen.set(key, [...(before ?? []), ...takes]);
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
        ...(like === undefined ? {} : { like }),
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

/** What a line may say after its examples: `you can: can you come? (ты можешь прийти?); a form of мочь`. */
const AFTER_EXAMPLES = /(?<=\))(; [^():]+)$/u;

/** Whether `text` has one of `words` in it: itself, in a longer word (`zrobiłbym` has `bym`), or in another form (`gewählt`, `gewählte`). */
const hasWord = (text: string, words: ReadonlyArray<string>): boolean =>
  wordsOf(text).some((given) =>
    words.some(
      (word) =>
        given === word ||
        (word.length > 2 && (given.startsWith(word) || given.endsWith(word))) ||
        (word.length > 3 && given.startsWith(word.slice(0, 4))),
    ),
  );

const wordsOf = (text: string): ReadonlyArray<string> =>
  lookupKey(text).match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];

type IsExample = (text: string) => boolean;

/**
 * An example has the line's word, or is in another script than its English; a
 * note (`it (neuter)`) is neither.
 */
const isExampleOf = ({ lemma, forms = [] }: GrammarEntry): IsExample => {
  const words = [lemma, ...forms].flatMap(wordsOf);
  return (text) =>
    /[^\p{Script=Latin}\P{L}]/u.test(text) || hasWord(text, words);
};

/** `at home (집에), on Monday (월요일에)` as examples: the English, then the phrase in brackets. */
const translatedExamples = (
  rest: string,
  isExample: IsExample,
): ReadonlyArray<SenseExample> => {
  if (!EXAMPLES.test(rest)) return [];
  const examples = [...rest.matchAll(EXAMPLE)].map(([, english, text]) => ({
    text: text!,
    translation: english!,
  }));
  return examples.some(({ text }) => isExample(text)) ? examples : [];
};

/**
 * `the man who called, my sister, who lives in Spain` as examples, in a
 * dictionary of a language in itself: each has the word, so a part without it
 * belongs to the next, or at the end to the one before. What is in brackets
 * after one says it in other words: `John's here (John is here)`.
 */
const plainExamples = (
  rest: string,
  isExample: IsExample,
): ReadonlyArray<SenseExample> => {
  const texts: Array<string> = [];
  let waiting = "";
  for (const part of rest.split(/, (?![^(]*\))/u)) {
    waiting = waiting === "" ? part : `${waiting}, ${part}`;
    if (!isExample(part)) continue;
    texts.push(waiting);
    waiting = "";
  }
  if (texts.length === 0) return [];
  if (waiting !== "") texts.push(`${texts.pop()}, ${waiting}`);
  return texts.map((given) => {
    const [, text, translation] = /^(.+?)(?: \(([^()]+)\))?$/u.exec(given)!;
    return translation === undefined
      ? { text: text! }
      : { text: text!, translation };
  });
};

/** A sense's text without the examples it ends with, after its last colon, and those. */
const lineExamples = (
  line: string,
  isExample: IsExample,
  ownLanguage: boolean,
): { readonly sense: string; readonly examples: Array<SenseExample> } => {
  const read = ownLanguage ? plainExamples : translatedExamples;
  const after = AFTER_EXAMPLES.exec(line)?.[1] ?? "";
  const sense = line.slice(0, line.length - after.length);
  for (
    let at = sense.lastIndexOf(": ");
    at > 0;
    at = sense.lastIndexOf(": ", at - 1)
  ) {
    const examples = read(sense.slice(at + 2), isExample);
    if (examples.length > 0) {
      return {
        sense: sense.slice(0, at) + after,
        examples: examples.slice(0, MAX_EXAMPLES),
      };
    }
  }
  return { sense: line, examples: [] };
};

/**
 * The entries with each sense's examples taken out of its text
 * (`Pair.grammarExamples`): `if: a condition: if it rains (비가 오면)` is `if: a
 * condition`, with the example `비가 오면` "if it rains". `ownLanguage`: the
 * senses are in the language itself, so the examples have no translation.
 */
export const withLineExamples = (
  entries: ReadonlyArray<GrammarEntry>,
  ownLanguage = false,
): ReadonlyArray<GrammarEntry> =>
  entries.map((entry) => {
    const isExample = isExampleOf(entry);
    const split = entry.senses.map((sense) =>
      lineExamples(sense, isExample, ownLanguage),
    );
    return split.some(({ examples }) => examples.length > 0)
      ? {
          ...entry,
          senses: split.map(({ sense }) => sense),
          examples: split.map(({ examples }) => examples),
        }
      : entry;
  });

/**
 * A `[[pattern]]` or `[[verbForm]]` card the same way: its glosses are written
 * as grammar lines are, but have no notes in brackets, and its verb is there in
 * any form (`être` in `c'est vendu partout`).
 */
export const withCardExamples = (
  card: ConstructionEntry,
  ownLanguage = false,
): ConstructionEntry => ({
  ...card,
  senses: card.senses.map((given) => {
    const { sense, examples } = lineExamples(
      given.glosses[0]!,
      () => true,
      ownLanguage,
    );
    return examples.length === 0 ? given : { glosses: [sense], examples };
  }),
});
