import { assert, describe, it } from "@effect/vitest";
import { lookupWord } from "../../lookup.ts";
import { dictionary, languageOf, lemmas } from "../../testing/dictionary.ts";
import { spanish } from "../../testing/spanish.ts";

describe("Spanish phrases ending in a contracted word", () => {
  it("match de and a merged with the article (del, al)", () => {
    assert.deepStrictEqual(
      lemmas(spanish, "es_en", "partir", "A partir del siglo XV."),
      ["a partir de", "partir"],
    );
    assert.deepStrictEqual(
      lemmas(spanish, "es_en", "torno", "Se formó en torno al gobierno."),
      ["en torno a", "torno"],
    );
  });

  it("don't match a word that is no contraction of the last word", () => {
    assert.deepStrictEqual(
      lemmas(spanish, "es_en", "torno", "Se formó en torno el gobierno."),
      ["torno"],
    );
  });
});

describe("a phrase that is a sentence of its own", () => {
  const db = dictionary([
    ["ya está", "X", [], ["that's it"]],
    ["ya", "ADV", [], ["already"]],
    ["estar", "VERB", ["está"], ["to be"]],
    ["en", "ADP", [], ["in"]],
    ["casa", "NOUN", [], ["house"]],
  ]);

  it("shows where the clause ends after it", () => {
    for (const context of ["Ya está.", "Pues ya está, vámonos."]) {
      assert.strictEqual(lemmas(db, "es_en", "está", context)[0], "ya está");
    }
    assert.notInclude(
      lemmas(db, "es_en", "está", "Ya está en casa."),
      "ya está",
    );
  });
});

describe("an entry whose words nearly always mean just themselves", () => {
  const db = dictionary([
    ["a la", "ADP", [], ["in the style of"]],
    ["a", "ADP", [], ["to"]],
    ["el", "DET", ["la"], ["the"]],
    ["oficina", "NOUN", [], ["office"]],
  ]);

  it("answers only when it is looked up itself", () => {
    assert.deepStrictEqual(lemmas(db, "es_en", "a", "Voy a la oficina."), [
      "a",
    ]);
    assert.strictEqual(lemmas(db, "es_en", "a la")[0], "a la");
  });
});

describe("reflexive verbs", () => {
  it("finds a reflexive verb by its forms with the pronoun", () => {
    for (const [word, context] of [
      ["levanto", "Me levanto temprano."],
      ["me", "Me levanto temprano."],
      ["levantado", "Se ha levantado temprano."],
      ["Levántate", "Levántate ya."],
    ] as const) {
      assert.deepStrictEqual(
        lemmas(spanish, "es_en", word, context)[0],
        "levantarse",
        `${word} in ${context}`,
      );
    }
  });

  it("leaves the plain verb first where the pronoun is its object", () => {
    assert.deepStrictEqual(
      lemmas(spanish, "es_en", "levanta", "Él me levanta.")[0],
      "levantar",
    );
  });

  it("leaves a pronoun that belongs to the infinitive after the verb", () => {
    assert.deepStrictEqual(
      lemmas(spanish, "es_en", "puedes", "Te puedes encontrar de todo.")[0],
      "poder",
    );
    assert.deepStrictEqual(
      lemmas(spanish, "es_en", "pueden", "No se pueden convertir.")[0],
      "poder",
    );
  });

  it("reads a phrase ending in its verb, before an infinitive, as no phrase", () => {
    assert.notStrictEqual(
      lemmas(spanish, "es_en", "para", "No para intentar nada.")[0],
      "no parar",
    );
    assert.strictEqual(
      lemmas(spanish, "es_en", "para", "No para nunca.")[0],
      "no parar",
    );
    // "it can't be done", not "I don't know"
    assert.notStrictEqual(
      lemmas(spanish, "es_en", "no", "No se puede.")[0],
      "no sé",
    );
    assert.strictEqual(lemmas(spanish, "es_en", "no", "No sé.")[0], "no sé");
    // `se` is a word of its own
    assert.notInclude(
      lemmas(spanish, "es_en", "no", "El perro no se levanta."),
      "no sé",
    );
  });

  it("keeps the pronoun of a verb that doesn't let it climb", () => {
    assert.deepStrictEqual(
      lemmas(spanish, "es_en", "levanto", "Me levanto a comer.")[0],
      "levantarse",
    );
  });

  it("puts the plain verb first where se + verb + que is impersonal", () => {
    for (const context of ["Se dice que llueve.", "Ya, se dice que llueve."]) {
      assert.deepStrictEqual(
        lemmas(spanish, "es_en", "dice", context).slice(0, 2),
        ["decir", "decirse"],
        context,
      );
    }
    for (const context of [
      "Ella se dice que no.",
      "Ella ya se dice que no.",
      "Se dice a sí misma.",
    ]) {
      assert.deepStrictEqual(
        lemmas(spanish, "es_en", "dice", context)[0],
        "decirse",
        context,
      );
    }
  });

  it("labels the plain verb where its reflexive's form opens with se", () => {
    const labelled = (word: string, context: string) =>
      lookupWord(spanish, languageOf("es_en"), word, context).entries.flatMap(
        (entry) =>
          entry.labels?.includes("impersonal se") === true ? [entry.lemma] : [],
      );
    assert.deepStrictEqual(labelled("dice", "Se dice que llueve."), ["decir"]);
    assert.deepStrictEqual(labelled("levanta", "Se levanta temprano."), [
      "levantar",
    ]);
    assert.deepStrictEqual(labelled("levanto", "Me levanto temprano."), []);
  });
});
