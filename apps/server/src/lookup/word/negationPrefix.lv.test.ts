import { assert, describe, it } from "@effect/vitest";
import { lookupWord } from "../lookup.ts";
import { dictionary, languageOf, lemmas } from "../testing/dictionary.ts";
import { latvian } from "../testing/latvian.ts";

describe("negation prefix", () => {
  it("shows a negated word as the word and ne-, with a segment each", () => {
    const result = lookupWord(latvian, languageOf("lv_en"), "Nesanāca");
    assert.deepStrictEqual(
      result.entries.map((entry) => entry.lemma),
      ["sanākt", "ne-"],
    );
    assert.deepStrictEqual(result.segments, [
      { text: "Ne", entries: [1] },
      { text: "sanāca", entries: [0] },
    ]);
    // in a sentence too
    assert.deepStrictEqual(
      lemmas(latvian, "lv_en", "nesanāca", "Man tas nesanāca."),
      ["sanākt", "ne-"],
    );
  });

  it("shows the word ne where the dictionary has no prefix entry", () => {
    const withoutPrefix = dictionary([
      ["sanākt", "VERB", ["sanāca"], ["to come together"], "verb"],
      ["ne", "CCONJ", [], ["not"], "conj"],
    ]);
    assert.deepStrictEqual(lemmas(withoutPrefix, "lv_en", "nesanāca"), [
      "sanākt",
      "ne",
    ]);
  });

  it("keeps a word's own entry, and leaves short words whole", () => {
    assert.deepStrictEqual(lemmas(latvian, "lv_en", "neko"), ["nekas"]);
    assert.deepStrictEqual(lemmas(latvian, "lv_en", "nevarēja"), ["nevarēt"]);
    // `to` has an entry, but two letters match by chance
    assert.deepStrictEqual(lemmas(latvian, "lv_en", "neto"), []);
  });

  it("splits no word off an empty prefix", () => {
    const language = { ...languageOf("lv_en"), negationPrefix: "" };
    assert.deepStrictEqual(lookupWord(latvian, language, "xyzzy").entries, []);
  });

  it("splits no word in a language without the setting", () => {
    assert.strictEqual(languageOf("ru_en").negationPrefix, undefined);
  });
});
