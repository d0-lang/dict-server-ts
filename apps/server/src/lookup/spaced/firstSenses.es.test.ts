import { assert, describe, it } from "@effect/vitest";
import { lookupWord } from "../lookup.ts";
import { dictionary, languageOf } from "../testing/dictionary.ts";

const db = dictionary([
  [
    "voy",
    "AUX",
    [],
    ["form of ir: I go", "voy a: I'm going to", "going to do it"],
    "grammar",
  ],
  ["ir", "VERB", ["voy"], ["to go"]],
  ["a", "ADP", [], ["to"]],
  ["comer", "VERB", [], ["to eat"]],
  ["casa", "NOUN", [], ["house"]],
  ["está", "AUX", [], ["is", "is doing it now"], "grammar"],
  ["estar", "VERB", ["está"], ["to be"]],
  ["dónde", "ADV", [], ["where"]],
  ["dónde está", "X", [], ["where are you?"]],
  ["Bruno", "PROPN", [], ["Bruno"]],
  ["comiendo", "VERB", [], ["eating"]],
  ["lago", "NOUN", ["lagos"], ["lake"]],
  ["Los Lagos", "PROPN", [], ["a region of Chile"]],
  ["los", "DET", [], ["the"]],
]);

const entries = (word: string, context: string) =>
  lookupWord(db, languageOf("es_en"), word, context).entries;

describe("the words around a Spanish word", () => {
  it("open ir on 'going to' before a and an infinitive", () => {
    const gloss = (context: string) =>
      entries("voy", context)[0]!.senses[0]!.glosses[0];
    assert.strictEqual(gloss("Hoy voy a comer."), "voy a: I'm going to");
    assert.strictEqual(gloss("Hoy voy a casa."), "form of ir: I go");
  });

  it("open estar on 'is doing it' before a gerund", () => {
    assert.strictEqual(
      entries("está", "Bruno está comiendo.")[0]!.senses[0]!.glosses[0],
      "is doing it now",
    );
  });

  it("show a phrase that means what its words say after the word", () => {
    assert.strictEqual(
      entries("dónde", "¿Dónde está Bruno?")[0]!.lemma,
      "dónde",
    );
  });

  it("show a name written in lowercase after the word", () => {
    assert.deepStrictEqual(
      entries("lagos", "Nadamos en los lagos.").map((entry) => entry.lemma),
      ["lago", "Los Lagos"],
    );
    assert.strictEqual(
      entries("Lagos", "Vive en Los Lagos.")[0]!.lemma,
      "Los Lagos",
    );
  });
});
