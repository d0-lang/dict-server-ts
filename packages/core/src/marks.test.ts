import { assert, describe, it } from "@effect/vitest";
import {
  formatMarks,
  marksOf,
  parseMarks,
  withDots,
  UNKNOWN_MARKS,
  withMarks,
  withoutLoneStress,
} from "./marks.ts";

describe("marksOf", () => {
  it("says which letter has the stress", () => {
    assert.strictEqual(marksOf("руки́"), "4\u0301");
    assert.strictEqual(marksOf("ї́жа"), "1\u0301");
  });

  it("needs none on a word of one vowel or with ё", () => {
    assert.strictEqual(marksOf("дом"), "0");
    assert.strictEqual(marksOf("де́нь"), "0");
    assert.strictEqual(marksOf("ещё"), "0");
  });

  it("doesn't know a word without a mark, or with two", () => {
    assert.isUndefined(marksOf("Иваново"));
    assert.isUndefined(marksOf("тво́ро́г"));
  });

  it("needs one stress in a hyphen-joined word", () => {
    assert.strictEqual(marksOf("по-ру́сски"), "5\u0301");
    assert.strictEqual(marksOf("кто́-нибудь"), "3\u0301");
    assert.isUndefined(marksOf("кто-нибудь"));
  });

  it("leaves a secondary stress out", () => {
    assert.strictEqual(marksOf("кѝносту́дия"), "7\u0301");
  });
});

describe("withMarks", () => {
  it("keeps the word's capitals and marks", () => {
    assert.strictEqual(withMarks("Руки", "4\u0301"), "Руки́");
    assert.strictEqual(withMarks("РУКИ", "2\u0301"), "РУ́КИ");
    assert.strictEqual(withMarks("руки́", "4\u0301"), "руки́");
    assert.isUndefined(withMarks("ру́ки", "4\u0301"));
  });

  it("writes the dots a text leaves out", () => {
    const marks = withDots(marksOf("ещё")!, "ещё");
    assert.strictEqual(withMarks("Еще", marks), "Ещё");
    assert.strictEqual(withMarks("ещё", marks), "ещё");
    const both = withDots("4\u0301", "ночёвывал");
    assert.strictEqual(withMarks("ночевывал", both), "ночёвывал");
    assert.strictEqual(withMarks("НОЧЕВЫВАЛ", both), "НОЧЁВЫВАЛ");
    assert.strictEqual(withMarks("ночё\u0301вывал", both), "ночё\u0301вывал");
    assert.strictEqual(withMarks("їжа", "1\u0301"), "ї\u0301жа");
  });
});

describe("withoutLoneStress", () => {
  it("leaves the only vowel of a word without one", () => {
    assert.strictEqual(withoutLoneStress("кто́"), "кто");
    assert.strictEqual(withoutLoneStress("всё"), "всё");
    assert.strictEqual(withoutLoneStress("мо́ему"), "мо́ему");
  });
});

describe("formatMarks", () => {
  it("keeps what the form is only where that tells the ways apart", () => {
    const gen = { marks: "4\u0301", readings: ["gen sg"] };
    const nom = { marks: "2\u0301", readings: ["nom pl"] };
    const acc = { marks: "2\u0301", readings: ["acc pl"] };
    const text = formatMarks([gen, nom, acc]);
    assert.strictEqual(text, "4\u0301 gen sg; 2\u0301 nom pl, acc pl");
    assert.deepStrictEqual(parseMarks(text), [
      gen,
      { marks: "2\u0301", readings: ["nom pl", "acc pl"] },
    ]);
    assert.strictEqual(formatMarks([nom, acc]), "2\u0301");
  });

  it("keeps a form no one says how to say beside one that is", () => {
    const gen = { marks: "4\u0301", readings: ["gen sg"] };
    const nom = { marks: UNKNOWN_MARKS, readings: ["nom pl"] };
    const text = formatMarks([gen, nom]);
    assert.strictEqual(text, "4\u0301 gen sg; ? nom pl");
    assert.deepStrictEqual(parseMarks(text), [gen, nom]);
    assert.strictEqual(withMarks("руки", UNKNOWN_MARKS), "руки");
    assert.strictEqual(withDots(UNKNOWN_MARKS, "жёны"), UNKNOWN_MARKS);
  });
});
