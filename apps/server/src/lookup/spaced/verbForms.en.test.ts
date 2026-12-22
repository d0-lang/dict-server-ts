import { assert, describe, it } from "@effect/vitest";
import { firstCard, lemmas } from "../testing/dictionary.ts";
import { englishCards } from "../testing/english.ts";

const match = (word: string, context: string) =>
  firstCard(englishCards, "en_en", word, context)?.match;

describe("English be + -ing", () => {
  it("shows what be means before the verb, first", () => {
    assert.deepStrictEqual(
      firstCard(englishCards, "en_en", "is", "She is sleeping."),
      {
        lemma: "be + -ing",
        gloss:
          "for what is going on now or is planned: she is sleeping, we are leaving tomorrow",
        match: ["is sleeping"],
      },
    );
    assert.deepStrictEqual(
      lemmas(englishCards, "en_en", "is", "She is sleeping."),
      ["be + -ing", "is"],
    );
  });

  it("has a meaning for each form of be", () => {
    const gloss = (word: string, context: string) =>
      firstCard(englishCards, "en_en", word, context)?.gloss;
    assert.match(gloss("was", "He was waiting.")!, /at the time/);
    assert.match(gloss("been", "I have been waiting.")!, /started earlier/);
    assert.match(gloss("be", "He must be sleeping.")!, /^for something going/);
    assert.match(gloss("He's", "He's sleeping.")!, /^for what is going on/);
    assert.match(gloss("He’s", "He’s sleeping.")!, /^for what is going on/);
  });

  it("reaches over not, adverbs and a question's subject", () => {
    assert.deepStrictEqual(match("is", "He is not really sleeping."), [
      "is",
      "sleeping",
    ]);
    assert.deepStrictEqual(match("isn't", "Isn't he sleeping?"), [
      "Isn't",
      "sleeping",
    ]);
    assert.deepStrictEqual(match("is", "Why is the old man waiting there?"), [
      "is",
      "waiting",
    ]);
  });

  it("takes the verb right after who, or a subject written with be", () => {
    assert.deepStrictEqual(match("is", "Who is waiting there?"), [
      "is waiting",
    ]);
    assert.deepStrictEqual(match("He's", "He's sleeping?"), ["He's sleeping"]);
  });

  it("doesn't take an adjective, a noun or the verb itself", () => {
    for (const context of [
      "The film is interesting.",
      "This is the building.",
      "Where is the building?",
      "Why is building so slow?",
      "What is the man's building made of?",
      "The man is old, waiting for rain.",
      "The problem is the man waiting there.",
      "All he does is sing.",
      "He is old.",
    ]) {
      assert.strictEqual(match("is", context), undefined, context);
    }
  });

  it("leaves going to with a verb to its phrase", () => {
    assert.strictEqual(match("is", "It is going to rain."), undefined);
    assert.deepStrictEqual(match("is", "He is going to the building."), [
      "is going",
    ]);
  });

  it("shows nothing on the verb, or without the sentence", () => {
    assert.strictEqual(match("sleeping", "She is sleeping."), undefined);
    assert.deepStrictEqual(lemmas(englishCards, "en_en", "is"), ["is"]);
  });
});
