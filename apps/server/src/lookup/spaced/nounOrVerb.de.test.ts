import { assert, describe, it } from "@effect/vitest";
import { lookupWord } from "../lookup.ts";
import { dictionary, languageOf } from "../testing/dictionary.ts";

const german = dictionary([
  ["ich", "PRON"],
  ["haben", "VERB", ["habe"]],
  ["Hunger", "NOUN"],
  ["hungern", "VERB", ["hunger"]],
  ["Warte", "NOUN"],
  ["warten", "VERB", ["warte"]],
  ["Ärger", "NOUN"],
  ["ärgern", "VERB", ["ärger"]],
  ["dich", "PRON"],
  ["Schlaf", "NOUN"],
  ["schlafen", "VERB", ["schlaf"]],
  ["Essen", "NOUN"],
  ["essen", "VERB"],
  ["das", "DET"],
  ["Binde", "NOUN", ["Binden"]],
  ["binden", "VERB"],
]);
const lemmas = (word: string, context: string) =>
  lookupWord(german, languageOf("de_en"), word, context).entries.map(
    ({ lemma }) => lemma,
  );

describe("a German word that is a noun and a verb", () => {
  it("is the noun with a capital inside the sentence, but for an infinitive", () => {
    assert.deepStrictEqual(lemmas("Hunger", "Ich habe Hunger."), ["Hunger"]);
    assert.include(lemmas("Hunger", "Hunger!"), "hungern");
    assert.include(lemmas("Essen", "Ich habe Essen."), "essen");
  });

  it("is the noun first after das or zum, where it is a noun of its own", () => {
    assert.strictEqual(lemmas("Essen", "Wann kommt das Essen?")[0], "Essen");
    // However the client writes the word it asks for.
    assert.strictEqual(lemmas("essen", "Wann kommt das Essen?")[0], "Essen");
    assert.strictEqual(lemmas("Binden", "Er ist beim Binden.")[0], "binden");
  });

  it("is the verb right after the pronoun that opens the clause", () => {
    assert.deepStrictEqual(lemmas("warte", "Ich warte."), ["warten"]);
    assert.include(lemmas("hunger", "habe ich hunger"), "Hunger");
  });

  it("is the noun first where the verb would lack its e", () => {
    assert.strictEqual(lemmas("hunger", "ich habe hunger")[0], "Hunger");
    assert.strictEqual(lemmas("ärger", "ärger dich nicht")[0], "ärgern");
    assert.strictEqual(lemmas("schlaf", "schlaf")[0], "schlafen");
  });
});
