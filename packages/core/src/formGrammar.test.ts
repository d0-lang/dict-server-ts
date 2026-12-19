import { assert, describe, it } from "@effect/vitest";
import {
  formatReadings,
  narrowReadings,
  parseReadings,
  readingLabels,
} from "./formGrammar.ts";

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
      readingLabels(parseReadings(text, NUMBERS), CASES, [...NUMBERS]);
    assert.deepStrictEqual(labels("acc sg, gen sg"), ["gen sg", "acc sg"]);
    assert.deepStrictEqual(labels("gen sg, acc pl"), ["gen sg", "acc pl"]);
    // From three, one per number, singular first.
    assert.deepStrictEqual(labels("gen sg, nom pl, acc pl"), [
      "gen sg",
      "nom/acc pl",
    ]);
    assert.deepStrictEqual(labels("nom pl, gen sg, dat sg, acc pl, loc sg"), [
      "gen/dat/loc sg",
      "nom/acc pl",
    ]);
    assert.deepStrictEqual(labels("я:gen, я:dat, я:acc"), ["gen/dat/acc"]);
    // A case without a number, beside the same case with one, adds nothing.
    assert.deepStrictEqual(labels("ins sg, dat pl, ins"), ["dat pl", "ins sg"]);
    // The same six cases in every number: one label.
    const everyCase = CASES.slice(0, 6).flatMap((kase) => [
      `${kase} sg`,
      `${kase} pl`,
    ]);
    assert.deepStrictEqual(labels(everyCase.join(", ")), ["indeclinable"]);
    // Not when a number lacks one.
    assert.deepStrictEqual(labels(everyCase.slice(0, -1).join(", ")), [
      "nom/gen/dat/acc/ins/prep sg",
      "nom/gen/dat/acc/ins pl",
    ]);
    assert.deepStrictEqual(labels("я:dat, я:prep"), ["dat", "prep"]);
    // What a preposition takes is in its senses, not a label.
    assert.deepStrictEqual(labels("+acc, +prep, +loc"), []);
    // A label with no case comes after the case labels, as given.
    assert.deepStrictEqual(labels("=plural"), ["plural"]);
    assert.deepStrictEqual(labels("=past, dat"), ["dat", "past"]);
  });

  it("narrows readings to the cases a preposition takes", () => {
    const readings = parseReadings("gen sg, acc sg, nom pl", NUMBERS);
    assert.deepStrictEqual(
      formatReadings(narrowReadings(readings, new Set(["gen"]))),
      "gen sg",
    );
    // None taken: all of them.
    assert.strictEqual(narrowReadings(readings, new Set(["dat"])), readings);
  });
});
