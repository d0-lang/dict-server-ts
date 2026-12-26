import { assert, describe, it } from "@effect/vitest";
import { madeMeaning } from "./madeWords.ts";

describe("madeMeaning", () => {
  it("makes adverbs of the adjectives a meaning lists", () => {
    const adverb = (meanings: string) =>
      madeMeaning("adverb of гучни́й", meanings);
    assert.strictEqual(adverb("loud, noisy"), "loudly, noisily");
    assert.strictEqual(adverb("vague"), "vaguely");
    assert.strictEqual(adverb("friendly"), "in a friendly way");
    assert.strictEqual(adverb("historic, historical"), "historically");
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
