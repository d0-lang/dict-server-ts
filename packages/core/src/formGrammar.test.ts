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
      "=plural",
      "=past, =cond",
    ]) {
      assert.strictEqual(formatReadings(parseReadings(text, NUMBERS)), text);
    }
    assert.deepStrictEqual(parseReadings("он:gen after-prep", NUMBERS), [
      { of: "он", case: "gen", tags: ["after-prep"] },
    ]);
    assert.deepStrictEqual(parseReadings(null, NUMBERS), []);
    assert.deepStrictEqual(parseReadings("=plural", NUMBERS), [
      { label: "plural", tags: [] },
    ]);
  });

  it("labels each reading, in the language's order of cases", () => {
    const labels = (text: string) =>
      readingLabels(parseReadings(text, NUMBERS), CASES);
    assert.deepStrictEqual(labels("acc sg, gen sg"), ["gen sg", "acc sg"]);
    assert.deepStrictEqual(labels("gen sg, nom pl, acc pl"), [
      "nom pl",
      "gen sg",
      "acc pl",
    ]);
    assert.deepStrictEqual(labels("я:dat, я:prep"), ["dat", "prep"]);
    // What a preposition takes is in its senses, not a label.
    assert.deepStrictEqual(labels("+acc, +prep, +loc"), []);
    // A label with no case comes after the case labels, as given.
    assert.deepStrictEqual(labels("=plural"), ["plural"]);
    assert.deepStrictEqual(labels("=past, dat"), ["dat", "past"]);
  });
});
