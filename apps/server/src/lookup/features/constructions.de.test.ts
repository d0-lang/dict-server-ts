import { assert, describe, it } from "@effect/vitest";
import { firstCard } from "../testing/dictionary.ts";
import { germanCards } from "../testing/german.ts";

const card = (word: string, context: string) =>
  firstCard(germanCards, "de_en", word, context);
const lemma = (word: string, context: string) => card(word, context)?.lemma;

describe("German construction cards", () => {
  it("takes the dative pronoun before or after the verb", () => {
    assert.deepStrictEqual(card("gefällt", "Wie gefällt dir die Wohnung?"), {
      lemma: "dir gefällt",
      gloss: "you like",
      match: ["gefällt dir"],
    });
    assert.strictEqual(
      lemma("gefallen", "Das hat uns gut gefallen."),
      "uns gefällt",
    );
    assert.strictEqual(lemma("fehlst", "Du fehlst mir."), "mir fehlt");
  });

  it("gives a feeling its own gloss, past ist", () => {
    assert.strictEqual(card("kalt", "Mir ist kalt.")?.gloss, "I'm cold");
    assert.strictEqual(lemma("kalt", "Das Wasser ist kalt."), undefined);
  });
});
