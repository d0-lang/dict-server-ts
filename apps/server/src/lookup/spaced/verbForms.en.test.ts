import { assert, describe, it } from "@effect/vitest";
import { firstCard, lemmas } from "../testing/dictionary.ts";
import { englishCards } from "../testing/english.ts";

/** The card's headword and what it covers, or neither. */
const card = (word: string, context: string) => {
  const found = firstCard(englishCards, "en_en", word, context);
  return found && `${found.lemma}: ${found.match.join(" … ")}`;
};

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
      "Where is the man's building?",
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

describe("English be + past participle", () => {
  const made = (words: string) => `be + past participle: ${words}`;

  it("shows what be means before one", () => {
    assert.strictEqual(card("is", "It is made of wood."), made("is made"));
    assert.strictEqual(card("is", "It is not widely used."), made("is … used"));
    assert.strictEqual(card("be", "It can be put here."), made("be put"));
    assert.strictEqual(
      card("was", "When was the building built?"),
      made("was … built"),
    );
  });

  it("goes with the word right before it", () => {
    const context = "It is being built.";
    assert.strictEqual(card("is", context), "be + -ing: is being");
    assert.strictEqual(card("being", context), made("being built"));
  });

  it("doesn't take a state, or a noun's participle", () => {
    for (const context of [
      "He is tired.",
      "There are broken windows.",
      "What is a broken building?",
      "He makes what they are.",
    ]) {
      const word = context.includes(" are") ? "are" : "is";
      assert.strictEqual(card(word, context), undefined, context);
    }
    assert.deepStrictEqual(
      lemmas(englishCards, "en_en", "I'm", "I'm done with it."),
      ["I'm"],
    );
  });

  it("tells used to cut from used to the cold", () => {
    assert.strictEqual(
      card("is", "This is used to break wood."),
      made("is used"),
    );
    assert.strictEqual(card("am", "I am used to the rain."), undefined);
  });
});

describe("English be + to", () => {
  it("shows a plan after a person", () => {
    assert.strictEqual(
      card("is", "She is to start on Monday."),
      "be + to: is to start",
    );
    assert.strictEqual(card("am", "How am I to win?"), "be + to: am … to win");
    assert.strictEqual(
      card("were", "They were not to start."),
      "be + to: were … to start",
    );
  });

  it("doesn't after a noun, but for a passive", () => {
    assert.strictEqual(card("is", "The goal is to win."), undefined);
    assert.strictEqual(
      card("is", "The building is to be divided."),
      "be + to: is to be",
    );
  });

  it("doesn't take a noun after to, or an if", () => {
    assert.strictEqual(card("was", "He was to a man."), undefined);
    assert.strictEqual(card("were", "If they were to win."), undefined);
  });
});
