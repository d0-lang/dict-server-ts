import { assert, describe, it } from "@effect/vitest";
import { lookupWord } from "../lookup.ts";
import { languageOf } from "../testing/dictionary.ts";
import { polish } from "../testing/polish.ts";

/** The labels of the entry with `lemma` for `word` in `context`. */
const labels = (lemma: string, word: string, context?: string) =>
  lookupWord(polish, languageOf("pl_en"), word, context).entries.find(
    (entry) => entry.lemma === lemma,
  )?.labels;

describe("case labels", () => {
  it("shows what the form is, one label per reading, after the headword's grammar", () => {
    assert.deepStrictEqual(labels("kobieta", "kobiety"), [
      "f",
      "nom pl",
      "gen sg",
      "acc pl",
    ]);
    assert.deepStrictEqual(labels("kobieta", "kobieto"), ["f", "voc sg"]);
    assert.deepStrictEqual(labels("mnie", "mnie"), [
      "gen",
      "dat",
      "acc",
      "loc",
    ]);
    // What a preposition takes is in its senses.
    assert.deepStrictEqual(labels("w", "w"), undefined);
  });

  it("narrows them to the cases the preposition before takes", () => {
    assert.deepStrictEqual(labels("dom", "domu", "Jestem w domu."), [
      "m",
      "inan",
      "loc sg",
    ]);
    assert.deepStrictEqual(labels("dom", "domu", "Idę do domu."), [
      "m",
      "inan",
      "gen sg",
    ]);
    assert.deepStrictEqual(labels("kobieta", "kobiety", "To dla kobiety."), [
      "f",
      "gen sg",
    ]);
    // A number in digits may stand between, as a number word may.
    assert.deepStrictEqual(labels("dom", "domu", "Jestem w 1 domu."), [
      "m",
      "inan",
      "loc sg",
    ]);
    // With no preposition before, the sentence alone can't tell.
    assert.deepStrictEqual(labels("kobieta", "kobiety", "Kobiety idą."), [
      "f",
      "nom pl",
      "gen sg",
      "acc pl",
    ]);
  });
});
