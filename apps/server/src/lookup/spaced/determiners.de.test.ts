import { assert, describe, it } from "@effect/vitest";
import { lookupWord } from "../lookup.ts";
import { dictionary, languageOf, type Word } from "../testing/dictionary.ts";

const noun = (
  lemma: string,
  gender: string,
  gloss: string,
  forms: Readonly<Record<string, string>> = {},
): Word => [
  lemma,
  "NOUN",
  Object.keys(forms).filter((form) => form !== lemma.toLowerCase()),
  [gloss],
  "noun",
  `Gender=${gender}`,
  undefined,
  forms,
];

const german = dictionary([
  noun("Steuer", "Fem", "tax"),
  noun("Steuer", "Neut", "wheel"),
  noun("Leiter", "Fem", "ladder"),
  noun("Leiter", "Masc", "manager", { leiter: "=or plural" }),
  noun("Sklave", "Masc", "slave", { sklaven: "=or plural" }),
  noun("Freund", "Masc", "friend", { freunde: "=plural", freunden: "=plural" }),
  noun("Zeug", "Neut", "stuff", { zeugen: "=plural" }),
  noun("Zeuge", "Masc", "witness", { zeugen: "=or plural" }),
  noun("Ort", "Masc", "place", { orte: "=plural" }),
  noun("Ort", "Neut", "end of a shaft", { orte: "" }),
  noun("Tag", "Masc", "day", { tage: "=plural" }),
  noun("Tag", "Masc", "daylight", { tage: "=plural" }),
  ["Mauern", "PROPN", [], ["a town"]],
  noun("Mauer", "Fem", "wall", { mauern: "=plural" }),
  ["Französisch", "PROPN", [], ["the language"]],
  noun("Französisch", "Neut", "a joke"),
  ["der", "DET", ["die", "dem", "das"]],
  ["ans", "ADP"],
  ["auf", "ADP"],
  ["mit", "ADP"],
  ["mein", "DET", ["meinen"]],
  ["kein", "DET", ["keine"]],
  ["hoch", "ADJ", ["hohen"]],
  ["sein", "VERB", ["ist"]],
]);

const first = (word: string, context: string) => {
  const [entry] = lookupWord(
    german,
    languageOf("de_en"),
    word,
    context,
  ).entries;
  return [entry?.senses[0]!.glosses[0], ...(entry?.labels ?? [])];
};

describe("German nouns after a determiner", () => {
  it("open on the one of its gender", () => {
    assert.deepStrictEqual(first("Steuer", "Tom ist ans Steuer."), ["wheel"]);
    assert.deepStrictEqual(first("Steuer", "Die hohen Steuer."), ["tax"]);
    assert.deepStrictEqual(first("Leiter", "Der Leiter ist da."), ["manager"]);
    assert.deepStrictEqual(first("Leiter", "Er ist auf der Leiter."), [
      "ladder",
    ]);
  });

  it("are singular or plural as it says, and either without one", () => {
    assert.deepStrictEqual(first("Sklaven", "Die Sklaven"), [
      "slave",
      "plural",
    ]);
    assert.deepStrictEqual(first("Sklaven", "auf dem Sklaven"), ["slave"]);
    // One, but after a preposition that takes the dative.
    assert.deepStrictEqual(first("Sklaven", "Tom ist meinen Sklaven"), [
      "slave",
    ]);
    assert.deepStrictEqual(first("Sklaven", "mit meinen Sklaven"), [
      "slave",
      "plural",
    ]);
    assert.deepStrictEqual(first("Zeugen", "Tom ist keinen Zeugen"), [
      "witness",
    ]);
    assert.deepStrictEqual(first("Freunden", "Tom ist meinen Freunden"), [
      "friend",
      "plural",
    ]);
    // A dative plural ends in n.
    assert.deepStrictEqual(first("Leiter", "auf meinen Leiter"), ["manager"]);
    // The old dative is no plural.
    assert.deepStrictEqual(first("Freunde", "auf dem Freunde"), ["friend"]);
    assert.deepStrictEqual(first("Orte", "auf dem Orte"), ["place"]);
    assert.deepStrictEqual(first("Tage", "auf dem Tage"), ["day"]);
    assert.deepStrictEqual(first("Freunde", "Die Freunde"), [
      "friend",
      "plural",
    ]);
    assert.deepStrictEqual(first("Sklaven", "Tom ist Sklaven"), [
      "slave",
      "or plural",
    ]);
  });

  it("are no name after keine or an adjective, but a language is", () => {
    assert.deepStrictEqual(first("Mauern", "Das ist keine Mauern."), [
      "wall",
      "plural",
    ]);
    assert.deepStrictEqual(first("Mauern", "Die hohen Mauern"), [
      "wall",
      "plural",
    ]);
    assert.deepStrictEqual(first("Mauern", "Tom ist in Mauern."), ["a town"]);
    assert.deepStrictEqual(first("Französisch", "Das ist kein Französisch."), [
      "the language",
    ]);
  });
});
