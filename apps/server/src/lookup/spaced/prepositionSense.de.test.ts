import { assert, describe, it } from "@effect/vitest";
import { lookupWord } from "../lookup.ts";
import { dictionary, languageOf } from "../testing/dictionary.ts";

const german = dictionary([
  [
    "rechnen",
    "VERB",
    ["rechnet"],
    ["to calculate", "to count as", { gloss: "to expect", takes: ["mit"] }],
  ],
  ["mit", "ADP"],
  ["Regen", "NOUN"],
  ["können", "AUX", ["kannst"]],
  [
    "vorbeikommen",
    "VERB",
    [],
    ["to drop by", { gloss: "to get past", takes: ["^an"] }],
  ],
  ["Tor", "NOUN"],
  ["an", "ADP"],
  ["wir", "PRON"],
]);
const second = (word: string, context: string) =>
  lookupWord(german, languageOf("de_en"), word, context).entries[0]!.senses[1]!
    .glosses[0];

describe("a German verb's preposition", () => {
  it("brings up its sense, from before a verb that ends the clause too", () => {
    assert.match(second("rechnet", "Er rechnet mit Regen.")!, /^to expect/u);
    assert.match(
      second("rechnen", "Du kannst mit Regen rechnen.")!,
      /^to expect/u,
    );
    assert.strictEqual(second("rechnen", "Du kannst rechnen."), "to count as");
  });

  it("puts a sense marked with ^ first", () => {
    const opens = (context: string) =>
      lookupWord(german, languageOf("de_en"), "vorbeikommen", context)
        .entries[0]!.senses[0]!.glosses[0];
    assert.strictEqual(
      opens("Wir können an dem Tor vorbeikommen."),
      "to get past",
    );
    assert.strictEqual(opens("Wir können vorbeikommen."), "to drop by");
  });
});
