/**
 * Checks where a lookup puts the stress (`marked`, `import.markedForms`)
 * against the example sentences of Wiktionary, which editors write with
 * theirs. No LLM is involved:
 *
 *   bun apps/server/eval/marked-bench.ts --lang ru
 *   bun apps/server/eval/marked-bench.ts --lang uk --half 1 --misses 20
 *
 * Every word of two vowels or more, or with `ё`, is looked up without its
 * marks, in its sentence and alone: `marked` is how many get a mark, `right`
 * how many of those have the editor's. `--half` is the half of the sentences
 * to read: tune on 0, report 1. `--misses <n>` lists the commonest wrong
 * marks and the commonest words without one.
 */
import { Database } from "bun:sqlite";
import { drizzle } from "drizzle-orm/bun-sqlite";
import { createReadStream } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { parseArgs } from "node:util";
import type { DictionaryDb } from "@dict/core/DictionaryDb";
import { readPairLanguage } from "@dict/core/language";
import { marksOf } from "@dict/core/marks";
import { schema } from "@dict/core/schema";
import { DATA_DIR } from "../src/config.ts";
import { copyStart } from "../src/lookup/common/tokenize.ts";
import { lookupWord } from "../src/lookup/lookup.ts";

const { values } = parseArgs({
  options: {
    lang: { type: "string" },
    raw: { type: "string", default: "data/raw" },
    half: { type: "string", default: "0" },
    sentences: { type: "string", default: "2500" },
    misses: { type: "string", default: "0" },
  },
});
const { lang } = values;
if (lang === undefined) throw new Error("Usage: marked-bench.ts --lang <lang>");

const ACUTE = "\u0301";
const WORD = /[\p{Script=Cyrillic}\p{M}'’ʼ]+/gu;

/** Without a secondary stress, which `marked` leaves out. */
const primary = (text: string): string =>
  text.normalize("NFD").replaceAll("\u0300", "").normalize("NFC");

/** As texts write it: no stress, and `е` for `ё`. */
const plain = (text: string): string =>
  primary(text)
    .normalize("NFD")
    .replaceAll(ACUTE, "")
    .normalize("NFC")
    .replaceAll("ё", "е")
    .replaceAll("Ё", "Е");

/** The example sentences with stress marks, in an order the same every run. */
const readSentences = async (): Promise<ReadonlyArray<string>> => {
  const found = new Set<string>();
  const input = createReadStream(join(values.raw, `${lang}.jsonl`));
  for await (const line of createInterface({ input })) {
    if (!line.includes('"examples"')) continue;
    const { senses = [] } = JSON.parse(line) as {
      senses?: ReadonlyArray<{ examples?: ReadonlyArray<{ text?: string }> }>;
    };
    for (const { text = "" } of senses.flatMap((s) => s.examples ?? [])) {
      const words = text.split(" ").length;
      if (text.includes(ACUTE) && words >= 3 && text.length < 300) {
        found.add(text);
      }
    }
  }
  return [...found].sort((a, b) => Bun.hash.crc32(a) - Bun.hash.crc32(b));
};

/** Which copy of `word` in `context` starts at `start` (the protocol's `at`), if one does. */
const copyAt = (
  context: string,
  word: string,
  start: number,
): number | undefined => {
  for (let at = 1; ; at++) {
    const found = copyStart(context, word, at);
    if (found === start) return at;
    if (found < 0 || found > start) return undefined;
  }
};

/** The editor's `word` and `marked` are said alike; `ё` needs no accent. */
const same = (marked: string, word: string): boolean => {
  const bare = (text: string) => text.normalize("NFD").replaceAll(ACUTE, "");
  return /ё/iu.test(word)
    ? bare(marked) === bare(word)
    : marked.normalize("NFD") === word.normalize("NFD");
};

const client = new Database(join(DATA_DIR, `${lang}_en.sqlite`), {
  readonly: true,
  strict: true,
});
const db: DictionaryDb = Object.assign(drizzle({ client, schema }), {
  $client: client,
});
const language = readPairLanguage(`${lang}_en`);

const all = await readSentences();
const read = all
  .filter((_, i) => i % 2 === Number(values.half))
  .slice(0, Number(values.sentences));
let words = 0;
const score = {
  "in its sentence": { right: 0, wrong: 0 },
  alone: { right: 0, wrong: 0 },
};
const wrong = new Map<string, number>();
const unmarked = new Map<string, number>();
const count = (map: Map<string, number>, key: string) =>
  map.set(key, (map.get(key) ?? 0) + 1);

for (const sentence of read) {
  const context = plain(sentence);
  for (const match of sentence.matchAll(WORD)) {
    const gold = primary(match[0]).replace(/^['’ʼ]+|['’ʼ]+$/gu, "");
    const vowels = gold.match(/[аеёиоуыэюяіїє]/giu)?.length ?? 0;
    if (vowels < 2 && !/ё/iu.test(gold)) continue;
    if (marksOf(gold) === undefined) continue;
    words++;
    const word = plain(gold);
    const start = plain(sentence.slice(0, match.index)).length;
    const at = copyAt(context, word, start);
    const inside = lookupWord(db, language, word, context, at).marked;
    const alone = lookupWord(db, language, word).marked;
    if (inside === undefined) count(unmarked, word.toLowerCase());
    else if (!same(inside, gold)) count(wrong, `${inside} (${gold})`);
    for (const [marked, its] of [
      [inside, score["in its sentence"]],
      [alone, score.alone],
    ] as const) {
      if (marked !== undefined) its[same(marked, gold) ? "right" : "wrong"]++;
    }
  }
}

const percent = (n: number, of: number) => `${((100 * n) / of).toFixed(1)}%`;
console.log(
  `${lang}, half ${values.half}: ${words} words of ${read.length} sentences (${all.length} in all)`,
);
for (const [where, { right, wrong }] of Object.entries(score)) {
  const marked = right + wrong;
  console.log(
    `${where}: marked ${percent(marked, words)}, right ${percent(right, marked)} (${wrong} wrong)`,
  );
}
const commonest = (map: Map<string, number>) =>
  [...map]
    .sort((a, b) => b[1] - a[1])
    .slice(0, Number(values.misses))
    .map(([key, n]) => `${key} ${n}`)
    .join(", ");
if (Number(values.misses) > 0) {
  console.log(`wrong: ${commonest(wrong)}`);
  console.log(`unmarked: ${commonest(unmarked)}`);
}
