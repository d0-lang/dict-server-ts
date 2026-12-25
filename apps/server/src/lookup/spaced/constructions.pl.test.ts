import { assert, describe, it } from "@effect/vitest";
import { lookupWord } from "../lookup.ts";
import { firstCard, languageOf } from "../testing/dictionary.ts";
import { polishCards } from "../testing/polish.ts";

const card = (word: string, context: string) =>
  firstCard(polishCards, "pl_en", word, context);
const lemma = (word: string, context: string) => card(word, context)?.lemma;

describe("Polish construction cards", () => {
  it("takes the short pronoun, before or after the words", () => {
    assert.strictEqual(lemma("udało", "Nie udało mu się."), "mu się udało");
    assert.strictEqual(
      card("udało", "Wreszcie nam się udało.")?.gloss,
      "we managed to",
    );
    assert.strictEqual(
      card("brakuje", "Brakuje mi domu.")?.gloss,
      "I miss, I'm short of",
    );
  });

  it("needs the word a card asks for beside it", () => {
    assert.strictEqual(lemma("chce", "Chce mi się pić."), "mi się chce");
    assert.strictEqual(lemma("chce", "Tom chce mi pomóc."), undefined);
  });

  it("needs a person in the slot", () => {
    assert.strictEqual(lemma("udało", "Udało się."), undefined);
  });

  it("has the particle beside it, which is then no other verb's", () => {
    const first = (word: string, context: string, at?: number) =>
      lookupWord(polishCards, languageOf("pl_en"), word, context, at).entries[0]
        ?.lemma;
    assert.strictEqual(lemma("się", "Nie chce mi się gotować."), "mi się chce");
    assert.strictEqual(first("gotować", "Nie chce mi się gotować."), "gotować");
    // Another copy of it is the verb's.
    assert.strictEqual(
      first("cieszę", "Tak się cieszę, że ci się udało."),
      "cieszyć się",
    );
  });
});
