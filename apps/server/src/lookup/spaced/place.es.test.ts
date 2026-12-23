import { assert, describe, it } from "@effect/vitest";
import { dictionary, lemmas } from "../testing/dictionary.ts";

const db = dictionary([
  ["lago", "NOUN", ["lagos"], ["lake"]],
  ["Los Lagos", "PROPN", [], ["a region of Chile"]],
  ["los", "DET", [], ["the"]],
  ["de", "ADP", [], ["of"]],
  ["De Marcos", "PROPN", [], ["a surname"]],
]);

describe("a name of several words", () => {
  it("is shown after the word when the sentence writes it in lowercase", () => {
    assert.deepStrictEqual(
      lemmas(db, "es_en", "lagos", "Nadamos en los lagos."),
      ["lago", "Los Lagos"],
    );
    assert.strictEqual(
      lemmas(db, "es_en", "Lagos", "Vive en Los Lagos.")[0],
      "Los Lagos",
    );
    assert.deepStrictEqual(lemmas(db, "es_en", "de", "El libro de Marcos."), [
      "de",
      "De Marcos",
    ]);
  });
});
