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
});
