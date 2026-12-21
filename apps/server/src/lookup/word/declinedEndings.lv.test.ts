import { assert, describe, it } from "@effect/vitest";
import { lookupWord } from "../lookup.ts";
import { languageOf, lemmas } from "../testing/dictionary.ts";
import { latvian } from "../testing/latvian.ts";

describe("declined endings", () => {
  it("finds a participle by a declined form", () => {
    assert.deepStrictEqual(lemmas(latvian, "lv_en", "runātajā"), ["runāts"]);
    assert.deepStrictEqual(lemmas(latvian, "lv_en", "Runātās"), ["runāts"]);
    assert.deepStrictEqual(
      lemmas(latvian, "lv_en", "runāto", "Viņš atkārtoja runāto."),
      ["runāts"],
    );
  });

  it("tries the stem with k turning c before -is", () => {
    assert.deepStrictEqual(lemmas(latvian, "lv_en", "palikušo"), ["palicis"]);
    assert.deepStrictEqual(lemmas(latvian, "lv_en", "palikusī"), ["palicis"]);
    assert.deepStrictEqual(lemmas(latvian, "lv_en", "PALIKUŠO"), ["palicis"]);
  });

  it("finds a reflexive's participle by its plural or feminine", () => {
    for (const word of ["mazgājušies", "mazgājusies", "mazgājušos"]) {
      assert.deepStrictEqual(lemmas(latvian, "lv_en", word), ["mazgājies"]);
    }
  });

  it("tries each rule's lemma, though another rule spells it too", () => {
    // `likd` + `ams` is `likdams` too, which is no -ams participle
    assert.deepStrictEqual(lemmas(latvian, "lv_en", "likdama"), ["likdams"]);
  });

  it("keeps a word's own entry", () => {
    // `sēta` would be `sēts`, but the noun has it
    assert.deepStrictEqual(lemmas(latvian, "lv_en", "sēta"), ["sēta"]);
    // a form the noun lacks here
    assert.deepStrictEqual(lemmas(latvian, "lv_en", "sētas"), ["sēts"]);
  });

  it("finds only entries with the rule's features", () => {
    // `kasts` is a noun, not a participle
    assert.deepStrictEqual(lemmas(latvian, "lv_en", "kastajā"), []);
  });

  it("reads the negation before a declined participle", () => {
    const result = lookupWord(latvian, languageOf("lv_en"), "neparedzamā");
    assert.deepStrictEqual(
      result.entries.map((entry) => entry.lemma),
      ["paredzams", "ne-"],
    );
    assert.deepStrictEqual(result.segments, [
      { text: "ne", entries: [1] },
      { text: "paredzamā", entries: [0] },
    ]);
  });

  it("is off in a language without the setting", () => {
    assert.deepStrictEqual(languageOf("ru_en").declinedEndings, []);
  });
});
