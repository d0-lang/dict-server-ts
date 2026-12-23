import { assert, describe, it } from "@effect/vitest";
import { lookupWord } from "./lookup.ts";
import { dictionary, languageOf } from "./testing/dictionary.ts";

const masc = [
  "libro",
  "sale",
  "sì",
  "whisky",
  "studente",
  "zio",
  "psicologo",
  "gnomo",
  "yogurt",
  "iato",
  "shampoo",
  "amico",
  "io",
  "uomo",
  "hotel",
  "hacker",
  "SMS",
  "smalto",
  "chef",
  "chilo",
];
const fem = ["casa", "acqua", "università", "iena", "stazione", "hostess"];
const both = ["cantante", "stilista", "artista"];
const italian = dictionary([
  ...masc.map((l) => [l, "NOUN", [], [l], "noun", "Gender=Masc"] as const),
  ...fem.map((l) => [l, "NOUN", [], [l], "noun", "Gender=Fem"] as const),
  ...both.map((l) => [l, "NOUN", [], [l], "noun", "Gender=Masc,Fem"] as const),
  ["pantaloni", "NOUN", [], ["trousers"], "noun", "Gender=Masc|Number=Ptan"],
  ["l'", "DET", [], ["the"], "grammar"],
  ["i pro e i contro", "NOUN", [], ["pros and cons"], "noun", "Gender=Masc"],
]);

const headword = (word: string) => {
  const [entry] = lookupWord(italian, languageOf("it_en"), word).entries;
  return [entry?.lemma, ...(entry?.labels ?? [])].join(" ");
};

describe("Italian headwords", () => {
  it("puts il or la into the lemma, which shows the gender", () => {
    assert.strictEqual(headword("libro"), "il libro");
    assert.strictEqual(headword("sale"), "il sale");
    assert.strictEqual(headword("sì"), "il sì");
    assert.strictEqual(headword("whisky"), "il whisky");
    assert.strictEqual(headword("casa"), "la casa");
    assert.strictEqual(headword("stazione"), "la stazione");
    assert.strictEqual(headword("cantante"), "il/la cantante");
  });

  it("writes lo where il doesn't go", () => {
    assert.strictEqual(headword("studente"), "lo studente");
    assert.strictEqual(headword("smalto"), "lo smalto");
    assert.strictEqual(headword("shampoo"), "lo shampoo");
    assert.strictEqual(headword("chef"), "lo chef");
    assert.strictEqual(headword("chilo"), "il chilo");
    assert.strictEqual(headword("zio"), "lo zio");
    assert.strictEqual(headword("psicologo"), "lo psicologo");
    assert.strictEqual(headword("gnomo"), "lo gnomo");
    assert.strictEqual(headword("yogurt"), "lo yogurt");
    assert.strictEqual(headword("iato"), "lo iato");
    assert.strictEqual(headword("stilista"), "lo/la stilista");
  });

  it("writes l' before a vowel, and keeps the gender label", () => {
    assert.strictEqual(headword("acqua"), "l'acqua f");
    assert.strictEqual(headword("università"), "l'università f");
    assert.strictEqual(headword("amico"), "l'amico m");
    assert.strictEqual(headword("uomo"), "l'uomo m");
    assert.strictEqual(headword("io"), "l'io m");
    assert.strictEqual(headword("hotel"), "l'hotel m");
    assert.strictEqual(headword("artista"), "l'artista m/f");
    assert.strictEqual(headword("iena"), "la iena");
  });

  it("gives only the label where the article isn't settled, or it is plural", () => {
    assert.strictEqual(headword("SMS"), "SMS m");
    assert.strictEqual(headword("hacker"), "hacker m");
    assert.strictEqual(headword("hostess"), "hostess f");
    assert.strictEqual(headword("pantaloni"), "pantaloni m pl");
    assert.strictEqual(headword("i pro e i contro"), "i pro e i contro m");
  });

  it("finds a headword by its article", () => {
    assert.strictEqual(headword("lo studente"), "lo studente");
    assert.strictEqual(headword("lo/la stilista"), "lo/la stilista");
    assert.strictEqual(headword("l'acqua"), "l'acqua f");
  });
});
