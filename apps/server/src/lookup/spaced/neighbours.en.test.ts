import { assert, describe, it } from "@effect/vitest";
import { lemmas } from "../testing/dictionary.ts";
import { english } from "../testing/english.ts";

describe("English neighbours and phrases", () => {
  it("opens on the verb after a subject, on the noun after an article", () => {
    assert.strictEqual(
      lemmas(english, "en_en", "felt", "She felt ill.")[0],
      "feel",
    );
    assert.strictEqual(
      lemmas(english, "en_en", "felt", "It is made of the felt here.")[0],
      "felt",
    );
  });

  it("finds a phrasal verb around its object", () => {
    assert.strictEqual(
      lemmas(english, "en_en", "off", "He took his coat off.")[0],
      "take off",
    );
    assert.strictEqual(
      lemmas(english, "en_en", "took", "He took it off.")[0],
      "take off",
    );
  });

  it("takes no preposition for the particle, nor a noun for the verb", () => {
    assert.strictEqual(
      lemmas(english, "en_en", "off", "He took it off the coat.")[0],
      "off",
    );
    assert.notInclude(
      lemmas(english, "en_en", "lights", "Turn the lights off."),
      "light off",
    );
  });

  it("keeps a literal phrase out of a sentence, not out of its own lookup", () => {
    assert.notInclude(
      lemmas(english, "en_en", "to", "He took it to the valley."),
      "to the",
    );
    assert.include(lemmas(english, "en_en", "to the"), "to the");
  });

  it("puts only a possessive in place of one's", () => {
    for (const sentence of ["He is on my way.", "It is on Tom's way."]) {
      assert.strictEqual(
        lemmas(english, "en_en", "way", sentence)[0],
        "on one's way",
        sentence,
      );
    }
    assert.notInclude(
      lemmas(english, "en_en", "way", "It is on the way."),
      "on one's way",
    );
  });

  it("reads myself as oneself", () => {
    assert.strictEqual(
      lemmas(english, "en_en", "enjoyed", "I enjoyed myself.")[0],
      "enjoy oneself",
    );
    assert.notInclude(
      lemmas(english, "en_en", "enjoyed", "I enjoyed it."),
      "enjoy oneself",
    );
  });

  it("takes a name with an article only where it is capitalised", () => {
    assert.strictEqual(
      lemmas(english, "en_en", "Valley", "He is in The Valley.")[0],
      "The Valley",
    );
    assert.notInclude(
      lemmas(english, "en_en", "valley", "He is in the valley."),
      "The Valley",
    );
  });
});
