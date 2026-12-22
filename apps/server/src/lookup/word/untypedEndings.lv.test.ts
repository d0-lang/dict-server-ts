import { assert, describe, it } from "@effect/vitest";
import { languageOf, lemmas } from "../testing/dictionary.ts";
import { latvian } from "../testing/latvian.ts";

const find = (word: string, context?: string) =>
  lemmas(latvian, "lv_lv", word, context);

describe("words without a part of speech", () => {
  it("finds one by a declined form", () => {
    assert.deepStrictEqual(find("reģistrēti"), ["reģistrēts"]);
    assert.deepStrictEqual(find("reģistrētajiem"), ["reģistrēts"]);
    assert.deepStrictEqual(find("galdiņus"), ["galdiņš"]);
    assert.deepStrictEqual(find("reģistrēti", "Visi ir reģistrēti."), [
      "reģistrēts",
    ]);
  });

  it("finds none for a name, by its capital inside the sentence", () => {
    assert.deepStrictEqual(find("Japānā", "Viņš dzīvo Japānā."), []);
    // a sentence's first word says nothing by its capital
    assert.deepStrictEqual(find("Reģistrēti", "Reģistrēti ir visi."), [
      "reģistrēts",
    ]);
  });

  it("leaves a word something else finds as it is", () => {
    // `nezins` would have `nezinu`, but it is `ne` and `zinu`
    assert.deepStrictEqual(find("nezinu"), ["zināt", "ne-"]);
    assert.deepStrictEqual(find("sētas"), ["sēts"]);
  });

  it("finds no Latin species name, nor by a short stem", () => {
    assert.deepStrictEqual(find("acarua"), []);
    assert.deepStrictEqual(find("ruā"), []);
  });

  it("is off in a language without the setting", () => {
    assert.deepStrictEqual(languageOf("ru_en").untypedEndings, []);
  });
});
