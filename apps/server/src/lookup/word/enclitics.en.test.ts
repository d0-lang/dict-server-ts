import { assert, describe, it } from "@effect/vitest";
import { lookupWord } from "../lookup.ts";
import { languageOf, lemmas } from "../testing/dictionary.ts";
import { english } from "../testing/english.ts";

describe("enclitics", () => {
  it("shows a possessive as the word and 's, a segment each, before a noun spelled so", () => {
    const result = lookupWord(english, languageOf("en_en"), "Dog’s");
    assert.deepStrictEqual(
      result.entries.map((entry) => `${entry.lemma} ${entry.pos}`),
      ["dog NOUN", "dog VERB", "'s PART", "dog's NOUN"],
    );
    assert.deepStrictEqual(result.segments, [
      { text: "Dog", entries: [0, 1] },
      { text: "’s", entries: [2] },
    ]);
  });

  it("splits in a sentence, whatever the enclitic", () => {
    assert.deepStrictEqual(
      lemmas(english, "en_en", "who'll", "Tell me who'll come."),
      ["who", "'ll"],
    );
  });

  it("keeps a word with an entry of its own whole", () => {
    assert.strictEqual(
      lookupWord(english, languageOf("en_en"), "it's").segments,
      undefined,
    );
  });

  it("finds nothing where a part has no entry, or the setting is off", () => {
    assert.deepStrictEqual(lemmas(english, "en_en", "xyzzy's"), []);
    assert.deepStrictEqual(lemmas(english, "en_en", "'s"), ["'s"]);
    assert.deepStrictEqual(lemmas(english, "de_en", "who'll"), []);
  });
});
