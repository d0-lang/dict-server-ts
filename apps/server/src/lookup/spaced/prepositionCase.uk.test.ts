import { assert, describe, it } from "@effect/vitest";
import { lookupWord } from "../lookup.ts";
import { languageOf } from "../testing/dictionary.ts";
import { ukrainian } from "../testing/ukrainian.ts";

/** The labels of the entry with `lemma` for `word` in `context`. */
const labels = (lemma: string, word: string, context?: string) =>
  lookupWord(ukrainian, languageOf("uk_en"), word, context).entries.find(
    (entry) => entry.lemma === lemma,
  )?.labels;

describe("case labels", () => {
  it("shows what the form is, one label per reading, after the headword's grammar", () => {
    assert.deepStrictEqual(labels("брат", "братові"), [
      "m",
      "anim",
      "dat sg",
      "loc sg",
    ]);
    assert.deepStrictEqual(labels("брат", "брате"), ["m", "anim", "voc sg"]);
    assert.deepStrictEqual(labels("мені", "мені"), ["dat", "loc"]);
  });

  it("narrows them to the cases the preposition before takes", () => {
    assert.deepStrictEqual(labels("брат", "брата", "Це для брата."), [
      "m",
      "anim",
      "gen sg",
    ]);
    // Past an adjective.
    assert.deepStrictEqual(labels("брат", "брата", "Це для нового брата."), [
      "m",
      "anim",
      "gen sg",
    ]);
    assert.deepStrictEqual(labels("брат", "братові", "Це було при братові."), [
      "m",
      "anim",
      "loc sg",
    ]);
    assert.deepStrictEqual(labels("стіл", "столу", "Підійди до столу."), [
      "m",
      "inan",
      "gen sg",
    ]);
    // A preposition with several cases keeps those the form can be in.
    assert.deepStrictEqual(labels("брат", "брата", "У брата є машина."), [
      "m",
      "anim",
      "gen sg",
      "acc sg",
    ]);
    // With none before, `братові` stays a dative or a locative.
    assert.deepStrictEqual(labels("брат", "братові", "Дай братові книгу."), [
      "m",
      "anim",
      "dat sg",
      "loc sg",
    ]);
  });
});
