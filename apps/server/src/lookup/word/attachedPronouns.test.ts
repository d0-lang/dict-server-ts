import { assert, describe, it } from "@effect/vitest";
import {
  dictionary,
  languageOf,
  lemmas,
  type Word,
} from "../testing/dictionary.ts";
import { lookupWord } from "../lookup.ts";

/** A verb whose forms are what `grammar` says (none for `""`). */
const verb = (
  lemma: string,
  grammar: Readonly<Record<string, string>>,
): Word => [
  lemma,
  "VERB",
  Object.keys(grammar),
  [`[${lemma}]`],
  "verb",
  undefined,
  undefined,
  Object.fromEntries(Object.entries(grammar).filter(([, text]) => text !== "")),
];

const pronouns = (...words: ReadonlyArray<string>): ReadonlyArray<Word> =>
  words.map((word) => [word, "PRON"]);

const spanish = dictionary([
  verb("ver", { verlo: "", viendo: "=-ing" }),
  verb("darse", { da: "=3rd person, =or command", dame: "=command" }),
  verb("dar", {
    da: "=3rd person, =or command",
    dame: "=command",
    dámelo: "=command",
    dale: "=command",
  }),
  verb("comer", { come: "=3rd person, =or command", cómeme: "=command" }),
  verb("quedar", { queda: "=3rd person, =or command", quédate: "=command" }),
  verb("quedarse", { queda: "=3rd person, =or command", quédate: "=command" }),
  verb("hablar", {
    habla: "=3rd person, =or command",
    hablase: "=1st person/3rd person",
  }),
  verb("irse", { vámonos: "" }),
  ["dale", "INTJ", [], ["OK"]],
  ["comida", "NOUN", ["comidas"], ["food"]],
  ...pronouns("me", "te", "se", "lo", "la", "las", "le", "nos", "os"),
]);

const italian = dictionary([
  verb("usare", { usarlo: "", usando: "=-ing" }),
  verb("dire", { dimmi: "=command", di: "" }),
  verb("fare", {
    fa: "=3rd person, =or command",
    fate: "=2nd person plural, =or command",
    fatelo: "=command",
  }),
  verb("dare", { da: "", dammelo: "=command" }),
  verb("porre", {}),
  verb("usarsi", {}),
  ...pronouns("mi", "ti", "me", "te", "lo", "la", "ne"),
]);

const parts = (
  db: typeof spanish,
  pair: string,
  word: string,
): ReadonlyArray<string> | undefined =>
  lookupWord(db, languageOf(pair), word).segments?.map(({ text }) => text);

describe("attachedPronouns", () => {
  it("splits a Spanish verb and the pronouns written onto it", () => {
    assert.deepStrictEqual(lemmas(spanish, "es_en", "verlo"), ["ver", "lo"]);
    assert.deepStrictEqual(parts(spanish, "es_en", "verlo"), ["ver", "lo"]);
    assert.deepStrictEqual(parts(spanish, "es_en", "Dámelo"), [
      "Dá",
      "me",
      "lo",
    ]);
    // `vamos` without its s: the longer pronoun, not `os`.
    assert.deepStrictEqual(parts(spanish, "es_en", "vámonos"), ["vámo", "nos"]);
    // One pronoun, though what is left ends like another.
    assert.deepStrictEqual(parts(spanish, "es_en", "cómeme"), ["cóme", "me"]);
  });

  it("splits a form the dictionary doesn't have where a verb form is left", () => {
    assert.deepStrictEqual(lemmas(spanish, "es_en", "viéndola"), ["ver", "la"]);
    assert.deepStrictEqual(lemmas(italian, "it_en", "usandola"), [
      "usare",
      "la",
    ]);
    assert.deepStrictEqual(lemmas(italian, "it_en", "porlo"), ["porre", "lo"]);
  });

  it("puts the reflexive first where the pronoun is its subject's own", () => {
    assert.deepStrictEqual(lemmas(spanish, "es_en", "quédate"), [
      "quedarse",
      "quedar",
      "te",
    ]);
    // Another's, so only the plain verb; or either's, so both.
    assert.deepStrictEqual(lemmas(spanish, "es_en", "dame"), ["dar", "me"]);
    assert.deepStrictEqual(lemmas(italian, "it_en", "usarmi"), [
      "usare",
      "usarsi",
      "mi",
    ]);
  });

  it("keeps an interjection before the split, and other forms whole", () => {
    assert.deepStrictEqual(lemmas(spanish, "es_en", "dale"), [
      "dale",
      "dar",
      "le",
    ]);
    // "I, he or she spoke", not habla + se.
    assert.isUndefined(parts(spanish, "es_en", "hablase"));
    assert.isUndefined(parts(spanish, "es_en", "comidas"));
  });

  it("splits an Italian verb whose spelling the pronoun changed", () => {
    assert.deepStrictEqual(parts(italian, "it_en", "usarlo"), ["usar", "lo"]);
    assert.deepStrictEqual(parts(italian, "it_en", "dimmi"), ["dim", "mi"]);
    assert.deepStrictEqual(parts(italian, "it_en", "dammelo"), [
      "dam",
      "me",
      "lo",
    ]);
    // fate + lo, not fa + te + lo.
    assert.deepStrictEqual(parts(italian, "it_en", "fatelo"), ["fate", "lo"]);
  });
});
