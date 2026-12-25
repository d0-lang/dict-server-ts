import { assert, describe, it } from "@effect/vitest";
import { lookupWord } from "../lookup.ts";
import {
  dictionary,
  grammarLine,
  languageOf,
  withConstructions,
  type Word,
} from "../testing/dictionary.ts";
import { pronouns } from "../testing/polish.ts";

/** A word whose forms have a case. */
const inCase = (lemma: string, form: string, grammar: string): Word => [
  lemma,
  "NOUN",
  [form],
  undefined,
  "noun",
  undefined,
  undefined,
  { [form]: grammar },
];

const polish = withConstructions(
  dictionary([
    ...pronouns,
    [
      "wyjść",
      "VERB",
      ["wyszła"],
      ["to walk out", { gloss: "to get married", takes: ["za+acc"] }],
    ],
    [
      "zwrócić",
      "VERB",
      ["zwrócił"],
      ["to give back", { gloss: "to turn", takes: ["po+acc"] }],
    ],
    [
      "zwrócić się",
      "VERB",
      ["zwrócić", "zwrócił"],
      [
        "to be returned",
        { gloss: "to request", takes: ["o"] },
        { gloss: "to turn to", takes: ["do"] },
      ],
    ],
    ["zły", "ADJ", [], ["bad", { gloss: "angry", takes: ["na+acc"] }]],
    grammarLine("za", "ADP", "+acc"),
    grammarLine("za", "ADP", "+ins"),
    grammarLine("na", "ADP", "+acc"),
    grammarLine("na", "ADP", "+loc"),
    ["do", "ADP"],
    ["o", "ADP"],
    ["i", "CCONJ"],
    ["wczoraj", "ADV"],
    ["wrócić", "VERB", ["wróciła"]],
    ["wpływ", "NOUN"],
    inCase("kolega", "kolegę", "acc sg"),
    inCase("kolega", "kolegą", "ins sg"),
    inCase("godzina", "godzinę", "acc sg"),
    inCase("dziecko", "dzieci", "nom pl, acc pl"),
    inCase("pomoc", "pomoc", "nom sg, acc sg"),
    inCase("szef", "szefa", "gen sg, acc sg"),
  ]),
  "pl",
);

/** The first sense of the entry with `lemma`. */
const opens = (lemma: string, word: string, context?: string) =>
  lookupWord(polish, languageOf("pl_en"), word, context).entries.find(
    (entry) => entry.lemma === lemma,
  )?.senses[0]?.glosses[0];

describe("the sense a preposition after the word says is meant", () => {
  const wyszła = (context?: string) => opens("wyjść", "wyszła", context);

  it("comes first, with the case it asks for", () => {
    assert.strictEqual(wyszła("Wyszła za kolegę."), "to get married");
    assert.strictEqual(wyszła("Wyszła wczoraj za kolegę."), "to get married");
    assert.strictEqual(wyszła("Wyszła za kolegą."), "to walk out");
    assert.strictEqual(wyszła("Wyszła wczoraj."), "to walk out");
    assert.strictEqual(wyszła(), "to walk out");
  });

  it("not where the preposition is another word's", () => {
    // `za + time` has it: "left in an hour".
    assert.strictEqual(wyszła("Wyszła za godzinę."), "to walk out");
    assert.strictEqual(wyszła("Wyszła i wróciła za kolegę."), "to walk out");
    assert.strictEqual(wyszła("Wyszła, za kolegę."), "to walk out");
  });

  it("not after an adjective's noun", () => {
    assert.strictEqual(opens("zły", "zły", "Jest zły na dzieci."), "angry");
    assert.strictEqual(opens("zły", "zły", "Ma zły wpływ na dzieci."), "bad");
  });

  it("goes by the nearest, on a reflexive too", () => {
    const zwrócił = (context: string) =>
      opens("zwrócić się", "zwrócił", context);
    assert.strictEqual(zwrócił("Zwrócił się do szefa o pomoc."), "to turn to");
    assert.strictEqual(zwrócił("Zwrócił się o pomoc."), "to request");
  });
});
