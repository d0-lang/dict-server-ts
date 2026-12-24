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

describe("a verb that opens its clause", () => {
  const who = (form: string, label: string) => ({ [form]: `=${label}` });
  const work = dictionary([
    ["trabajo", "NOUN", [], ["work"]],
    [
      "trabajar",
      "VERB",
      ["trabajo"],
      ["to work"],
      "",
      undefined,
      undefined,
      who("trabajo", "1st person"),
    ],
    ["baño", "NOUN", [], ["bath"]],
    [
      "bañar",
      "VERB",
      ["baño"],
      ["to bathe"],
      "",
      undefined,
      undefined,
      who("baño", "1st person"),
    ],
    ["en", "ADP", [], ["in"]],
    ["al", "ADP", [], ["to the"]],
    ["de", "ADP", [], ["of"]],
    ["y", "CCONJ", [], ["and"]],
    ["mi", "DET", [], ["my"]],
    ["ser", "AUX", ["son", "es"], ["to be"]],
    ["perro", "NOUN", [], ["dog"]],
    ["mujer", "NOUN", ["mujeres"], ["woman"]],
    ["familia", "NOUN", [], ["family"]],
    ["importante", "ADJ", ["importantes"], ["important"]],
  ]);
  const first = (word: string, context: string) =>
    lemmas(work, "es_en", word, context)[0];

  it("is read as one, with its subject unsaid", () => {
    assert.strictEqual(first("Trabajo", "Trabajo en un banco."), "trabajar");
    assert.strictEqual(first("Baño", "Baño al perro."), "bañar");
  });

  it("stays a noun with a verb after it, an article before it, or its own `de`", () => {
    assert.strictEqual(
      first("Trabajo", "Trabajo y familia son importantes."),
      "trabajo",
    );
    assert.strictEqual(
      first("trabajo", "Mi trabajo es importante."),
      "trabajo",
    );
    assert.strictEqual(first("Baño", "Baño de mujeres."), "baño");
  });
});
