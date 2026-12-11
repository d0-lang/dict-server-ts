import { assert, describe, it } from "@effect/vitest";
import { lookupWord } from "../lookup.ts";
import { dictionary, languageOf } from "../testing/dictionary.ts";

/**
 * A verb joined to another verb's stem (`書き|かけ|た`) adds to it: shown by
 * its hyphenated grammar line (`-かける`), which a verb alone never shows.
 */
describe("a verb after a verb's stem", () => {
  const words = dictionary([
    ["-かける", "AUX", ["-掛ける"], ["half-done"], "grammar"],
    ["-かかる", "AUX", ["-掛かる"], ["about to"], "grammar"],
    ["た", "AUX", [], ["past"], "grammar"],
    ["書く", "VERB", ["書き"], ["to write"]],
    ["止まる", "VERB", ["止まり"], ["to stop"]],
    ["掛ける", "VERB", ["かける", "かけ"], ["to hang"]],
    ["掛かる", "VERB", ["かかる", "かかっ"], ["to hang"]],
    ["食べ掛ける", "VERB", ["食べかける"], ["to start eating"]],
    ["食べる", "VERB", ["食べ"], ["to eat"]],
    ["声", "NOUN", [], ["voice"]],
  ]);
  const language = languageOf("ja_en");
  const parts = (word: string, context: string) => {
    const { entries, segments } = lookupWord(words, language, word, context, 1);
    return segments?.map(
      (segment) =>
        `${segment.text}: ${(segment.entries ?? []).map((i) => entries[i]!.lemma).join(", ")}`,
    );
  };

  it("shows its grammar line, after the verb it joins", () => {
    assert.deepStrictEqual(parts("かけ", "手紙を書きかけた。"), [
      "書き: 書く",
      "かけ: -かける",
      "た: た",
    ]);
    assert.deepStrictEqual(parts("かかっ", "電車が止まりかかった。"), [
      "止まり: 止まる",
      "かかっ: -かかる",
      "た: た",
    ]);
  });

  it("stays a verb of its own after a particle", () => {
    const { entries } = lookupWord(words, language, "かけ", "声をかけた。", 1);
    assert.isTrue(entries.some((entry) => entry.lemma === "掛ける"));
    assert.isFalse(entries.some((entry) => entry.lemma === "-かける"));
  });

  it("shows a compound the dictionary has first", () => {
    const { entries } = lookupWord(
      words,
      language,
      "かけ",
      "ご飯を食べかけた。",
      1,
    );
    assert.strictEqual(entries[0]?.lemma, "食べ掛ける");
  });
});
