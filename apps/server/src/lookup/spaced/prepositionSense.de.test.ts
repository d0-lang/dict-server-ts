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
});
