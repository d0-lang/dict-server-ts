import { assert, describe, it } from "@effect/vitest";
import { lookupWord } from "../lookup.ts";
import { dictionary, languageOf, type Word } from "../testing/dictionary.ts";

const word = (
  lemma: string,
  pos: Word[1],
  forms: Readonly<Record<string, string>>,
): Word => [
  lemma,
  pos,
  Object.keys(forms),
  [lemma],
  "",
  undefined,
  undefined,
  forms,
];

const db = dictionary([
  word("книга", "NOUN", {
    книги: "gen sg, nom plural, acc plural",
    книг: "gen plural",
  }),
  word("время", "NOUN", { время: "nom sg, acc sg" }),
  word("новый", "ADJ", { новые: "=plural" }),
  ["новый", "ADJ", ["новой"]],
  word("мои", "DET", { мои: "=plural" }),
  word("все", "DET", { все: "=plural" }),
  ["из", "ADP"],
]);

const labels = (clicked: string, context: string) =>
  lookupWord(db, languageOf("ru_en"), clicked, context).entries.find(
    (entry) => entry.pos === "NOUN",
  )?.labels;

describe("a noun after a plural", () => {
  it("is plural, whatever else its form can be", () => {
    assert.deepStrictEqual(labels("книги", "Вот новые книги."), [
      "nom plural",
      "acc plural",
    ]);
    assert.deepStrictEqual(labels("книги", "Вот мои новые книги."), [
      "nom plural",
      "acc plural",
    ]);
  });

  it("keeps its readings after a word that isn't one, or past a break", () => {
    const all = ["gen sg", "nom/acc plural"];
    assert.deepStrictEqual(labels("книги", "Нет новой книги."), all);
    assert.deepStrictEqual(labels("книги", "Они новые, книги."), all);
    assert.deepStrictEqual(labels("книги", "Вот книги."), all);
  });

  it("keeps what it has where it is no plural", () => {
    assert.deepStrictEqual(labels("время", "Он все время спит."), [
      "nom sg",
      "acc sg",
    ]);
  });
});
