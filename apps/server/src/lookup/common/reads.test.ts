import { assert, beforeAll, describe, it } from "@effect/vitest";
import type { DictionaryDb } from "@dict/core/DictionaryDb";
import { schema } from "@dict/core/schema";
import { Database } from "bun:sqlite";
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
import { caseClass, lookupKey } from "@dict/core/lookupKey";
import { FormSource } from "@dict/core/schema";
import { entryNames, logReads, type Read, recheck } from "./reads.ts";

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

  it.each(DICTIONARIES)(
    "is the same when every entry's id is another (%s)",
    (lang, db) => {
      const language = languageOf(`${lang}_en`);
      // A copy whose ids all moved up, after five entries of its own: as a
      // new build where entries were added early in the extract.
      const client = Database.deserialize(db.$client.serialize());
      client.run("UPDATE entries SET id = id + 1000");
      for (const table of ["senses", "pronunciations", "forms"]) {
        client.run(`UPDATE ${table} SET entry_id = entry_id + 1000`);
      }
      for (let i = 1; i <= 5; i++) {
        client.run(
          "INSERT INTO entries VALUES (?, ?, 'X', '', 0, 0, NULL, NULL)",
          [i, `\u0001${i}`],
        );
      }
      const shifted = drizzle({ client, schema }) as DictionaryDb;
      const clicks = clicksOf(lang, db);
      // Fresh handles: caches keep the ids of the log that filled them.
      const readsOf = (file: DictionaryDb) => {
        const log = logReads(file.$client);
        file = drizzle({ client: file.$client, schema }) as DictionaryDb;
        const made = clicks.map(([word, context, at]) =>
          log.lookup(() => lookupWord(file, language, word, context, at)),
        );
        const text = ({ sql, method, params, digest }: Read) =>
          `${method} ${params} ${digest} ${sql}`;
        return made.map(({ value, reads }) => ({
          value,
          reads: reads.map((id) => text(log.reads[id]!)).sort(),
        }));
      };
      const before = readsOf(db);
      const after = readsOf(shifted);
      clicks.forEach((click, i) => {
        assert.deepStrictEqual(after[i]!.value, before[i]!.value, `${click}`);
        assert.deepStrictEqual(
          after[i]!.reads,
          before[i]!.reads,
          `reads of ${JSON.stringify(click)}`,
        );
      });
    },
  );

  it.each(DICTIONARIES)(
    "stays as it was in a changed dictionary wherever it reads the same (%s)",
    (lang, db) => {
      const language = languageOf(`${lang}_en`);
      const copy = () => Database.deserialize(db.$client.serialize());
      const before = copy();
      const handle = (client: Database) =>
        drizzle({ client, schema }) as DictionaryDb;
      const clicks = clicksOf(lang, db);
      const log = logReads(before);
      const base = handle(before);
      const made = clicks.map(([word, context, at]) =>
        log.lookup(() => lookupWord(base, language, word, context, at)),
      );

      // As a new build might differ: a phrase of two words a sentence has
      // together, an entry gone with every id after it shifted, a gloss.
      const after = copy();
      const lemmas = after
        .query<{ id: number; lemma: string }, []>(
          "SELECT id, lemma FROM entries ORDER BY id",
        )
        .all();
      const phrase = UNSPACED.has(lang)
        ? `${lemmas[0]!.lemma}${lemmas[1]!.lemma}`
        : `${lemmas[0]!.lemma.split(" ")[0]} ${lemmas[1]!.lemma.split(" ")[0]}`;
      const added = lemmas.at(-1)!.id + 1;
      after.run(
        "INSERT INTO entries VALUES (?, ?, 'NOUN', 'phrase', 0, ?, NULL, NULL)",
        [added, phrase, caseClass(phrase)],
      );
      after.run("INSERT INTO senses VALUES (?, 0, '[\"[added]\"]', NULL)", [
        added,
      ]);
      after.run("INSERT INTO forms VALUES (?, ?, ?)", [
        lookupKey(phrase),
        added,
        FormSource.Lemma,
      ]);
      const gone = lemmas[Math.floor(lemmas.length / 2)]!.id;
      for (const table of ["senses", "pronunciations", "forms"]) {
        after.run(`DELETE FROM ${table} WHERE entry_id = ?`, [gone]);
      }
      after.run("DELETE FROM entries WHERE id = ?", [gone]);
      after.run(
        "CREATE TEMP TABLE renumbered AS SELECT id AS old, row_number() OVER (ORDER BY id) AS new FROM entries",
      );
      after.run("UPDATE entries SET id = -id");
      after.run(
        "UPDATE entries SET id = (SELECT new FROM renumbered WHERE old = -entries.id)",
      );
      for (const table of ["senses", "pronunciations", "forms"]) {
        after.run(
          `UPDATE ${table} SET entry_id = (SELECT new FROM renumbered WHERE old = ${table}.entry_id)`,
        );
      }
      after.run(
        "UPDATE senses SET glosses = '[\"[edited]\"]' WHERE entry_id = 3 AND idx = 0",
      );

      const changed = new Set(
        log.reads
          .map((read, id) => [read, id] as const)
          .filter(
            ([read]) =>
              recheck(handle(after), language, entryNames(after), read) !==
              read.digest,
          )
          .map(([, id]) => id),
      );
      const next = handle(after);
      let replayed = 0;
      clicks.forEach(([word, context, at], i) => {
        if (made[i]!.reads.some((id) => changed.has(id))) {
          replayed++;
          return;
        }
        assert.deepStrictEqual(
          lookupWord(next, language, word, context, at),
          made[i]!.value,
          `${JSON.stringify(clicks[i])} reads the same, so it answers the same`,
        );
      });
      // The change touched some lookups and left others.
      assert.isAbove(replayed, 0);
      assert.isBelow(replayed, clicks.length);
    },
  );
});
