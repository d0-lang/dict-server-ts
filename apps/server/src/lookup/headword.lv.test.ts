import { assert, describe, it } from "@effect/vitest";
import { lookupWord } from "./lookup.ts";
import { languageOf } from "./testing/dictionary.ts";
import { latvian } from "./testing/latvian.ts";

const labels = (word: string) =>
  lookupWord(latvian, languageOf("lv_en"), word).entries.map((e) => [
    e.lemma,
    e.labels,
  ]);

describe("Latvian headwords", () => {
  it("labels a spelled word with what it is, before its gender", () => {
    assert.deepStrictEqual(labels("zupiņu"), [["zupiņa", ["dim", "f"]]]);
    assert.deepStrictEqual(labels("palikušas"), [["palicis", ["ptcp"]]]);
    assert.deepStrictEqual(labels("runāšanas"), [["runāšana", ["vn", "f"]]]);
  });
});
