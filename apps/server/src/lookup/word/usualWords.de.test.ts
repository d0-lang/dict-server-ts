import { assert, describe, it } from "@effect/vitest";
import { dictionary, lemmas } from "../testing/dictionary.ts";

const german = dictionary([
  ["Junge", "NOUN", ["Jungen"]],
  ["jung", "ADJ", ["jungen"]],
  ["ein", "DET", ["einen"]],
  ["Meiner", "NOUN"],
  ["meiner", "PRON"],
  ["meiner", "DET", [], ["of my"]],
  ["Haus", "NOUN"],
]);

describe("the word a form usually is", () => {
  it("comes first, but not over a capital inside the sentence", () => {
    const first = (word: string, context: string) =>
      lemmas(german, "de_en", word, context)[0];
    assert.strictEqual(first("jungen", "einen jungen Mann"), "jung");
    assert.strictEqual(first("Jungen", "Ich sehe einen Jungen."), "Junge");
  });
});
