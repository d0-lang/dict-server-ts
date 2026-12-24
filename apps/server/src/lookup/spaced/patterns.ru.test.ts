import { assert, describe, it } from "@effect/vitest";
import {
  dictionary,
  firstCard,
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
  ]),
  "ru",
);

const card = (word: string, context: string) =>
  firstCard(db, "ru_en", word, context)?.lemma;

describe("Russian constructions of words", () => {
  it("take the infinitive they ask for", () => {
    assert.strictEqual(
      card("чтобы", "Он пришёл, чтобы помочь."),
      "чтобы + verb",
    );
    assert.isUndefined(card("чтобы", "Я хочу, чтобы ты пришёл."));
  });

  it("tell a time from a place, and leave a clicked noun its own meaning", () => {
    assert.strictEqual(card("в", "Он пришёл в пятницу."), "в + day or time");
    assert.isUndefined(card("в", "Он пришёл в школу."));
    assert.isUndefined(card("пятницу", "Он пришёл в пятницу."));
  });

  it("tell what something costs from where it stands", () => {
    assert.strictEqual(card("стоит", "Сколько стоит билет?"), "сколько стоит");
    assert.isUndefined(card("стоит", "Машина стоит здесь."));
  });
});
