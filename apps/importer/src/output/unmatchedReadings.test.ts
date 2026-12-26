import { assert, describe, it } from "@effect/vitest";
import { readLanguage } from "@dict/core/language";
import { Database } from "bun:sqlite";
import { unmatchedReadings } from "./unmatchedReadings.ts";

describe("unmatchedReadings", () => {
  it("names the words a rule opens on an entry they don't have", () => {
    const sqlite = new Database(":memory:");
    sqlite.run("CREATE TABLE entries (id INTEGER, lemma TEXT, pos TEXT)");
    sqlite.run("CREATE TABLE forms (form TEXT, entry_id INTEGER)");
    sqlite.run("INSERT INTO entries VALUES (1, 'жи́ти', 'VERB')");
    sqlite.run("INSERT INTO forms VALUES ('жила', 1), ('може', 1)");
    const { context } = readLanguage("uk");
    const rule = context.nextWord.find(({ words }) => words.includes("може"))!;
    assert.deepStrictEqual(
      unmatchedReadings(sqlite, {
        usualWords: { жила: "жити", пора: "пора VERB" },
        context: { ...context, nextWord: [{ ...rule, words: ["може"] }] },
      }),
      ["пора: пора VERB", "може: мо́же PART"],
    );
  });
});
