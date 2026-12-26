import { assert, describe, it } from "@effect/vitest";
import { madeMeaning } from "./madeWords.ts";

describe("madeMeaning", () => {
  it("makes adverbs of the adjectives a meaning lists", () => {
    const adverb = (meanings: string) =>
      madeMeaning("adverb of гучни́й", meanings);
    assert.strictEqual(adverb("loud, noisy"), "loudly, noisily");
    assert.strictEqual(adverb("vague"), "vaguely");
    assert.strictEqual(adverb("patient"), "patiently");
    assert.strictEqual(adverb("friendly"), "in a friendly way");
    assert.strictEqual(adverb("historic, historical"), "historically");
    assert.strictEqual(
      adverb("deadly, holy"),
      "in a deadly way, in a holy way",
    );
    assert.strictEqual(adverb("bodily"), "in a bodily way");
    // Said by the note itself.
    assert.strictEqual(adverb("loudly, happily"), "loudly, happily");
    assert.strictEqual(adverb("physically, gently"), "physically, gently");
    // Another sense is another meaning, unless the first makes none.
    assert.strictEqual(adverb("free; spare"), "freely");
    assert.strictEqual(adverb("army; military"), "militarily");
  });

  it("makes none of a noun, or of a comparative", () => {
    assert.strictEqual(madeMeaning("adverb of віко́нний", "window"), undefined);
    assert.strictEqual(
      madeMeaning("comparative degree of шкіряни́й", "leather"),
      undefined,
    );
    assert.strictEqual(
      madeMeaning("superlative degree of га́рний", "best"),
      undefined,
    );
  });

  it("spells what it makes", () => {
    const doing = (meanings: string) =>
      madeMeaning("verbal noun of чита́ти", meanings);
    assert.strictEqual(
      doing("to shelter, to forget; to stop"),
      "sheltering, forgetting, stopping",
    );
    assert.strictEqual(
      doing("to panic; to temporarily suspend"),
      "panicking, temporarily suspending",
    );
    assert.strictEqual(
      doing("to singe; to use; to sing"),
      "singeing, using, singing",
    );
    assert.strictEqual(
      madeMeaning("passive of чита́ти", "to equip, to stand"),
      "to be equipped, to be stood",
    );
    assert.isUndefined(madeMeaning("adverb of си́ній", "violet, eggplant"));
  });

  it("compares adjectives as English does", () => {
    const more = (meanings: string) =>
      madeMeaning("comparative degree of нови́й", meanings);
    assert.strictEqual(more("new, recent"), "newer, more recent");
    assert.strictEqual(more("big, large"), "bigger, larger");
    assert.strictEqual(more("known"), "more known");
    assert.strictEqual(
      more("frequently, often"),
      "more frequently, more often",
    );
  });

  it("leaves a reflexive to say what it is made of", () => {
    // "to be scolded" would be a guess: `ла́ятися` is "to swear".
    assert.strictEqual(
      madeMeaning("reflexive of ла́яти", "to scold"),
      undefined,
    );
  });
});
