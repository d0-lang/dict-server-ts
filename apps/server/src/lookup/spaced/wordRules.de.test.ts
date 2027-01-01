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

const pronouns = dictionary([
  ["sie", "PRON", [], ["she", "her", "they"]],
  ["Sie", "PRON", [], ["you"]],
  [
    "ihr",
    "PRON",
    [],
    ["you", "her, to her"],
    "grammar",
    undefined,
    undefined,
    { ihr: "sie:dat" },
  ],
  ["ihr", "DET", [], ["her, its"]],
  ["Ihr", "DET", [], ["your"]],
  ["die", "DET", [], ["the"]],
  ["die", "PRON", [], ["who, which", "she, they"]],
  ["kommen", "VERB", ["kommt", "kam", "kamen"]],
  ["können", "AUX", ["kann"]],
  ["haben", "AUX", ["habt"]],
  ["sehen", "VERB", ["seht"]],
  ["glauben", "VERB", ["glaubt"]],
  ["finden", "VERB", ["findet"]],
  ["trinken", "VERB", ["trinkt"]],
  ["wir", "PRON"],
  ["dann", "ADV"],
  ["dass", "CCONJ"],
  ["und", "CCONJ"],
  ["mit", "ADP"],
  ["an", "ADP", ["am"]],
  ["schreiben", "VERB", ["schreibt"]],
  ["erklären", "VERB", ["erklärt"]],
  ["Montag", "NOUN"],
  ["Haus", "NOUN"],
  ["Frau", "NOUN"],
]);
const opening = (word: string, context: string) => {
  const [entry] = lookupWord(
    pronouns,
    languageOf("de_en"),
    word,
    context,
  ).entries;
  return [entry?.senses[0]!.glosses[0], ...(entry?.labels ?? [])];
};

describe("German pronouns, by the verb", () => {
  it("reads sie with a plural verb as they, wherever the verb stands", () => {
    for (const context of [
      "sie kamen.",
      "Dann kamen sie.",
      "Wir sehen, dass sie morgen kommen.",
      "Tom kam und sie kamen.",
    ]) {
      assert.deepStrictEqual(opening("sie", context), ["they"], context);
    }
    assert.deepStrictEqual(opening("sie", "Dann kam sie."), ["she"]);
    // `kann` ends in n, and the subject here is `wir`.
    assert.deepStrictEqual(opening("sie", "Dann kann sie kommen."), ["she"]);
    assert.deepStrictEqual(opening("sie", "Wir sehen sie."), ["she"]);
    assert.deepStrictEqual(opening("Sie", "Dann kommen Sie."), ["you"]);
  });

  it("reads ihr as the subject, after a preposition, and before a noun", () => {
    assert.deepStrictEqual(opening("ihr", "Dann kommt ihr."), ["you"]);
    assert.deepStrictEqual(opening("ihr", "Wir kommen mit ihr."), [
      "her, to her",
      "dat",
    ]);
    assert.deepStrictEqual(opening("ihr", "Sie sehen ihr Haus."), ["her, its"]);
    assert.deepStrictEqual(opening("ihr", "Habt ihr Hunger?"), ["you"]);
    // The clause has its subject, or `ihr` is it, and no dative.
    assert.deepStrictEqual(opening("ihr", "Er kann ihr das Haus zeigen."), [
      "her, to her",
      "dat",
    ]);
    assert.deepStrictEqual(opening("ihr", "Wir sehen, wo ihr dann kommt."), [
      "you",
    ]);
    assert.deepStrictEqual(opening("ihr", "Die Frau kam ihr nahe."), [
      "her, to her",
      "dat",
    ]);
    // The verb before it has another subject, but in a question.
    assert.deepStrictEqual(opening("ihr", "Tom glaubt ihr."), [
      "her, to her",
      "dat",
    ]);
    assert.deepStrictEqual(opening("ihr", "Tom findet ihr dort."), ["you"]);
    assert.deepStrictEqual(opening("ihr", "Was für Tee trinkt ihr?"), ["you"]);
    assert.deepStrictEqual(opening("ihr", "So alt wie ihr."), ["you"]);
    assert.deepStrictEqual(opening("ihr", "Seht ihr Tom?"), ["you"]);
    assert.deepStrictEqual(opening("Ihr", "Wir sehen Ihr Haus."), ["your"]);
  });

  it("reads ihr by what else its clause holds", () => {
    for (const context of [
      // No other subject before the verb.
      "Dann schreibt ihr das.",
      "Am Montag schreibt ihr das.",
      "Mir geht es gut. Und ihr?",
      "Wir und ihr kommen.",
      "Kommt, ihr beiden!",
      "Kommt, ihr zwei!",
    ]) {
      assert.deepStrictEqual(opening("ihr", context), ["you"], context);
    }
    for (const context of [
      "Tom schreibt ihr.",
      "Wir kommen mit ihm und ihr.",
      // `erklärt` is a participle here.
      "Tom hat ihr das erklärt.",
      "Tom gab ihr zwei.",
    ]) {
      assert.deepStrictEqual(
        opening("ihr", context),
        ["her, to her", "dat"],
        context,
      );
    }
  });

  it("reads die as who only after a comma", () => {
    assert.deepStrictEqual(opening("die", "Die können kommen."), ["she, they"]);
    assert.deepStrictEqual(opening("die", "Wir sehen Tom, die kommt."), [
      "who, which",
    ]);
  });
});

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

describe("German weiß, by the next word", () => {
  const colours = dictionary([
    ["weiß", "VERB", [], ["knows"]],
    ["weiß", "ADJ", [], ["white"]],
    ["rot", "ADJ"],
    ["und", "CCONJ"],
    ["oder", "CCONJ"],
    ["sein", "VERB", ["ist"]],
    ["ich", "PRON"],
    ["Wand", "NOUN"],
    ["die", "DET"],
  ]);
  const weiß = (context: string) =>
    lookupWord(colours, languageOf("de_en"), "weiß", context).entries[0]?.pos;

  it("is the colour beside another colour, and after is", () => {
    assert.strictEqual(weiß("Die Wand, weiß und rot."), "ADJ");
    assert.strictEqual(weiß("Rot oder weiß?"), "ADJ");
    assert.strictEqual(weiß("Die Wand ist weiß."), "ADJ");
  });

  it("is the verb anywhere else", () => {
    assert.strictEqual(weiß("Ich weiß und ich."), "VERB");
    assert.strictEqual(weiß("Ich weiß."), "VERB");
  });
});
