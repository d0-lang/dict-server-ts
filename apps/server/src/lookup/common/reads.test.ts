import { assert, beforeAll, describe, it } from "@effect/vitest";
import type { DictionaryDb } from "@dict/core/DictionaryDb";
import { schema } from "@dict/core/schema";
import { drizzle } from "drizzle-orm/bun-sqlite";
import { lookupWord } from "../lookup.ts";
import { chinese } from "../testing/chinese.ts";
import { languageOf } from "../testing/dictionary.ts";
import { french } from "../testing/french.ts";
import { german } from "../testing/german.ts";
import { italian } from "../testing/italian.ts";
import { japanese } from "../testing/japanese.ts";
import { korean } from "../testing/korean.ts";
import { latvian } from "../testing/latvian.ts";
import { polish } from "../testing/polish.ts";
import { russian } from "../testing/russian.ts";
import { spanish } from "../testing/spanish.ts";
import { loadAnalyzer } from "./analyzer.ts";
import { logReads } from "./reads.ts";

const DICTIONARIES: ReadonlyArray<readonly [string, DictionaryDb]> = [
  ["de", german],
  ["es", spanish],
  ["fr", french],
  ["it", italian],
  ["ja", japanese],
  ["ko", korean],
  ["lv", latvian],
  ["pl", polish],
  ["ru", russian],
  ["zh", chinese],
];

/** Languages written without spaces between words. */
const UNSPACED = new Set(["ja", "zh"]);

/** A click: the word, its sentence, and which copy of the word in it. */
type Click = readonly [word: string, context?: string, at?: number];

/**
 * Sentences of the dictionary's own lemmas, five at a time, so that lookups
 * meet the same words and phrases again, and a click on each word of them,
 * with its sentence and alone.
 */
const clicksOf = (lang: string, db: DictionaryDb): ReadonlyArray<Click> => {
  const lemmas = db.$client
    .query<{ lemma: string }, []>("SELECT lemma FROM entries ORDER BY id")
    .all()
    .map((row) => row.lemma);
  const spaced = !UNSPACED.has(lang);
  const clicks: Array<Click> = [];
  for (let i = 0; i < lemmas.length; i += 5) {
    const pieces = lemmas.slice(i, i + 5);
    const sentence = pieces.join(spaced ? " " : "");
    const words = spaced ? sentence.split(" ") : pieces;
    let from = 0;
    for (const word of words) {
      const start = sentence.indexOf(word, from);
      from = start + word.length;
      let at = 0;
      for (
        let k = sentence.indexOf(word);
        k >= 0 && k <= start;
        k = sentence.indexOf(word, k + 1)
      ) {
        at++;
      }
      clicks.push([word, sentence, at], [word]);
    }
  }
  return clicks;
};

beforeAll(async () => {
  for (const [lang] of DICTIONARIES)
    await loadAnalyzer(languageOf(`${lang}_en`));
}, 60_000);

describe("what a lookup reads", () => {
  it.each(DICTIONARIES)(
    "is the same with every cache warm as with all of them cold (%s)",
    (lang, db) => {
      const language = languageOf(`${lang}_en`);
      const log = logReads(db.$client);
      const clicks = clicksOf(lang, db);
      // Warm: one file throughout, as the server and the dump have it, so a
      // lookup meets what earlier ones kept. Cold: a fresh handle on the same
      // file for each, which no cache has seen.
      const warm = clicks.map(([word, context, at]) =>
        log.lookup(() => lookupWord(db, language, word, context, at)),
      );
      const cold = clicks.map(([word, context, at]) => {
        const fresh = drizzle({ client: db.$client, schema }) as DictionaryDb;
        return log.lookup(() => lookupWord(fresh, language, word, context, at));
      });
      const sorted = (reads: ReadonlyArray<number>) =>
        [...reads].sort((a, b) => a - b);
      clicks.forEach((click, i) => {
        assert.deepStrictEqual(warm[i]!.value, cold[i]!.value, `${click}`);
        assert.deepStrictEqual(
          sorted(warm[i]!.reads),
          sorted(cold[i]!.reads),
          `reads of ${JSON.stringify(click)}`,
        );
      });
      assert.isAtLeast(clicks.length, 10);
    },
  );
});
