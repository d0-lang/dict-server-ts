import { assert, describe, it } from "@effect/vitest";
import { firstCard } from "../testing/dictionary.ts";
import { spanishCards } from "../testing/spanish.ts";

const card = (word: string, context: string) =>
  firstCard(spanishCards, "es_en", word, context)?.lemma;

describe("Spanish constructions", () => {
  it("take the verb's form they ask for", () => {
    assert.strictEqual(card("voy", "Hoy voy a comer."), "ir a + verb");
    assert.isUndefined(card("voy", "Hoy voy a casa."));
    assert.strictEqual(card("está", "Bruno está comiendo."), "estar + -ndo");
  });

  it("open from a word far from the other", () => {
    assert.strictEqual(
      card("Llevo", "Llevo una hora esperando."),
      "llevar + time + -ndo",
    );
    assert.strictEqual(card("nada", "No veo nada."), "no … nada");
  });
});
