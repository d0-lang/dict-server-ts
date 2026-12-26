import { assert, describe, it } from "@effect/vitest";
import { lookupWord } from "../lookup.ts";
import { languageOf } from "../testing/dictionary.ts";
import { ukrainianReadings } from "../testing/ukrainian.ts";

const first = (word: string, context: string) =>
  lookupWord(ukrainianReadings, languageOf("uk_en"), word, context).entries[0]
    ?.senses[0]!.glosses[0];

describe("words spelled alike, by where they stand", () => {
  it("reads що by the words before its comma", () => {
    assert.strictEqual(first("що", "Знаю, що брат хворий."), "that");
    assert.strictEqual(first("що", "Ти чув, що брат хворий?"), "that");
    assert.strictEqual(first("що", "Кажу про те, що брат хворий."), "that");
    assert.strictEqual(first("що", "Роби те, що хочеш."), "what");
    assert.strictEqual(first("що", "Знаю, що робити."), "what");
    assert.strictEqual(first("що", "Що це?"), "what");
  });

  it("reads його as his before a noun with its words, not before an adverb", () => {
    assert.strictEqual(first("його", "Його брат тут."), "his");
    assert.strictEqual(first("його", "Його хворий брат тут."), "his");
    assert.strictEqual(first("його", "Поклади його сюди."), "him");
    assert.strictEqual(first("його", "Знаю його."), "him");
  });

  it("reads може as maybe where a clause opens, and мати as to have after wanting", () => {
    const maybe = "maybe, perhaps";
    assert.strictEqual(first("може", "Може, брат тут."), maybe);
    assert.strictEqual(first("може", "Може брат тут."), maybe);
    assert.strictEqual(first("може", "Він тут, а може ні."), maybe);
    assert.strictEqual(first("може", "Може робити."), "can, may");
    assert.strictEqual(first("може", "Брат може все."), "can, may");
    assert.strictEqual(first("мати", "Хочу мати роботу."), "to have");
    assert.strictEqual(first("мати", "Його мати тут."), "mother");
    assert.strictEqual(first("мати", "Хочу, щоб мати робила це."), "mother");
  });

  it("reads щоб as that after wanting", () => {
    assert.strictEqual(first("щоб", "Хочу, щоб брат був тут."), "that, for");
    assert.strictEqual(first("щоб", "Він тут, щоб робити."), "in order to");
  });
});

describe("a form several words share (`usualWords`)", () => {
  it("opens on the word it nearly always is", () => {
    assert.strictEqual(first("жила", "Вона жила тут."), "to live");
    assert.strictEqual(first("роботу", "Знаю роботу."), "work");
  });

  it("tells two headwords apart by their stress", () => {
    assert.strictEqual(first("сім'я", "Його сім'я тут."), "family");
  });
});
