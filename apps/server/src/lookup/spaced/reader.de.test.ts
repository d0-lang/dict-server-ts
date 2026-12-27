import { assert, describe, it } from "@effect/vitest";
import { lookupWord } from "../lookup.ts";
import { dictionary, languageOf } from "../testing/dictionary.ts";

const german = dictionary([
  ["nicht", "ADV", [], ["not"]],
  ["nicht", "INTJ", [], ["right?"]],
  ["kommen", "VERB", ["kommst"]],
  ["du", "PRON"],
  ["musste", "AUX", [], ["had to"]],
  [
    "mußte",
    "VERB",
    [],
    ["Formerly standard spelling of musste"],
    "verb",
    "Style=Arch",
  ],
]);
const glosses = (word: string, context: string) =>
  lookupWord(german, languageOf("de_en"), word, context).entries.map(
    ({ senses }) => senses[0]!.glosses[0],
  );

describe("the German reader", () => {
  it("has nicht as a tag question only as a clause of its own", () => {
    assert.deepStrictEqual(glosses("nicht", "Du kommst, nicht?"), [
      "not",
      "right?",
    ]);
    assert.deepStrictEqual(glosses("nicht", "Nicht du kommst."), ["not"]);
    assert.deepStrictEqual(glosses("nicht", "Du kommst nicht."), ["not"]);
  });

  it("opens an old spelling on the word it stands for", () => {
    assert.strictEqual(glosses("mußte", "Du mußte kommen.")[0], "had to");
  });
});
