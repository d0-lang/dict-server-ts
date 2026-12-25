import { assert, beforeAll, describe, it } from "@effect/vitest";
import { lookupKey } from "@dict/core/lookupKey";
import { FormSource } from "@dict/core/schema";
import { loadAnalyzer } from "./analyzer/analyzer.ts";
import { lookupWord } from "../lookup.ts";
import { dictionary, languageOf } from "../testing/dictionary.ts";

const db = dictionary([
  ["저", "PRON", [], ["I, politely"], "grammar"],
  ["제", "PRON", [], ["my, politely"], "grammar"],
  ["저", "PRON", [], ["that thing"]],
  ["어떻다", "ADJ", [], ["how"], "grammar"],
  ["어떻다", "ADJ", ["어때"], ["such"]],
  ["이상", "NOUN", [], ["or more"], "grammar"],
  ["이상", "NOUN", [], ["ideal"]],
  ["-는", "PART", [], ["topic"], "grammar"],
  ["-에게", "PART", ["-게"], ["to a person"], "grammar"],
  ["-어요", "X", ["-요"], ["polite"], "grammar"],
  ["커피", "NOUN", [], ["coffee"]],
  ["누구", "PRON", [], ["who"], "grammar"],
  ["누군가", "PRON", [], ["somebody"], "grammar"],
  ["-가", "PART", [], ["subject"], "grammar"],
  ["오다", "VERB", ["왔다"], ["come"]],
]);

// As the importer leaves the entries the lines replace: off the word itself,
// but on the forms the lines lack.
for (const [gloss, forms] of [
  ["that thing", ["저는", "제게"]],
  ["such", []],
  ["ideal", ["理想"]],
] as const) {
  const { id } = db.$client
    .query<{ id: number }, [string]>(
      "SELECT entry_id AS id FROM senses WHERE glosses = ?",
    )
    .get(JSON.stringify([gloss]))!;
  db.$client.run(
    `DELETE FROM forms WHERE entry_id = ? AND source = ${FormSource.Lemma}`,
    [id],
  );
  for (const form of forms) {
    db.$client.run(
      "INSERT INTO forms (form, entry_id, source) VALUES (?, ?, ?)",
      [lookupKey(form), id, FormSource.FormOf],
    );
  }
}

const glosses = (word: string, context?: string) =>
  lookupWord(db, languageOf("ko_en"), word, context, 1).entries.map(
    (entry) => entry.senses[0]!.glosses[0],
  );

beforeAll(() => loadAnalyzer(languageOf("ko_en")), 60_000);

describe("forms of an entry a grammar line replaced", () => {
  it("shows the line for the word with its particle", () => {
    const said = ["I, politely", "topic"];
    assert.deepStrictEqual(glosses("저는", "저는 커피를 좋아해요."), said);
    assert.deepStrictEqual(glosses("저는"), said);
  });

  it("shows the line for a form written otherwise", () => {
    assert.strictEqual(glosses("제게", "제게 주세요.")[0], "I, politely");
    assert.strictEqual(glosses("어때요", "커피 어때요?")[0], "how");
    assert.notInclude(glosses("어때요", "커피 어때요?"), "such");
  });

  it("shows the line for a pronoun with its ending in one, a particle after it", () => {
    assert.strictEqual(glosses("누군가", "누군가 왔다.")[0], "somebody");
    assert.strictEqual(glosses("누군가가", "누군가가 왔다.")[0], "somebody");
  });

  it("keeps the entry on a spelling the analyzer reads as another word", () => {
    assert.deepStrictEqual(glosses("理想"), ["ideal"]);
  });
});
