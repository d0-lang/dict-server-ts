import { assert, describe, it } from "@effect/vitest";
import { lookupWord } from "../lookup.ts";
import { dictionary, languageOf } from "../testing/dictionary.ts";

const german = dictionary([
  ["das", "DET", [], ["the"]],
  ["das", "PRON", [], ["that"]],
  ["der", "DET", [], ["the"]],
  ["der", "PRON", [], ["who"]],
  ["zu", "ADP", [], ["towards"]],
  ["zu", "PART", [], ["to"]],
  ["zu", "ADV", [], ["too"]],
  ["wie", "ADV", [], ["how"]],
  ["wie", "CCONJ", [], ["like"]],
  ["als", "CCONJ", [], ["than"]],
  ["als", "SCONJ", [], ["when"]],
  ["schmecken", "VERB", ["schmeckt"]],
  ["gehen", "VERB"],
  ["spät", "ADJ"],
  ["ich", "PRON"],
  ["mich", "PRON"],
  ["Mann", "NOUN"],
  ["Laufen", "NOUN"],
  ["laufen", "VERB"],
  ["kennen", "VERB", ["kennt"]],
  ["Tom", "PROPN"],
]);

const first = (word: string, context: string) =>
  lookupWord(german, languageOf("de_en"), word, context).entries[0]?.senses[0]!
    .glosses[0];

describe("German words spelled alike, by the next word", () => {
  it("reads the article as a pronoun before a verb or a grammar word", () => {
    assert.strictEqual(first("das", "Das schmeckt gut."), "that");
    assert.strictEqual(first("der", "Ein Mann, der mich kennt."), "who");
    // A capital makes `Laufen` a noun.
    assert.strictEqual(first("das", "Das Laufen ist gut."), "the");
  });

  it("reads zu before an infinitive, an adjective and anything else", () => {
    assert.strictEqual(first("zu", "Es ist Zeit zu gehen."), "to");
    assert.strictEqual(first("zu", "Es ist zu spät."), "too");
    assert.strictEqual(first("zu", "Ich gehe zu Tom."), "towards");
  });

  it("reads wie as like before a noun, but not where it opens its clause", () => {
    assert.strictEqual(first("wie", "Er sieht aus wie Tom."), "like");
    assert.strictEqual(first("wie", "Ich weiß, wie Tom denkt."), "how");
  });

  it("reads als as when where it opens a clause", () => {
    assert.strictEqual(first("als", "Es war spät, als ich kam."), "when");
    assert.strictEqual(first("als", "Er ist älter als ich."), "than");
  });
});
