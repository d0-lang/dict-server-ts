import { assert, describe, it } from "@effect/vitest";
import { firstCard } from "../testing/dictionary.ts";
import { ukrainianCards } from "../testing/ukrainian.ts";

const card = (word: string, context: string) =>
  firstCard(ukrainianCards, "uk_en", word, context);
const lemma = (word: string, context: string) => card(word, context)?.lemma;

describe("Ukrainian construction cards", () => {
  it("shows the card for the pronoun in the slot", () => {
    assert.deepStrictEqual(card("звати", "Як тебе звати?"), {
      lemma: "тебе звати",
      gloss: "your name is",
      match: ["тебе звати"],
    });
    assert.strictEqual(
      lemma("потрібна", "Нам потрібна допомога."),
      "нам треба",
    );
  });

  it("takes у or в before the slot, and the н-form after it", () => {
    assert.deepStrictEqual(card("є", "В мене є сестра."), {
      lemma: "у мене є",
      gloss: "I have",
      match: ["В мене є"],
    });
    assert.strictEqual(lemma("є", "У нього є час."), "у нього є");
    assert.strictEqual(lemma("є", "Є у тебе хвилинка?"), "у тебе є");
    assert.strictEqual(lemma("є", "Ще в мене тут є книга."), "у мене є");
  });

});
