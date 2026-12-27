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
  ["essen", "VERB"],
  ["Essen", "NOUN", [], undefined, "noun", "Gender=Neut"],
  ["das", "DET"],
  ["Binde", "NOUN", ["Binden"]],
  ["binden", "VERB"],
  ["krachen", "VERB"],
  ["Krachen", "NOUN", [], undefined, "noun", "Gender=Masc"],
  ["schellen", "VERB"],
  ["Schellen", "NOUN", [], undefined, "noun", "Number=Ptan"],
  ["minten", "VERB"],
  ["fallen", "VERB"],
  ["Fallen", "NOUN", [], ["plural of Falle"]],
  ["MINTEN", "NOUN", [], undefined, "noun", "Gender=Neut"],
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
    assert.strictEqual(
      lemmas("Essen", "Wann kommt das Essen?")[0],
      "das Essen",
    );
    // However the client writes the word it asks for.
    assert.strictEqual(
      lemmas("essen", "Wann kommt das Essen?")[0],
      "das Essen",
    );
    assert.strictEqual(lemmas("Binden", "Er ist beim Binden.")[0], "binden");
    // Of the gender the determiner has: `das Krachen` is no `der Krachen`.
    assert.strictEqual(
      lemmas("Krachen", "Das Krachen war laut.")[0],
      "krachen",
    );
    assert.strictEqual(
      lemmas("Krachen", "Er ist im Krachen.")[0],
      "der Krachen",
    );
    assert.strictEqual(lemmas("Schellen", "Das Schellen.")[0], "schellen");
    assert.strictEqual(lemmas("Fallen", "Er ist im Fallen.")[0], "fallen");
    // Spelled as the word: `Mint` is no `MINT`.
    assert.strictEqual(lemmas("Minten", "Ist das Minten?")[0], "minten");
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
