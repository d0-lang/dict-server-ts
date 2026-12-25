import { assert, describe, it } from "@effect/vitest";
import { firstCard } from "../testing/dictionary.ts";
import { polishPatterns } from "../testing/polish.ts";

const card = (word: string, context: string) =>
  firstCard(polishPatterns, "pl_en", word, context)?.lemma;

describe("Polish constructions of words", () => {
  it("read parts of speech off the dictionary, having no tagger", () => {
    assert.strictEqual(
      card("został", "Dom został sprzedany."),
      "zostać + done",
    );
    assert.strictEqual(card("został", "Tom został lekarzem."), "zostać + noun");
    assert.strictEqual(card("ma", "Tom ma przyjść."), "mieć + verb");
    assert.isUndefined(card("ma", "Tom ma dom."));
  });

  it("take digits for a number", () => {
    assert.strictEqual(card("mam", "Mam 5 lat."), "… lat");
  });

  it("tell become from happen", () => {
    assert.strictEqual(card("stał", "Tom stał się sławny."), "stać się + noun");
    assert.isUndefined(card("stało", "Co się stało Tomowi?"));
  });
});
