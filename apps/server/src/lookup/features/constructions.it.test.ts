import { assert, describe, it } from "@effect/vitest";
import { firstCard } from "../testing/dictionary.ts";
import { italianCards } from "../testing/italian.ts";

const card = (word: string, context: string) =>
  firstCard(italianCards, "it_en", word, context);
const lemma = (word: string, context: string) => card(word, context)?.lemma;

describe("Italian construction cards", () => {
  it("shows the card for the pronoun before the verb", () => {
    assert.deepStrictEqual(card("piace", "Ti piace la pizza?"), {
      lemma: "ti piace",
      gloss: "you like",
      match: ["Ti piace"],
    });
    assert.strictEqual(lemma("piaciuto", "Mi è piaciuto molto."), "mi piace");
    assert.strictEqual(card("manchi", "Mi manchi.")?.gloss, "I miss");
    assert.strictEqual(
      card("serve", "Ci serve una macchina.")?.gloss,
      "we need",
    );
  });

  it("needs the pronoun right before the verb", () => {
    assert.strictEqual(lemma("piace", "Questo piace a tutti."), undefined);
  });
});
