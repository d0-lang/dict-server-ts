import { assert, describe, it } from "@effect/vitest";
import { pairLabels } from "./labels.ts";
import { lookupWord } from "./lookup.ts";
import { dictionary, languageOf } from "./testing/dictionary.ts";

const noun = (lemma: string, features: string) =>
  [lemma, "NOUN", [], [lemma], "noun", features] as const;

const french = dictionary([
  noun("chien", "Gender=Masc"),
  noun("maison", "Gender=Fem"),
  noun("journaliste", "Gender=Masc,Fem"),
  noun("eau", "Gender=Fem"),
  noun("élève", "Gender=Masc,Fem"),
  noun("homme", "Elision=Elides|Gender=Masc"),
  noun("héros", "Elision=NoElision|Gender=Masc"),
  noun("haricot", "Elision=Elides,NoElision|Gender=Masc"),
  noun("hacker", "Gender=Masc"),
  noun("yaourt", "Elision=NoElision|Gender=Masc"),
  noun("yoga", "Gender=Masc"),
  noun("ytterbium", "Gender=Masc"),
  noun("ouistiti", "Gender=Masc"),
  noun("ouïe", "Gender=Fem"),
  noun("gens", "Gender=Masc|Number=Ptan"),
  noun("la majeur", "Gender=Masc"),
  noun("l'art pour l'art", "Gender=Masc"),
  noun("un contre un", "Gender=Masc"),
  ["le", "DET", ["l'"], ["the"], "det"],
  noun("une", "Gender=Fem"),
  ["être", "VERB", [], ["to be"], "verb"],
  noun("être", "Gender=Masc"),
  ["est", "AUX", [], ["is (être)"], "grammar"],
  ["la une", "ADV", [], ["on the front page"], "adv"],
  ["la tête la première", "ADV", ["tête la première"], ["headfirst"], "adv"],
  noun("ouillage", "Gender=Masc"),
  noun(
    "trouble du déficit de l'attention avec ou sans hyperactivité",
    "Elision=Elides|Gender=Masc",
  ),
]);

french.$client.run(
  "UPDATE senses SET see = '[\"être\"]' WHERE entry_id = (SELECT id FROM entries WHERE lemma = 'est')",
);

const headword = (word: string) => {
  const [entry] = lookupWord(french, languageOf("fr_en"), word).entries;
  return [entry?.lemma, ...(entry?.labels ?? [])].join(" ");
};

describe("French headwords", () => {
  it("puts le or la into the lemma, which shows the gender", () => {
    assert.strictEqual(headword("chien"), "le chien");
    assert.strictEqual(headword("maison"), "la maison");
    assert.strictEqual(headword("journaliste"), "le/la journaliste");
  });

  it("writes l' before a vowel and mute h, and keeps the gender label", () => {
    assert.strictEqual(headword("eau"), "l'eau f");
    assert.strictEqual(headword("élève"), "l'élève m/f");
    assert.strictEqual(headword("homme"), "l'homme m");
    assert.strictEqual(headword("ytterbium"), "l'ytterbium m");
    assert.strictEqual(headword("ouïe"), "l'ouïe f");
    assert.strictEqual(headword("ouillage"), "l'ouillage m");
  });

  it("doesn't elide before aspirated h and words like it", () => {
    assert.strictEqual(headword("héros"), "le héros");
    assert.strictEqual(headword("haricot"), "le haricot");
    assert.strictEqual(headword("yaourt"), "le yaourt");
    assert.strictEqual(headword("yoga"), "le yoga");
    assert.strictEqual(headword("ouistiti"), "le ouistiti");
    // Wiktionary marks the phrase for hyperactivité.
    assert.strictEqual(
      headword("trouble du déficit de l'attention avec ou sans hyperactivité"),
      "le trouble du déficit de l'attention avec ou sans hyperactivité",
    );
  });

  it("gives no article where the h isn't known, nor to a plural-only noun", () => {
    assert.strictEqual(headword("hacker"), "hacker m");
    assert.strictEqual(headword("gens"), "gens m pl");
  });

  it("adds none to a lemma that starts with one", () => {
    assert.strictEqual(headword("la majeur"), "la majeur m");
    assert.strictEqual(headword("l'art pour l'art"), "l'art pour l'art m");
    assert.strictEqual(headword("un contre un"), "un contre un m");
  });

  it("finds a headword by its article, after an entry spelled so whole", () => {
    assert.strictEqual(headword("la maison"), "la maison");
    assert.strictEqual(headword("l'homme"), "l'homme m");
    assert.deepStrictEqual(
      lookupWord(french, languageOf("fr_en"), "la une").entries.map((e) => [
        e.lemma,
        e.pos,
      ]),
      [
        ["la une", "ADV"],
        ["la une", "NOUN"],
      ],
    );
  });

  it("shows an entry found with and without its article once", () => {
    assert.strictEqual(
      lookupWord(french, languageOf("fr_en"), "la tête la première").entries
        .length,
      1,
    );
  });

  it("links an auxiliary's form to the verb, not the noun spelled alike", () => {
    const [est] = lookupWord(french, languageOf("fr_en"), "est").entries;
    assert.deepStrictEqual(est!.senses[0]!.see, ["être"]);
  });

  it("explains the gender labels", () => {
    const labels = pairLabels(french, languageOf("fr_en"));
    assert.containsAllKeys(labels, ["m", "f", "m/f", "pl"]);
  });
});
