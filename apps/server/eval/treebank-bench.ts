/**
 * Looks up every word of a Universal Dependencies treebank in its sentence,
 * as the extension sends it, and checks the answer against the lemma and part
 * of speech people annotated. No LLM is involved, so it is the check to run
 * after every change to a language written without its vowels (Arabic), whose
 * words read several ways:
 *
 *   bun apps/server/eval/treebank-bench.ts --lang ar --file data/raw/treebanks/ar_pud-ud-test.conllu
 *
 * For nouns, verbs, adjectives and adverbs, then for grammar words: `any` has
 * an entry at all, `has` has the annotated lemma among them, `first` opens on
 * it, `voweled` opens on it with the same vowels too, `pos` opens on it with
 * the annotated part of speech, a noun and an adjective, a verb and an
 * auxiliary, and the grammar words' own (`like`) each taken as one, since the
 * sources draw those lines differently. Lemmas are compared without the marks each
 * source writes its own way. `--misses <n>` lists the commonest words of each
 * kind of miss. A treebank may be under a non-commercial licence (PADT is):
 * it measures, nothing of it is kept here.
 */
import { Database } from "bun:sqlite";
import { drizzle } from "drizzle-orm/bun-sqlite";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import type { DictionaryDb } from "@dict/core/DictionaryDb";
import { readPairLanguage } from "@dict/core/language";
import { lookupKey } from "@dict/core/lookupKey";
import { schema } from "@dict/core/schema";
import { DATA_DIR } from "../src/config.ts";
import { lookupWord } from "../src/lookup/lookup.ts";

const { values } = parseArgs({
  options: {
    lang: { type: "string", default: "ar" },
    file: { type: "string" },
    misses: { type: "string", default: "0" },
    sentences: { type: "string" },
    alone: { type: "boolean", default: false },
  },
});
if (values.file === undefined)
  throw new Error("Usage: treebank-bench --file <treebank.conllu>");

