import { assert, describe, it } from "@effect/vitest";
import { lookupWord } from "../lookup.ts";
import { dictionary, languageOf, type Word } from "../testing/dictionary.ts";
import { russian } from "../testing/russian.ts";

/** The labels of the entry with `lemma` for `word` in `context`. */
const labels = (lemma: string, word: string, context?: string) =>
  lookupWord(russian, languageOf("ru_en"), word, context).entries.find(
    (entry) => entry.lemma === lemma,
  )?.labels;

describe("case labels", () => {
  it("shows what the form is, one label per reading, after the headword's grammar", () => {
    assert.deepStrictEqual(labels("брат", "брата"), [
      "m",
      "anim",
      "gen sg",
      "acc sg",
    ]);
    assert.deepStrictEqual(labels("брат", "братьев"), [
      "m",
      "anim",
      "gen plural",
      "acc plural",
    ]);
    assert.deepStrictEqual(labels("мне", "мне"), ["dat", "prep"]);
    // What a preposition takes is in its senses.
    assert.deepStrictEqual(labels("у", "у"), undefined);
  });

  it("keeps two etymologies of a word one entry, with what the form is in either", () => {
    const entries = lookupWord(
      russian,
      languageOf("ru_en"),
      "друзья",
    ).entries.filter((entry) => entry.lemma === "друг");
    assert.deepStrictEqual(
      entries.map((entry) => ({
        labels: entry.labels,
        glosses: entry.senses.map((sense) => sense.glosses[0]),
      })),
      [{ labels: ["m", "anim", "nom plural"], glosses: ["friend", "other"] }],
    );
  });

  it("narrows them to the cases the preposition before takes", () => {
    assert.deepStrictEqual(labels("брат", "брата", "Я вижу брата."), [
      "m",
      "anim",
      "gen sg",
      "acc sg",
    ]);
    assert.deepStrictEqual(labels("дом", "дома", "Мы стояли у дома."), [
      "m",
      "inan",
      "gen sg",
    ]);
    // Past an adjective, and past `его`, a pronoun first and a determiner too.
    assert.deepStrictEqual(
      labels("дом", "дома", "Мы стояли у большого дома."),
      ["m", "inan", "gen sg"],
    );
    assert.deepStrictEqual(
      labels("брат", "брата", "У его брата есть машина."),
      ["m", "anim", "gen sg"],
    );
    // Where the preposition takes the accusative, a number decides the case
    // (`в 2 дома` is gen sg): the genitive stays too.
    assert.deepStrictEqual(labels("дом", "дома", "Он вошёл в 2 дома."), [
      "m",
      "inan",
      "gen sg",
      "acc plural",
    ]);
    // A preposition that takes none of the form's cases leaves them all.
    assert.deepStrictEqual(labels("дом", "дома", "Иду к дома."), [
      "m",
      "inan",
      "gen sg",
      "nom/acc plural",
    ]);
  });
});

describe("a preposition with a line for each case", () => {
  const line = (gloss: string, grammar: string): Word => [
    "в",
    "ADP",
    [],
    [gloss],
    "grammar",
    undefined,
    undefined,
    { в: grammar },
  ];
  const noun = (
    lemma: string,
    forms: Readonly<Record<string, string>>,
  ): Word => [
    lemma,
    "NOUN",
    Object.keys(forms),
    [lemma],
    "",
    undefined,
    undefined,
    forms,
  ];
  const db = dictionary([
    line("in", "+prep"),
    line("to", "+acc"),
    noun("школа", { школе: "dat sg, prep sg", школу: "acc sg" }),
    noun("час", { часов: "gen plural" }),
    ["старый", "ADJ", ["старую", "старой"]],
    ["пять", "NUM"],
    [
      "её",
      "PRON",
      [],
      ["her"],
      "grammar",
      undefined,
      undefined,
      { её: "она:gen, она:acc" },
    ],
    ["её", "DET", [], ["her"], "grammar"],
    noun("пластика", { пластика: "nom sg" }),
    noun("пластик", { пластика: "gen sg" }),
    [
      "из",
      "ADP",
      [],
      ["from"],
      "grammar",
      undefined,
      undefined,
      { из: "+gen" },
    ],
  ]);
  const first = (context: string) =>
    lookupWord(db, languageOf("ru_en"), "в", context).entries.find(
      (entry) => entry.pos === "ADP",
    )?.senses[0]?.glosses[0];

  it("opens on the one its noun is in", () => {
    assert.strictEqual(first("Он в школе."), "in");
    assert.strictEqual(first("Он идёт в школу."), "to");
    assert.strictEqual(first("Он идёт в старую школу."), "to");
  });

  it("takes the accusative before a number that decides the noun's case", () => {
    assert.strictEqual(first("Он пришёл в пять часов."), "to");
    assert.strictEqual(first("Он пришёл в 5 часов."), "to");
  });

  it("looks past a possessive that is a pronoun elsewhere", () => {
    assert.strictEqual(first("Он в её школе."), "in");
    assert.strictEqual(first("Он идёт в её школу."), "to");
  });

  it("puts the noun that can be in its case first", () => {
    const lemma = (context: string) =>
      lookupWord(db, languageOf("ru_en"), "пластика", context).entries[0]
        ?.lemma;
    assert.strictEqual(lemma("Это из пластика."), "пластик");
    assert.strictEqual(lemma("Это пластика."), "пластика");
  });

  it("keeps the lines' order where nothing says the case", () => {
    assert.strictEqual(first("Он живёт в Орле."), "in");
  });
});
