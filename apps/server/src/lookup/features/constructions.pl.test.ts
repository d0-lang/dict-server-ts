import { assert, describe, it } from "@effect/vitest";
import { firstCard } from "../testing/dictionary.ts";
import { polishCards } from "../testing/polish.ts";

const card = (word: string, context: string) =>
  firstCard(polishCards, "pl_en", word, context);
const lemma = (word: string, context: string) => card(word, context)?.lemma;

describe("Polish construction cards", () => {
  it("takes the short pronoun, before or after the words", () => {
    assert.strictEqual(
      card("podoba", "Podoba mi się ten film.")?.gloss,
      "I like",
    );
    assert.strictEqual(
      lemma("podoba", "Podoba mi się ten film."),
      "mi się podoba",
    );
    assert.strictEqual(lemma("udało", "Nie udało mu się."), "mu się udało");
    assert.strictEqual(card("boli", "Boli mnie głowa.")?.gloss, "my … hurts");
  });

  it("gives a feeling its own gloss", () => {
    assert.strictEqual(card("zimno", "Jest mi zimno.")?.gloss, "I'm cold");
  });

  it("is not a feeling before a verb, on either side of the pronoun", () => {
    assert.strictEqual(lemma("Dobrze", "Dobrze mi idzie."), undefined);
  });
});
