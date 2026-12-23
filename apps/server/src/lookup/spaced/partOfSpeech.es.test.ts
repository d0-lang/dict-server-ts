import { assert, describe, it } from "@effect/vitest";
import { dictionary, lemmas } from "../testing/dictionary.ts";

const db = dictionary([
  ["cerrado", "ADJ", [], ["closed"]],
  ["cerrar", "VERB", ["cerrado"], ["to close"]],
  ["haber", "AUX", ["hemos"], ["to have"]],
  ["ya", "ADV", [], ["already"]],
  ["la", "DET", [], ["the"]],
  ["puerta", "NOUN", [], ["door"]],
]);

describe("a participle", () => {
  it("is the verb after haber, with an adverb between too", () => {
    const first = (context: string) =>
      lemmas(db, "es_en", "cerrado", context)[0];
    assert.strictEqual(first("Hemos ya cerrado la puerta."), "cerrar");
    assert.strictEqual(first("El bar cerrado."), "cerrado");
  });
});