/** Letters alone, the hamza's seat and alef maqsura aside: how treebanks differ. */
const letters = (word: string) =>
  lookupKey(word)
    .replace(/[أإآ]/gu, "ا")
    .replace(/`/gu, "")
    .replace(/ى/gu, "ي")
    // ماض is ماضي
    .replace(/(?<=..)ي$/u, "");
/** With its vowels, less those a spelling convention adds or drops. */
const voweled = (word: string) =>
  word
    .normalize("NFC")
    // مُسْتَوًى is مُسْتَوَى with its case ending.
    .replace(/\u064B(?=ى$)/u, "\u064E")
    .replace(/[\u0640\u0652\u0670]/gu, "")
    .replace(/آ/gu, "اا")
    .replace(/[أإٱ]/gu, "ا")
    .replace(/ى/gu, "ي")
    .replace(/([\u064B-\u0650])\u0651/gu, "\u0651$1")
    .replace(/\u064E(?=[اة])/gu, "")
    .replace(/[\u064B-\u0651]+$/u, "")
    .replace(/(?<=..)\u0650?ي$/u, "")
    .replace(/^ا[\u064E\u064F\u0650]/u, "ا");

type Token = {
  readonly text: string;
  readonly lemma: string;
  readonly pos: string;
  /** Of a grammar word, what a line for the form itself is spelled (`هذه`, `لها`). */
  readonly own: ReadonlyArray<string>;
};
const CONTENT = new Set(["NOUN", "PROPN", "ADJ", "VERB", "ADV", "NUM"]);
/**
 * The word its clitics are written onto: its first content word, or of a
 * grammar word what is left without a first `و` and a last pronoun.
 */
const hostOf = (parts: ReadonlyArray<ReadonlyArray<string>>) => {
  const content =
    parts.find((p) => CONTENT.has(p[3]!)) ?? parts.find((p) => p[3] === "AUX");
  if (content !== undefined) return content;
  const own = parts.filter((p) => letters(p[1]!).length > 1);
  return own.find((p) => p[3] !== "PRON") ?? own[0] ?? parts[0]!;
};

const sentences: Array<{ text: string; words: Array<Token & { at: number }> }> =
  [];
for (const block of readFileSync(values.file, "utf8").split("\n\n")) {
  const lines = block.split("\n").filter((l) => l !== "" && !l.startsWith("#"));
  if (lines.length === 0) continue;
  const rows = lines.map((l) => l.split("\t"));
  const groups: Array<{ text: string; parts: Array<Array<string>> }> = [];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    if (row[0]!.includes(".")) continue;
    if (row[0]!.includes("-")) {
      const [a, b] = row[0]!.split("-").map(Number) as [number, number];
      groups.push({ text: row[1]!, parts: rows.slice(i + 1, i + 2 + b - a) });
      i += 1 + b - a;
      continue;
    }
    // PUD writes a word's clitics as tokens with no space between them.
    const parts = [row];
    if (values.file.includes("pud")) {
      while (
        parts.at(-1)![9]!.includes("SpaceAfter=No") &&
        parts.at(-1)![3] !== "PUNCT" &&
        rows[i + 1] !== undefined &&
        rows[i + 1]![3] !== "PUNCT"
      )
        parts.push(rows[++i]!);
    }
    groups.push({ text: parts.map((p) => p[1]).join(""), parts });
  }
  let text = "";
  const words = groups.map(({ text: word, parts }) => {
    const at = text.length;
    text += `${word} `;
    const host = hostOf(parts);
    // كانت "was" has a line of its own.
    const own =
      CONTENT.has(host[3]!) && !["كان", "ليس"].includes(letters(host[2]!))
        ? []
        : [
            word,
            word.replace(/^[وف]/u, ""),
            host[1]!,
            word.replace(/^[وف]?س/u, ""),
          ].map(letters);
    return { text: word, lemma: host[2]!, pos: host[3]!, own, at };
  });
  sentences.push({ text: text.trim(), words });
}

const lang = `${values.lang}_en`;
const client = new Database(join(DATA_DIR, `${lang}.sqlite`), {
  readonly: true,
});
const db = drizzle({ client, schema }) as unknown as DictionaryDb;
const language = readPairLanguage(lang);

const tally = new Map<string, Map<string, number>>();
const misses = new Map<string, Map<string, number>>();
const add = (
  to: Map<string, Map<string, number>>,
  group: string,
  key: string,
) => {
  const counts = to.get(group) ?? new Map<string, number>();
  to.set(group, counts.set(key, (counts.get(key) ?? 0) + 1));
};
const GRAMMAR_POS = new Set("ADP AUX CCONJ DET PART PRON SCONJ ADV".split(" "));
const like = (a: string, b: string) =>
  a === b ||
  (["NOUN", "ADJ"].includes(a) && ["NOUN", "ADJ"].includes(b)) ||
  (["AUX", "VERB"].includes(a) && ["AUX", "VERB"].includes(b)) ||
  (GRAMMAR_POS.has(a) && GRAMMAR_POS.has(b));
let ms = 0;
for (const { text, words } of sentences.slice(
  0,
  Number(values.sentences ?? Infinity),
)) {
  // The extension sends no sentence over 500 characters.
  const context = text.length > 500 || values.alone ? undefined : text;
  for (const word of words) {
    if (["PUNCT", "SYM", "X", "PROPN", "NUM"].includes(word.pos)) continue;
    if (!/\p{L}/u.test(word.text)) continue;
    const group = CONTENT.has(word.pos) ? "content" : "grammar";
    const start = performance.now();
    const { entries } = lookupWord(db, language, word.text, context, word.at);
    ms += performance.now() - start;
    // The headword without what follows it in brackets.
    // A phrase the sentence has comes before the word it is clicked by:
    // the word's own entries are what the annotation is of.
    const lemmas = entries
      .map((e) => ({ lemma: e.lemma.replace(/ \(.*$/u, ""), pos: e.pos }))
      .filter((e) => !e.lemma.includes(" "));
    const gold = letters(word.lemma);
    const spelled = lemmas.map((e) =>
      word.own.includes(letters(e.lemma)) ? gold : letters(e.lemma),
    );
    const names = `${word.text}  is ${word.lemma} ${word.pos}`;
    add(tally, group, "all");
    if (lemmas.length === 0) {
      add(misses, `${group} nothing`, names);
      continue;
    }
    add(tally, group, "any");
    if (!spelled.includes(gold)) {
      add(
        misses,
        `${group} other word`,
        `${names}, got ${lemmas[0]!.lemma} ${lemmas[0]!.pos}`,
      );
      continue;
    }
    add(tally, group, "has");
    if (spelled[0] !== gold) {
      add(
        misses,
        `${group} not first`,
        `${names}, got ${lemmas[0]!.lemma} ${lemmas[0]!.pos}`,
      );
      continue;
    }
    add(tally, group, "first");
    if (voweled(lemmas[0]!.lemma) === voweled(word.lemma))
      add(tally, group, "voweled");
    if (like(lemmas[0]!.pos, word.pos)) add(tally, group, "pos");
    else
      add(
        misses,
        `${group} pos`,
        `${names}, got ${lemmas[0]!.lemma} ${lemmas[0]!.pos}`,
      );
  }
}
for (const [group, counts] of tally) {
  const all = counts.get("all")!;
  console.log(
    `${group.padEnd(8)} ${String(all).padStart(6)}  ${[
      "any",
      "has",
      "first",
      "voweled",
      "pos",
    ]
      .map((k) => `${k} ${((100 * (counts.get(k) ?? 0)) / all).toFixed(1)}`)
      .join("  ")}`,
  );
}
const total = [...tally.values()].reduce((s, c) => s + c.get("all")!, 0);
console.log(`${(ms / total).toFixed(2)} ms a lookup`);
for (const [kind, words] of misses) {
  const n = Number(values.misses);
  if (n === 0) break;
  const list = [...words].sort((a, b) => b[1] - a[1]);
  console.log(
    `\n${kind}: ${list.reduce((s, [, c]) => s + c, 0)}\n${list
      .slice(0, n)
      .map(([w, c]) => `  ${c} ${w}`)
      .join("\n")}`,
  );
}
