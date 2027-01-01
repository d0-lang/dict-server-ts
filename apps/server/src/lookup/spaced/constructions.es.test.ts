import { assert, describe, it } from "@effect/vitest";
import { firstCard } from "../testing/dictionary.ts";
import { spanishCards } from "../testing/spanish.ts";

const card = (word: string, context: string) =>
  firstCard(spanishCards, "es_en", word, context);
const lemma = (word: string, context: string) => card(word, context)?.lemma;

describe("Spanish construction cards", () => {
  it("shows the card for the pronoun before the verb", () => {
    assert.deepStrictEqual(card("gusta", "¿Te gusta el café?"), {
      lemma: "te gusta",
      gloss: "you like",
      match: ["Te gusta"],
    });
    assert.strictEqual(lemma("gustado", "Me ha gustado mucho."), "me gusta");
    assert.strictEqual(card("encanta", "Nos encanta.")?.gloss, "we love");
  });

  it("needs the pronoun right before the verb", () => {
    assert.strictEqual(lemma("gusta", "Eso gusta a todos."), undefined);
  });

  it("open on lo siento, not on feeling it", () => {
    assert.strictEqual(card("siento", "Lo siento mucho.")?.lemma, "lo siento");
  });
});
