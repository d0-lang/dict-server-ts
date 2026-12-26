import { assert, describe, it } from "@effect/vitest";
import { firstCard, languageOf, useCard } from "../testing/dictionary.ts";
import { polishPatterns } from "../testing/polish.ts";
import { constructionAround } from "./patterns.ts";
import { sentenceOf } from "./sentence.ts";

const show = (found: ReturnType<typeof firstCard>) =>
  found && `${found.lemma}: ${found.gloss?.split(/[,:]/)[0]}`;

const card = (word: string, context: string) =>
  show(firstCard(polishPatterns, "pl_en", word, context));

/** The card after the word's core meaning. */
const use = (word: string, context: string) =>
  show(useCard(polishPatterns, "pl_en", word, context));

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
      use("trzecia", "Jest trzecia."),
      "trzecia: three o'clock",
    );
    assert.strictEqual(
      use("trzecia", "Jest trzecia godzina."),
      "trzecia: three o'clock",
    );
    assert.isUndefined(use("trzecia", "To jest trzecia książka."));
    // "Third" comes first: the hour is only implied.
    assert.isUndefined(card("trzecia", "Jest trzecia."));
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
    assert.strictEqual(use("na", "Czekam na pociąg."), "na: for");
    assert.isUndefined(use("na", "Czekam na dworcu."));
  });

  it("know a verb that is only reflexive without its particle", () => {
    assert.strictEqual(use("z", "Śmieję się z Toma."), "z: at");
    // Its infinitive too.
    assert.strictEqual(card("mam", "Mam się śmiać."), "mieć: be supposed to");
  });

  it("hold a preposition's card too, shown second, so no other word takes it", () => {
    const around = constructionAround(
      sentenceOf({
        db: polishPatterns,
        language: languageOf("pl_en"),
        word: "na",
        context: "Czekam na pociąg.",
        at: undefined,
      }),
    );
    assert.deepStrictEqual([...(around ?? [])], [0, 1, 2]);
  });
});
