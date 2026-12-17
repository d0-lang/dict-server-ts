import { assert, describe, it } from "@effect/vitest";
import { lookupWord } from "../lookup.ts";
import { languageOf } from "../testing/dictionary.ts";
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
      "gen pl",
      "acc pl",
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
      [{ labels: ["m", "anim", "nom pl"], glosses: ["friend", "other"] }],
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
    // (`в 2 дома` is gen sg): the nominative and genitive stay too.
    assert.deepStrictEqual(labels("дом", "дома", "Он вошёл в 2 дома."), [
      "m",
      "inan",
      "nom pl",
      "gen sg",
      "acc pl",
    ]);
    // A preposition that takes none of the form's cases leaves them all.
    assert.deepStrictEqual(labels("дом", "дома", "Иду к дома."), [
      "m",
      "inan",
      "nom pl",
      "gen sg",
      "acc pl",
    ]);
  });
});
