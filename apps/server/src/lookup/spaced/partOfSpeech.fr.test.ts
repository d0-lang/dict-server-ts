import { assert, describe, it } from "@effect/vitest";
import { lookupWord } from "../lookup.ts";
import { dictionary, languageOf } from "../testing/dictionary.ts";

const db = dictionary([
  ["la belle", "NOUN", [], ["beautiful woman"]],
  ["belle", "NOUN", [], ["beautiful woman"]],
  ["beau", "ADJ", ["belle"], ["beautiful"]],
  ["en", "ADP", [], ["in"]],
  ["en", "PRON", [], ["of it"]],
  ["une", "DET", [], ["a"]],
  ["maison", "NOUN", [], ["house"]],
  ["il", "PRON", [], ["he"]],
  ["parler", "VERB", ["parle"], ["to speak"]],
  ["merci", "INTJ", [], ["thank you"]],
  ["merci", "NOUN", [], ["mercy"]],
  ["grand", "ADJ", [], ["big"]],
  ["un", "DET", [], ["a"]],
  ["ouvert", "ADJ", ["ouverte"], ["open"]],
  ["ouvrir", "VERB", ["ouvert", "ouverte"], ["to open"]],
  ["la", "DET", [], ["the"]],
  ["porte", "NOUN", [], ["door"]],
  ["est", "AUX", [], ["is"]],
  ["avoir", "AUX", ["a", "ai"], ["to have"]],
  ["il", "PRON", [], ["he"]],
]);

const read = (word: string, context?: string) =>
  lookupWord(db, languageOf("fr_en"), word, context).entries.map(
    (entry) => `${entry.lemma} ${entry.pos}`,
  );

describe("the word's part of speech in the sentence orders its entries", () => {
  it("puts the adjective before the noun it is also", () => {
    assert.strictEqual(read("belle", "C'est une belle maison.")[0], "beau ADJ");
  });

  it("tells the pronoun from the preposition", () => {
    assert.strictEqual(read("en", "Il en parle.")[0], "en PRON");
    assert.strictEqual(read("en", "Il habite en France.")[0], "en ADP");
  });

  it("keeps an interjection before its noun", () => {
    assert.strictEqual(read("merci", "Merci.")[0], "merci INTJ");
    assert.strictEqual(read("merci", "Un grand merci !")[0], "merci INTJ");
  });

  it("reads a participle as the adjective without the perfect's auxiliary", () => {
    assert.strictEqual(
      read("ouverte", "La porte est ouverte.")[0],
      "ouvert ADJ",
    );
    assert.strictEqual(
      read("ouvert", "Il a ouvert la porte.")[0],
      "ouvrir VERB",
    );
  });
});
