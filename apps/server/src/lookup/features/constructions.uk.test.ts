import { assert, describe, it } from "@effect/vitest";
import { firstCard } from "../testing/dictionary.ts";
import { ukrainianCards } from "../testing/ukrainian.ts";

const card = (word: string, context: string) =>
  firstCard(ukrainianCards, "uk_en", word, context);
const lemma = (word: string, context: string) => card(word, context)?.lemma;

describe("Ukrainian construction cards", () => {
  it("shows the card for the pronoun in the slot", () => {
    assert.deepStrictEqual(card("подобається", "Тобі подобається ця пісня?"), {
      lemma: "тобі подобається",
      gloss: "you like",
      match: ["Тобі подобається"],
    });
    assert.strictEqual(lemma("звати", "Як тебе звати?"), "тебе звати");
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
    assert.strictEqual(lemma("немає", "У нього немає часу."), "у нього немає");
    assert.strictEqual(lemma("є", "Є у тебе хвилинка?"), "у тебе є");
    assert.strictEqual(lemma("є", "Ще в мене тут є книга."), "у мене є");
  });

  it("gives the age card its number", () => {
    assert.strictEqual(lemma("років", "Мені двадцять років."), "мені … років");
    assert.strictEqual(
      lemma("років", "Нам двадцять років тому сказали."),
      undefined,
    );
  });

  it("gives a feeling its own gloss", () => {
    assert.strictEqual(card("холодно", "Мені холодно.")?.gloss, "I'm cold");
    assert.strictEqual(lemma("холодно", "Сьогодні холодно."), undefined);
  });
});
