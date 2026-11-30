import { assert, describe, it } from "@effect/vitest";
import { lookupWord } from "../../lookup.ts";
import { dictionary, languageOf } from "../../testing/dictionary.ts";

/** A compound verb the analyzer knows as one and the dictionary lacks. */
describe("a compound verb the dictionary lacks", () => {
  const words = dictionary([
    ["住む", "VERB", ["住み"], ["to live"]],
    // as Wiktionary's table, which lists 着いた but not 着い
    ["着く", "VERB", ["着いた"], ["to settle"]],
    ["てる", "AUX", [], ["going on now"], "grammar"],
    ["降りる", "VERB", ["降り"], ["to get off"], "verb", undefined, "おりる"],
    ["降る", "VERB", ["降り"], ["to fall"], "verb", undefined, "ふる"],
    ["積もる", "VERB", [], ["to pile up"], "verb", undefined, "つもる"],
    ["思い切る", "VERB", ["思い切っ"], ["to give up"]],
    ["思う", "VERB", ["思い"], ["to think"]],
    ["切る", "VERB", ["切っ"], ["to cut"]],
  ]);
  const language = languageOf("ja_en");
  const shown = (word: string, context: string) =>
    lookupWord(words, language, word, context, 1).entries.map(
      (entry) => entry.lemma,
    );

  it("is shown as the two verbs it has", () => {
    // the analyzer: 住み着い (住み着く) + てる
    assert.deepStrictEqual(shown("着い", "住み着いてる。"), ["着く", "てる"]);
    assert.deepStrictEqual(shown("住", "住み着いてる。"), ["住む"]);
  });

  it("reads the first verb as the analyzer reads the compound", () => {
    // 降り is 降りる's stem and 降る's: 降り積もる is read ふりつもる
    assert.strictEqual(shown("降", "降り積もる雪。")[0], "降る");
  });

  it("stays whole when the dictionary has it", () => {
    assert.strictEqual(shown("切", "思い切ってやる。")[0], "思い切る");
  });
});
