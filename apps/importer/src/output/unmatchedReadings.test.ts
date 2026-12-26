import { assert, describe, it } from "@effect/vitest";
import { readLanguage } from "@dict/core/language";
import { FormSource } from "@dict/core/schema";
import { Database } from "bun:sqlite";
import { unmatchedReadings } from "./unmatchedReadings.ts";

describe("unmatchedReadings", () => {
  it("names the words a rule opens on an entry they don't have", () => {
    const sqlite = new Database(":memory:");
    sqlite.run("CREATE TABLE entries (id INTEGER, lemma TEXT, pos TEXT)");
    sqlite.run("CREATE TABLE forms (form TEXT, entry_id INTEGER, source)");
    sqlite.run("CREATE TABLE archaic_forms (form TEXT, entry_id INTEGER)");
    sqlite.run("INSERT INTO entries VALUES (1, 'жи́ти', 'VERB')");
    sqlite.run("INSERT INTO entries VALUES (2, 'ректи́', 'VERB')");
    sqlite.run("INSERT INTO forms VALUES ('жила', 1, 1), ('може', 1, 1)");
    sqlite.run(`INSERT INTO forms VALUES ('вжито', 1, ${FormSource.Spelled})`);
    sqlite.run("INSERT INTO archaic_forms VALUES ('рече', 2)");
    const { context } = readLanguage("uk");
    const rule = context.nextWord.find(({ words }) => words.includes("може"))!;
    assert.deepStrictEqual(
      unmatchedReadings(sqlite, {
        usualWords: {
          жила: "жити",
          рече: "ректи",
          вжито: "жити",
          пора: "пора VERB",
        },
        context: { ...context, nextWord: [{ ...rule, words: ["може"] }] },
      }),
      ["вжито: жити", "пора: пора VERB", "може: мо́же PART"],
    );
  });
});
