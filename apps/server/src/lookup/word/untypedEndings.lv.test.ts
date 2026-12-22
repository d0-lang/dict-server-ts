import { assert, describe, it } from "@effect/vitest";
import { languageOf, lemmas } from "../testing/dictionary.ts";
import { latvian } from "../testing/latvian.ts";

const find = (word: string, context?: string, at?: number) =>
  lemmas(latvian, "lv_lv", word, context, at);

describe("words without a part of speech", () => {
  it("finds one by a declined form", () => {
    assert.deepStrictEqual(find("reģistrēti"), ["reģistrēts"]);
    assert.deepStrictEqual(find("reģistrētajiem"), ["reģistrēts"]);
    assert.deepStrictEqual(find("galdiņus"), ["galdiņš"]);
    assert.deepStrictEqual(find("DRONIEM"), ["drons"]);
    assert.deepStrictEqual(find("reģistrēti", "Visi ir reģistrēti."), [
      "reģistrēts",
    ]);
  });

  it("answers as the dictionary form does, with a participle's verb", () => {
    assert.deepStrictEqual(find("traucēts"), ["traucēt", "traucēts"]);
    assert.deepStrictEqual(find("traucēti"), ["traucēt", "traucēts"]);
  });

  it("leaves out another word the dictionary form is a form of", () => {
    assert.deepStrictEqual(find("rupo"), ["rups"]);
  });

  it("finds none for a name, by its capital inside the sentence", () => {
    assert.deepStrictEqual(find("Japānā", "Viņš dzīvo Japānā."), []);
    // a sentence's first word says nothing by its capital
    assert.deepStrictEqual(find("Reģistrēti", "Reģistrēti ir visi."), [
      "reģistrēts",
    ]);
    const both = "Dronu redz. Tas ir Dronu ciems.";
    assert.deepStrictEqual(find("Dronu", both, 1), ["drons"]);
    assert.deepStrictEqual(find("Dronu", both, 2), []);
    // nor an entry that is a name
    assert.deepStrictEqual(find("balkānu"), []);
  });

  it("leaves a word something else finds as it is", () => {
    // `nezins` would have `nezinu`, but it is `ne` and `zinu`
    assert.deepStrictEqual(find("nezinu"), ["zināt", "ne-"]);
    assert.deepStrictEqual(find("nezinu", "Es nezinu."), ["zināt", "ne-"]);
    // nothing but the phrase around it
    assert.deepStrictEqual(find("dronu", "Runā pa dronu."), ["pa dronu"]);
  });

  it("finds no Latin word, nor by a short stem or one in a vowel", () => {
    assert.deepStrictEqual(find("absenu"), []);
    assert.deepStrictEqual(find("ruā"), []);
    assert.deepStrictEqual(find("lieliā"), []);
  });

  it("is off in a language without the setting", () => {
    assert.deepStrictEqual(languageOf("ru_en").untypedEndings, []);
  });
});
