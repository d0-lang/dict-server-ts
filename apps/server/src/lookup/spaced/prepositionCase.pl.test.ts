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
  it("shows what the form is, one label per reading (from three, per number), after the headword's grammar", () => {
    assert.deepStrictEqual(labels("kobieta", "kobiety"), [
      "f",
      "gen sg",
      "nom/acc pl",
    ]);
    assert.deepStrictEqual(labels("kobieta", "kobieto"), ["f", "voc sg"]);
    assert.deepStrictEqual(labels("mnie", "mnie"), ["gen/dat/acc/loc"]);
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
      "gen sg",
      "nom/acc pl",
    ]);
  });
});

describe("of two nouns, the one a preposition can take first", () => {
  const first = (word: string, context: string) =>
    lookupWord(polish, languageOf("pl_en"), word, context).entries[0]?.lemma;

  it("goes by the preposition", () => {
    assert.strictEqual(first("tata", "To dla tata."), "tato");
    assert.strictEqual(first("tata", "To mój tata."), "tata");
  });

  it("not by one that is part of an adverb, nor past a year", () => {
    assert.strictEqual(first("tata", "To po prostu tata."), "tata");
    assert.strictEqual(first("tata", "W 2006 tata był tu."), "tata");
  });

  it("keeps a name written as one", () => {
    assert.strictEqual(first("Stanach", "Jestem w Stanach."), "Stanach");
    assert.strictEqual(first("stanach", "Jestem w stanach."), "stan");
  });
});

describe("a preposition with a line per case", () => {
  const gloss = (word: string, context: string) =>
    lookupWord(polish, languageOf("pl_en"), word, context).entries[0]
      ?.senses[0]!.glosses[0];

  it("opens on the case of the noun after it, the commoner of two spelled alike", () => {
    assert.strictEqual(gloss("na", "Dom na stole."), "on");
  });

  it("takes what is counted for the accusative, after a number or a word like one", () => {
    assert.strictEqual(gloss("za", "Kupił to za dziesięć złotych."), "for");
    assert.strictEqual(gloss("za", "Kupił to za kilka złotych."), "for");
  });

  it("takes a determiner alone for its own case", () => {
    assert.strictEqual(gloss("za", "Dobrze za to, że ma dom."), "for");
  });

  it("takes an adjective alone for the noun it is too, not a possessive for its pronoun", () => {
    assert.strictEqual(gloss("z", "Dom ze złota, z złota."), "from");
    assert.strictEqual(gloss("z", "Dom z jego nieznanym."), "with");
  });

  it("doesn't read a name as a noun spelled the same", () => {
    assert.strictEqual(gloss("z", "Jestem z Mary."), "with");
    assert.strictEqual(gloss("z", "Jestem z mary."), "from");
  });
});
