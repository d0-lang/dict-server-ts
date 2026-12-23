import { withoutVowelPoints } from "@dict/core/lookupKey";
import type { UdPos } from "@dict/core/schema";
import { Effect, Stream } from "effect";
import { ImportError } from "../errors.ts";
import { lookupKey } from "@dict/core/lookupKey";
import { openInput } from "./input.ts";

/**
 * Camel Morph MSA v1.0 (https://github.com/CAMeL-Lab/camel_morph), the
 * morphology of Modern Standard Arabic by the CAMeL Lab of New York
 * University Abu Dhabi, CC BY 4.0: words with their vowels, short English
 * equivalents, every form, and how common each word is in annotated text
 * (`lex_logprob`). The database is lines of `key <TAB> class <TAB>
 * features`: prefixes, stems and suffixes, and the pairs of classes that go
 * together. A word's forms are its stems with each prefix and suffix that
 * goes with them; those with another word written on (`و` "and", `ه` "his")
 * are left out, since lookups split them (`attached`).
 *
 * What the import takes of it: the words Wiktionary has no entry for, the
 * forms it lacks of those it has, and how common a word is (`addCamelMorph`).
 */
export type CamelWord = {
  /** With its vowels, as Wiktionary writes a headword (`كَتَبَ`, `قَاضٍ`). */
  readonly lemma: string;
  readonly pos: UdPos;
  readonly sourcePos: string;
  /** A preposition, pronoun, conjunction or particle: only its `logShare` is read, for the grammar file's line. */
  readonly grammar?: true;
  /** English equivalents, in the alphabet's order: the database has no other. */
  readonly equivalents: ReadonlyArray<string>;
  /** Normalized (`lookupKey`) forms, the lemma's own included. */
  readonly forms: ReadonlyArray<string>;
  /** The natural logarithm of its share of the words of a text; none if it was never seen in one. */
  readonly logShare?: number;
};

/** The page every entry from it credits: the database has no page of its own per word. */
export const CAMEL_MORPH_PAGE = "https://github.com/CAMeL-Lab/camel_morph";

/** The parts of speech read, by the database's; any other (`prep`, `pron_dem`) is a grammar word. */
const POS: Readonly<Record<string, readonly [UdPos, string]>> = {
  noun: ["NOUN", "noun"],
  noun_quant: ["NOUN", "noun"],
  noun_num: ["NUM", "num"],
  noun_prop: ["PROPN", "name"],
  adj: ["ADJ", "adj"],
  adj_comp: ["ADJ", "adj"],
  adj_num: ["ADJ", "adj"],
  adv: ["ADV", "adv"],
  verb: ["VERB", "verb"],
  interj: ["INTJ", "intj"],
};
const NO_WORD = new Set(["punc", "digit", "latin", "abbrev"]);

type Affix = { readonly diac: string; readonly class: string };
type Stem = Affix & { readonly key: string };
type Lexeme = {
  readonly lex: string;
  readonly pos: string;
  readonly glosses: Set<string>;
  readonly stems: Array<Stem>;
  logShare: number;
};

const feature = (features: string, name: string): string | undefined => {
  const at = features.startsWith(`${name}:`)
    ? 0
    : features.indexOf(` ${name}:`) + 1;
  if (at === 0 && !features.startsWith(`${name}:`)) return undefined;
  const from = at + name.length + 1;
  const end = features.indexOf(" ", from);
  return end === -1 ? features.slice(from) : features.slice(from, end);
};

const NONE = new Set([undefined, "0", "na"]);
const CLITICS = ["prc3", "prc2", "prc1.5", "prc1", "enc0", "enc1", "enc2"];
/** Whether another word is written on: a conjunction, preposition or pronoun; the article is not one. */
const hasClitic = (features: string): boolean =>
  CLITICS.some((name) => !NONE.has(feature(features, name))) ||
  ![undefined, "0", "na", "Al_det"].includes(feature(features, "prc0"));

