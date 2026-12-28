import { assert, describe, it } from "@effect/vitest";
import { lookupWord } from "../lookup.ts";
import { dictionary, languageOf } from "../testing/dictionary.ts";

const spanish = dictionary([
  [
    "tratar",
    "VERB",
    ["trata"],
    [
      "to treat",
      "to handle",
      { gloss: "to be about", takes: ["de:-verb"] },
      { gloss: "to try", takes: ["de:verb"] },
    ],
  ],
  [
    "esperar",
    "VERB",
    ["espera"],
    ["to hope", "to expect", { gloss: "to wait", takes: ["por"] }],
  ],
  [
    "parecerse",
    "VERB",
    ["parece"],
    ["to seem", "to appear", { gloss: "to be like", takes: ["a"] }],
  ],
  [
    "saber",
    "VERB",
    ["sabe"],
    [
      "to know",
      "to be able to",
      { gloss: "to taste", takes: ["a:-quién,hora"] },
    ],
  ],
  [
    "contar",
    "VERB",
    ["cuento"],
    ["to count", "to tell", { gloss: "to rely", takes: ["con"] }],
  ],
  [
    "cambiar",
    "VERB",
    ["cambiado"],
    ["to change", "to turn", { gloss: "to exchange", takes: ["~por"] }],
  ],
  ["cambiado", "ADJ"],
  [
    "diretto",
    "ADJ",
    [],
    ["direct", "straight", { gloss: "bound for", takes: ["a"] }],
  ],
  [
    "quedar",
    "VERB",
    ["quedamos"],
    ["to stay", "to remain", { gloss: "to agree on", takes: ["en:verb,eso"] }],
  ],
  ["haber", "AUX", ["he"]],
  ["coche", "NOUN"],
  ["moto", "NOUN"],
  ["a", "NOUN"],
  ["una", "DET"],
  ["todos", "PRON"],
  ["de una", "ADV"],
  ["mujer", "NOUN"],
  ["pronto", "ADV"],
  ["de pronto", "ADV"],
  ["en", "ADP"],
  ["salir", "VERB"],
  ["hacer", "VERB"],
  ["arrepentirse", "VERB"],
  ["ser", "AUX", ["eres"]],
  ["vivir", "VERB", ["vive"]],
  ["lo", "PRON"],
  ["me", "PRON"],
  ["quién", "PRON"],
  ["cómo", "ADV"],
  ["eso", "PRON"],
  ["guerra", "NOUN"],
  ["hora", "NOUN"],
  ["favor", "NOUN"],
  ["Tom", "PROPN"],
  ["por favor", "ADV"],
  ["qué", "DET"],
  ["el", "DET", ["la"]],
  ["no", "ADV"],
  ["de", "ADP"],
  ["por", "ADP"],
  ["a", "ADP"],
]);

const second = (lemma: string, word: string, context: string) =>
  lookupWord(spanish, languageOf("es_en"), word, context).entries.find(
    (entry) => entry.lemma === lemma,
  )?.senses[1]?.glosses[0];

describe("a Spanish verb's preposition", () => {
  it("tells an infinitive from a noun", () => {
    const trata = (context: string) => second("tratar", "trata", context);
    assert.strictEqual(trata("Trata de salir."), "to try (with de + verb)");
    assert.strictEqual(trata("Trata de no salir."), "to try (with de + verb)");
    assert.strictEqual(trata("Trata de la guerra."), "to be about (with de)");
  });

  it("knows an infinitive with pronouns written onto it", () => {
    for (const context of ["Trata de hacerlo.", "Trata de arrepentirme."]) {
      assert.strictEqual(
        second("tratar", "trata", context),
        "to try (with de + verb)",
      );
    }
  });

  it("takes no other verb form for an infinitive", () => {
    for (const context of ["Trata de quién eres.", "Trata de cómo vive."]) {
      assert.strictEqual(
        second("tratar", "trata", context),
        "to be about (with de)",
      );
    }
  });

  it("isn't one inside a set phrase", () => {
    const espera = (context: string) => second("esperar", "espera", context);
    assert.strictEqual(espera("Espera por Tom."), "to wait (with por)");
    assert.strictEqual(espera("Espera por favor."), "to expect");
  });

  it("isn't one of a phrase its noun's article ends", () => {
    const trata = (context: string) => second("tratar", "trata", context);
    assert.strictEqual(trata("Trata de una mujer."), "to be about (with de)");
    assert.strictEqual(trata("Trata de pronto."), "to handle");
  });

  it("stands after the object of a participle that can be an adjective", () => {
    assert.strictEqual(
      second("cambiar", "cambiado", "He cambiado el coche por una moto."),
      "to exchange (with por)",
    );
  });

  it("may be spelled as a noun, after an adjective", () => {
    assert.strictEqual(
      second("diretto", "diretto", "Diretto a Tom."),
      "bound for (with a)",
    );
  });

  it("isn't the one after the verb's object for an infinitive", () => {
    const quedamos = (context: string) => second("quedar", "quedamos", context);
    assert.strictEqual(quedamos("Quedamos en moto en salir."), "to remain");
    assert.strictEqual(
      quedamos("Quedamos todos en salir."),
      "to agree on (with en + verb)",
    );
  });

  it("has a note that says what the line names there", () => {
    const quedamos = (context: string) => second("quedar", "quedamos", context);
    assert.strictEqual(
      quedamos("Quedamos en salir."),
      "to agree on (with en + verb)",
    );
    assert.strictEqual(quedamos("Quedamos en eso."), "to agree on (with en)");
  });

  it("may be merged with a pronoun", () => {
    assert.strictEqual(
      second("contar", "cuento", "Cuento contigo."),
      "to rely (with con)",
    );
  });

  it("may open a question, not a statement", () => {
    const parece = (context: string) => second("parecerse", "parece", context);
    assert.strictEqual(parece("¿A qué se parece?"), "to be like (with a)");
    assert.strictEqual(parece("A Tom se parece."), "to appear");
  });

  it("is checked against the noun after a question word", () => {
    const sabe = (context: string) => second("saber", "sabe", context);
    assert.strictEqual(sabe("¿A qué sabe?"), "to taste (with a)");
    assert.strictEqual(sabe("Sabe a qué hora."), "to be able to");
  });
});
