import { assert, describe, it } from "@effect/vitest";
import { languageOf, lemmas } from "../../testing/dictionary.ts";
import { lookupWord } from "../../lookup.ts";
import { polish } from "../../testing/polish.ts";

describe("lookup with context", () => {
  it("inflects only the verb of a phrase", () => {
    assert.deepStrictEqual(
      lemmas(polish, "pl_en", "miało", "To miało miejsce wczoraj."),
      ["mieć miejsce", "mieć"],
    );
    assert.deepStrictEqual(
      lemmas(polish, "pl_en", "niczego", "To niczego nie brakuje."),
      ["nic"],
    );
    assert.deepStrictEqual(
      lemmas(polish, "pl_en", "prostu", "To jest po prostu sensacja."),
      ["po prostu", "prosty"],
    );
  });

  it("allows one word between a verb and the rest of its phrase outside German", () => {
    assert.deepStrictEqual(
      lemmas(polish, "pl_en", "miało", "Niż miało to miejsce."),
      ["mieć miejsce", "mieć"],
    );
    assert.deepStrictEqual(
      lemmas(polish, "pl_en", "w", "Że jest to się w dupie poprzewracało."),
      ["w"],
    );
  });

  it("keeps the order of a phrase that means its words the other way round", () => {
    assert.deepStrictEqual(
      lemmas(polish, "pl_en", "ma", "To miejsce ma duszę."),
      ["mieć"],
    );
    assert.deepStrictEqual(
      lemmas(polish, "pl_en", "ma", "Dziś ma miejsce koncert."),
      ["mieć miejsce", "mieć"],
    );
  });

  it("takes an interjection only as a clause of its own", () => {
    assert.deepStrictEqual(lemmas(polish, "pl_en", "być", "No, może być."), [
      "może być",
      "być",
    ]);
    assert.deepStrictEqual(
      lemmas(polish, "pl_en", "być", "On nie może być gorzki."),
      ["być"],
    );
  });

  it("puts a reflexive verb first when its particle stands near, before or after", () => {
    assert.deepStrictEqual(
      lemmas(polish, "pl_en", "bawię", "Dobrze się bawię."),
      ["bawić się", "bawić"],
    );
    assert.deepStrictEqual(
      lemmas(polish, "pl_en", "bawiliśmy", "Bardzo się dziś bawiliśmy."),
      ["bawić się", "bawić"],
    );
    assert.deepStrictEqual(
      lemmas(polish, "pl_en", "się", "Dobrze się bawię.")[0],
      "bawić się",
    );
    // first, it keeps what the clicked form is in it
    assert.deepStrictEqual(
      lookupWord(
        polish,
        languageOf("pl_en"),
        "bawiliśmy",
        "Bardzo się dziś bawiliśmy.",
      ).entries.map((entry) => [entry.lemma, entry.labels]),
      [
        ["bawić się", ["past"]],
        ["bawić", ["past"]],
      ],
    );
    // without the particle, the verb's own entry comes first
    assert.deepStrictEqual(lemmas(polish, "pl_en", "bawię", "Bawię dzieci."), [
      "bawić",
      "bawić się",
    ]);
  });

  const first = (word: string, context: string) =>
    lemmas(polish, "pl_en", word, context)[0];

  it("finds a verb the dictionary has only with its particle", () => {
    assert.strictEqual(first("boję", "Boję się."), "bać się");
    assert.strictEqual(first("się", "Nie boję się."), "bać się");
  });

  it("takes no pronoun spelled like a verb for the particle's verb", () => {
    assert.deepStrictEqual(
      lemmas(polish, "pl_en", "się", "Ona mnie się boi."),
      ["bać się", "się"],
    );
  });

  it("reaches the particle's verb past other words and a verb that passes it on", () => {
    assert.strictEqual(
      first("się", "Chciałbym się z nim jutro spotkać."),
      "spotkać się",
    );
    assert.strictEqual(first("się", "Jutro się będę bawić."), "bawić się");
    // With the infinitive after it, the particle isn't the modal's.
    assert.strictEqual(first("spotkać", "Chcę się spotkać."), "spotkać się");
  });

  it("not past a comma, nor past a verb that has the particle", () => {
    assert.strictEqual(
      first("spotkam", "To się nie da, spotkam Toma."),
      "spotkać",
    );
    assert.strictEqual(first("spotkać", "Boję się jutro spotkać."), "spotkać");
  });
});