/** The parts' vowelled spelling as Arabic writes it: no joining marks, a plain alef for alef wasla. */
const joined = (diac: string): string =>
  diac.replace(/[#ـ_+]/gu, "").replace(/ٱ/gu, "ا");

const FATHA = "\u064E";
const KASRA = "\u0650";
const SHADDA = "\u0651";

/**
 * The headword as Wiktionary writes it, from the database's `lex`: a verb
 * without the note of its present vowel (`كَتَب-ُ`) and with the ending its
 * past has (`كَتَبَ`), a noun or adjective in `ـِي` as its indefinite (`قَاضٍ`).
 */
const headword = (lex: string, pos: string): string => {
  const word = joined(lex.replace(/-.*$/u, "").replace(/_\d+$/u, ""))
    .normalize("NFC")
    .replace(/^(ا)(?![\u064E\u064F\u0650])/u, "$1");
  if (pos === "verb") {
    return /[اى]$/u.test(word) || word.endsWith(FATHA) ? word : word + FATHA;
  }
  if (pos === "noun_prop") return word;
  return word.endsWith(`${KASRA}ي`) && lookupKey(word).length > 3
    ? `${word.slice(0, -2)}\u064D`
    : word;
};

/** `be_confirmed` is "be confirmed". */
const equivalentsOf = (gloss: string): ReadonlyArray<string> =>
  gloss
    .split(/;(?![^(]*\))/u)
    .map((part) =>
      part
        .replaceAll("_", " ")
        .replace(/\s*\[[^\]]*\]/gu, "")
        .trim(),
    )
    .filter((part) => part !== "" && part !== "NO ANALYSIS");

/** Reads the database a line at a time; `words` once every line is in. */
export const makeCamelReader = () => {
  let section = "";
  const prefixes = new Map<string, Array<string>>();
  const suffixes = new Map<string, Array<string>>();
  const pairs = {
    "TABLE AB": new Map<string, Array<string>>(),
    "TABLE BC": new Map<string, Array<string>>(),
    "TABLE AC": new Map<string, Array<string>>(),
  };
  const lexemes = new Map<string, Lexeme>();

  const line = (text: string) => {
    if (text.startsWith("###")) {
      section = text.replaceAll("#", "").trim();
      return;
    }
    if (section === "PREFIXES" || section === "SUFFIXES") {
      const [, group, features] = text.split("\t");
      if (group === undefined || features === undefined) return;
      if (hasClitic(features)) return;
      const to = section === "PREFIXES" ? prefixes : suffixes;
      const diac = joined(feature(features, "diac") ?? "");
      const known = to.get(group);
      if (known === undefined) to.set(group, [diac]);
      else if (!known.includes(diac)) known.push(diac);
      return;
    }
    if (section === "STEMS") {
      const [key, group, features] = text.split("\t");
      if (group === undefined || features === undefined) return;
      const pos = feature(features, "pos")!;
      if (NO_WORD.has(pos) || hasClitic(features)) return;
      const logShare = Number(feature(features, "pos_lex_logprob") ?? -99);
      // Tens of thousands of names from Wikipedia, whose English is only
      // their spelling: those seen in text.
      if (pos === "noun_prop" && logShare <= -99) return;
      const lex = feature(features, "lex")!;
      const id = `${lex}\t${pos}`;
      let lexeme = lexemes.get(id);
      if (lexeme === undefined) {
        lexeme = { lex, pos, glosses: new Set(), stems: [], logShare: -99 };
        lexemes.set(id, lexeme);
      }
      lexeme.logShare = Math.max(lexeme.logShare, logShare);
      for (const part of equivalentsOf(feature(features, "gloss") ?? "")) {
        lexeme.glosses.add(part);
      }
      const diac = joined(feature(features, "diac") ?? "");
      if (
        !lexeme.stems.some((stem) => stem.class === group && stem.diac === diac)
      ) {
        lexeme.stems.push({ key: key!, class: group, diac });
      }
      return;
    }
    const table = pairs[section as keyof typeof pairs];
    if (table === undefined) return;
    const [a, b] = text.split(" ");
    if (a === undefined || b === undefined) return;
    const known = table.get(a);
    if (known === undefined) table.set(a, [b]);
    else known.push(b);
  };

  const words = (): ReadonlyArray<CamelWord> => {
    const prefixesOf = new Map<string, Array<string>>();
    for (const [prefix, stems] of pairs["TABLE AB"]) {
      if (!prefixes.has(prefix)) continue;
      for (const stem of stems) {
        const known = prefixesOf.get(stem);
        if (known === undefined) prefixesOf.set(stem, [prefix]);
        else known.push(prefix);
      }
    }
    // What a stem's class can have around it: each prefix with its suffixes,
    // without their vowels (`ي` and `ون`), once each.
    const around = new Map<string, ReadonlyArray<readonly [string, string]>>();
    const aroundOf = (group: string) => {
      let known = around.get(group);
      if (known !== undefined) return known;
      const suffixesOf = pairs["TABLE BC"].get(group) ?? [];
      const seen = new Map<string, readonly [string, string]>();
      for (const prefix of prefixesOf.get(group) ?? []) {
        const goes = new Set(pairs["TABLE AC"].get(prefix));
        for (const suffix of suffixesOf) {
          if (!goes.has(suffix)) continue;
          for (const a of prefixes.get(prefix)!) {
            for (const c of suffixes.get(suffix) ?? []) {
              const pair = [
                withoutVowelPoints(a),
                withoutVowelPoints(c),
              ] as const;
              seen.set(pair.join("\t"), pair);
            }
          }
        }
      }
      known = [...seen.values()];
      around.set(group, known);
      return known;
    };
    return lexemes
      .values()
      .toArray()
      .flatMap(({ lex, pos, glosses, stems, logShare }): Array<CamelWord> => {
        if (glosses.size === 0) return [];
        const lemma = headword(lex, pos);
        const forms = new Set<string>([lookupKey(lemma)]);
        for (const stem of stems) {
          const middle = withoutVowelPoints(stem.diac);
          for (const [before, after] of aroundOf(stem.class)) {
            forms.add(lookupKey(before + middle + after));
          }
        }
        const known = POS[pos];
        return [
          {
            lemma,
            pos: known?.[0] ?? "X",
            sourcePos: known?.[1] ?? "particle",
            ...(known === undefined ? { grammar: true } : {}),
            equivalents: [...glosses],
            forms: [...forms],
            ...(logShare > -99 ? { logShare } : {}),
          },
        ];
      });
  };
  return { line, words };
};

/** The words of the database in `input` (plain or .gz, local or a URL). */
export const readCamelMorph = (input: string) =>
  Effect.gen(function* () {
    const reader = makeCamelReader();
    yield* openInput(input).pipe(
      Stream.decodeText(),
      Stream.splitLines,
      Stream.runForEach((line) => Effect.sync(() => reader.line(line))),
    );
    const words = reader.words();
    if (words.length === 0) {
      return yield* Effect.fail(
        new ImportError({
          message: `${input} is no Camel Morph database (no stem with a meaning)`,
        }),
      );
    }
    return words;
  });

/**
 * What tells two words spelled alike without vowels apart, each source's own
 * habits aside: the letters with their vowels, less a vowel the next letter
 * says again (`كِير`, `كير`), the sukun, the hamza-less alef's vowel and
 * the last letter's.
 */
export const vowelKey = (word: string): string =>
  word
    .normalize("NFC")
    .replace(/\u064E?\u0670/gu, "")
    .replace(/[\u0640\u0652]/gu, "")
    .replace(/ٱ/gu, "ا")
    .replace(new RegExp(`([\\u064B-\\u0650])${SHADDA}`, "gu"), `${SHADDA}$1`)
    // مُسْتَشْفًى and مُسْتَشْفَى, without its case ending, are one word.
    .replace(/\u064B(?=ى$)/u, "")
    .replace(new RegExp(`${FATHA}(?=[اةى])`, "gu"), "")
    .replace(/\u064F(?=و(?![\u064B-\u0651]))/gu, "")
    .replace(/\u0650(?=ي(?![\u064B-\u0651]))/gu, "")
    .replace(/^ا[\u064E\u064F\u0650]/u, "ا")
    .replace(/[\u064B-\u0650]+$/u, "")
    .replace(/(?<=...)ي$/u, "");
