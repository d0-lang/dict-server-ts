import { assert, describe, it } from "@effect/vitest";
import {
  dictionary,
  firstCard,
  useCard,
  withConstructions,
} from "../testing/dictionary.ts";
import { pronouns } from "../testing/russian.ts";

const db = withConstructions(
  dictionary([
    ...pronouns,
    ["чтобы", "SCONJ"],
    ["помочь", "VERB"],
    ["прийти", "VERB", ["пришёл", "пришел"]],
    ["хотеть", "VERB", ["хочу"]],
    ["в", "ADP"],
    ["пятница", "NOUN", ["пятницу"]],
    ["школа", "NOUN", ["школу"]],
    ["стоять", "VERB", ["стоит"]],
    ["сколько", "PRON"],
    ["билет", "NOUN"],
    ["машина", "NOUN"],
    ["здесь", "ADV"],
    ["вы́йти", "VERB", ["вышел"]],
    ["заплати́ть", "VERB", ["заплатил"]],
    ["сесть", "VERB", ["сел"]],
    ["за", "ADP"],
    ["это", "PRON"],
    ["себя́", "PRON", ["собой"]],
    [
      "дверь",
      "NOUN",
      ["дверью"],
      ["door"],
      "noun",
      undefined,
      undefined,
      { дверь: "nom sg, acc sg", дверью: "ins sg" },
    ],
    ["держа́ться", "VERB", ["держался"]],
    ["руль", "NOUN"],
    ["стол", "NOUN"],
    ["рука́", "NOUN", ["руку"]],
    ["камень", "NOUN"],
    ["час", "NOUN"],
    ["до", "ADP"],
  ]),
  "ru",
);

const card = (word: string, context: string) =>
  firstCard(db, "ru_en", word, context)?.lemma;

/** The card after the word's core meaning. */
const use = (word: string, context: string) =>
  useCard(db, "ru_en", word, context)?.gloss?.split(",")[0];

describe("Russian constructions of words", () => {
  it("take the infinitive they ask for", () => {
    assert.strictEqual(card("чтобы", "Он пришёл, чтобы помочь."), "чтобы");
    assert.isUndefined(card("чтобы", "Я хочу, чтобы ты пришёл."));
  });

  it("tell a time from a place, and leave a clicked noun its own meaning", () => {
    assert.isUndefined(card("в", "Он пришёл в пятницу."));
    assert.strictEqual(use("в", "Он пришёл в пятницу."), "on");
    assert.isUndefined(use("в", "Он пришёл в школу."));
    assert.isUndefined(card("пятницу", "Он пришёл в пятницу."));
  });

  it("tell the ways of за apart, all titled за", () => {
    const gloss = (context: string) => use("за", context);
    assert.strictEqual(gloss("Он вышел за дверь."), "behind");
    assert.isUndefined(gloss("Он заплатил за дверь."));
    // The verb nearest to it says which.
    assert.isUndefined(gloss("Он сел, вышел и заплатил за стол."));
    assert.strictEqual(gloss("Он держался за руль."), "by");
    assert.strictEqual(gloss("Он сел за руль."), "at");
    assert.isUndefined(gloss("Он вышел заплатить за дверь."));
    assert.strictEqual(gloss("Он сел за стол."), "at");
    assert.strictEqual(gloss("Он взял её за руку."), "by");
    assert.strictEqual(gloss("Он пришёл за час."), "in");
    // за itself comes first: right here, where the card isn't.
    assert.isUndefined(card("за", "Он заплатил за час."));
    assert.strictEqual(card("за", "Он пришёл за час до школы."), "за … до");
    assert.strictEqual(card("за", "Что это за камень?"), "что … за");
    assert.isUndefined(card("за", "Что это за собой ведёт?"));
    assert.isUndefined(card("за", "Что это за дверью?"));
  });

  it("tell what something costs from where it stands", () => {
    assert.strictEqual(card("стоит", "Сколько стоит билет?"), "сколько стоит");
    assert.isUndefined(card("стоит", "Машина стоит здесь."));
  });
});
