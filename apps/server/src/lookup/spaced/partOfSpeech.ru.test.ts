import { assert, describe, it } from "@effect/vitest";
import { lookupWord } from "../lookup.ts";
import { dictionary, languageOf, type Word } from "../testing/dictionary.ts";

/** A line of the grammar file. */
const line = (lemma: string, pos: Word[1], gloss: string): Word => [
  lemma,
  pos,
  [],
  [gloss],
  "grammar",
];

const db = dictionary([
  line("есть", "AUX", "there is"),
  ["есть", "VERB", ["ел", "ем"], ["to eat"]],
  ["есть", "INTJ"],
  line("пока", "SCONJ", "while"),
  line("пока", "ADV", "for now"),
  line("нет", "PART", "no"),
  line("нет", "VERB", "there is no"),
  ["нет", "INTJ"],
  ["нет", "ADV"],
  ["трудно", "ADV", [], ["with difficulty"]],
  ["трудно", "ADJ", [], ["it is hard"]],
  ["Рождество", "PROPN", [], ["Christmas"]],
  ["рождество", "NOUN", [], ["birth"]],
  ["я", "PRON"],
  ["он", "PRON"],
  ["мы", "PRON"],
  ["его", "PRON"],
  ["её", "PRON"],
  ["хотеть", "VERB", ["хочу"]],
  ["спать", "VERB", ["спал"]],
  ["отложить", "VERB", ["отложу"]],
  ["праздновать", "VERB", ["празднуем"]],
  ["сказать", "VERB"],
  ["дышать", "VERB", ["дышит"]],
  ["кафе", "NOUN"],
  ["здесь", "ADV"],
  ["дома", "ADV"],
]);

const first = (word: string, context: string) => {
  const [entry] = lookupWord(db, languageOf("ru_en"), word, context).entries;
  return `${entry?.lemma} ${entry?.pos}`;
};

describe("the word's part of speech in a Russian sentence", () => {
  it("tells an infinitive from a grammar line spelled like it", () => {
    assert.strictEqual(first("есть", "Я хочу есть."), "есть VERB");
    assert.strictEqual(first("есть", "Здесь есть кафе."), "есть AUX");
  });

  it("tells apart an adverb and a conjunction with a line each", () => {
    assert.strictEqual(first("Пока", "Пока он спал, я ел."), "пока SCONJ");
    assert.strictEqual(first("пока", "Я её пока отложу."), "пока ADV");
  });

  it("tells the answer from the verb", () => {
    assert.strictEqual(first("Нет", "Нет."), "нет PART");
    assert.strictEqual(first("нет", "Его нет дома."), "нет VERB");
  });

  it("puts the short adjective of a sentence first", () => {
    assert.strictEqual(first("Трудно", "Трудно сказать."), "трудно ADJ");
    assert.strictEqual(first("трудно", "Он трудно дышит."), "трудно ADV");
  });

  it("keeps a name written as one before the noun it is made of", () => {
    assert.strictEqual(
      first("Рождество", "Мы празднуем Рождество."),
      "Рождество PROPN",
    );
  });
});
