import { assert, describe, it } from "@effect/vitest";
import { formatReadings, parseReadings, readingLabels } from "./formGrammar.ts";

const NUMBERS = new Set(["sg", "pl"]);
const CASES = ["nom", "gen", "dat", "acc", "ins", "prep", "loc"];

describe("form grammar", () => {
  it("reads and writes what a form is", () => {
    for (const text of [
      "gen sg, acc sg",
      "я:dat, я:prep",
      "он:gen after-prep",
      "+acc, +prep, +loc",
    ]) {
      assert.strictEqual(formatReadings(parseReadings(text, NUMBERS)), text);
    }
    assert.deepStrictEqual(parseReadings("он:gen after-prep", NUMBERS), [
      { of: "он", case: "gen", tags: ["after-prep"] },
    ]);
    assert.deepStrictEqual(parseReadings(null, NUMBERS), []);
  });

  it("labels cases of one number together, in the language's order", () => {
    const labels = (text: string) =>
      readingLabels(parseReadings(text, NUMBERS), CASES);
    assert.deepStrictEqual(labels("acc sg, gen sg"), ["gen/acc sg"]);
    assert.deepStrictEqual(labels("gen sg, nom pl, acc pl"), [
      "gen sg",
      "nom/acc pl",
    ]);
    assert.deepStrictEqual(labels("я:dat, я:prep"), ["dat/prep"]);
    assert.deepStrictEqual(labels("+acc, +prep, +loc"), ["+acc/prep/loc"]);
  });
});
