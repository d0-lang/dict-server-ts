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
  });

  it("reaches over not, adverbs and a question's subject", () => {
    assert.deepStrictEqual(match("is", "He is not really sleeping."), [
      "is",
      "sleeping",
    ]);
    assert.deepStrictEqual(match("is", "Why is the old man waiting there?"), [
      "is",
      "waiting",
    ]);
  });

  it("comes after what a short form is short for", () => {
    for (const [word, context] of [
      ["He's", "He's sleeping."],
      ["He’s", "He’s sleeping."],
      ["He's", "He's sleeping?"],
      ["Isn't", "Isn't he sleeping?"],
    ] as const) {
      const own = word === "Isn't" ? "isn't" : "he's";
      assert.deepStrictEqual(
        lemmas(englishCards, "en_en", word, context),
        [own, "be + -ing"],
        context,
      );
    }
  });

  it("takes the verb right after who", () => {
    assert.deepStrictEqual(match("is", "Who is waiting there?"), [
      "is waiting",
    ]);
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
