import { assert, describe, it } from "@effect/vitest";
import { firstCard } from "../testing/dictionary.ts";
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
    assert.strictEqual(card("brakuje", "Brakuje mi domu.")?.gloss, "I miss");
  });

  it("needs a person in the slot", () => {
    assert.strictEqual(lemma("udało", "Udało się."), undefined);
  });
});
