import { assert, describe, it } from "@effect/vitest";
import { firstCard } from "../testing/dictionary.ts";
import { polishPatterns } from "../testing/polish.ts";

const card = (word: string, context: string) => {
  const found = firstCard(polishPatterns, "pl_en", word, context);
  return found && `${found.lemma}: ${found.gloss?.split(/[,:]/)[0]}`;
};

describe("Polish constructions of words", () => {
  it("read parts of speech off the dictionary, having no tagger", () => {
    assert.strictEqual(card("został", "Dom został sprzedany."), "zostać: was");
    assert.strictEqual(
      card("został", "Tom został lekarzem."),
      "zostać: became",
    );
    assert.strictEqual(card("ma", "Tom ma przyjść."), "mieć: be supposed to");
    assert.isUndefined(card("ma", "Tom ma dom."));
  });

  it("say when: zostać + done is was or will be, by the form", () => {
    assert.strictEqual(
      card("zostanie", "Dom zostanie sprzedany."),
      "zostać: will be",
    );
    assert.strictEqual(
      card("zostać", "Tom chce zostać lekarzem."),
      "zostać: to become",
    );
  });

  it("tell the hour from the third of something", () => {
    assert.strictEqual(
      card("trzecia", "Jest trzecia."),
      "trzecia: three o'clock",
    );
    assert.strictEqual(
      card("trzecia", "Jest trzecia godzina."),
      "trzecia: three o'clock",
    );
    assert.isUndefined(card("trzecia", "To jest trzecia książka."));
  });

  it("take digits for a number", () => {
    assert.strictEqual(card("mam", "Mam 5 lat."), "… lat: be … years old");
  });

  it("tell become from happen", () => {
    assert.strictEqual(
      card("stał", "Tom stał się sławny."),
      "stać się: become",
    );
    assert.isUndefined(card("stało", "Co się stało Tomowi?"));
    assert.strictEqual(
      card("stał", "Tom stał się lekarzem."),
      "stać się: become",
    );
    // A miracle happened; a year is left.
    assert.isUndefined(card("stał", "Stał się cud."));
    assert.isUndefined(card("został", "Został rok."));
  });

  it("tell a noun in the accusative from one that can't be", () => {
    assert.strictEqual(card("na", "Czekam na pociąg."), "na: for");
    assert.isUndefined(card("na", "Czekam na dworcu."));
  });

  it("know a verb that is only reflexive without its particle", () => {
    assert.strictEqual(card("z", "Śmieję się z Toma."), "z: at");
    // Its infinitive too.
    assert.strictEqual(card("mam", "Mam się śmiać."), "mieć: be supposed to");
  });
});
