import { assert, describe, it } from "@effect/vitest";
import { dictionary, lemmas } from "../testing/dictionary.ts";

// `pasaku` is the noun `pasaka`'s accusative and `pasacīt`'s "I say"; the
// verb comes first by import order.
const words = dictionary([
  ["pasacīt", "VERB", ["pasaku", "pasaka"], ["to say"], "verb"],
  ["pasaka", "NOUN", ["pasaku"], ["fairy tale"], "noun"],
  ["mīļš", "ADJ", ["mīļo", "mīļā"], ["dear"], "adj"],
  ["mīļot", "VERB", ["mīļo"], ["to love"], "verb"],
  ["es", "PRON", [], ["I"], "pron"],
]);

describe("the neighbouring word orders a Latvian word's entries", () => {
  it("puts the verb last after a definite adjective", () => {
    assert.deepStrictEqual(
      lemmas(words, "lv_en", "pasaku", "Izstāstīšu mīļo pasaku."),
      ["pasaka", "pasacīt"],
    );
  });

  it("keeps the order after a word that can't be an adjective, or alone", () => {
    assert.deepStrictEqual(lemmas(words, "lv_en", "pasaku", "Es pasaku."), [
      "pasacīt",
      "pasaka",
    ]);
    assert.deepStrictEqual(lemmas(words, "lv_en", "pasaku"), [
      "pasacīt",
      "pasaka",
    ]);
  });
});
