import { assert, describe, it } from "@effect/vitest";
import { dictionary, lemmas } from "../testing/dictionary.ts";

const german = dictionary([
  ["Hast", "NOUN"],
  ["haben", "AUX", ["hast"]],
  ["du", "PRON"],
]);
const first = (word: string, context: string) =>
  lemmas(german, "de_en", word, context)[0];

describe("a verb before what is spelled alike", () => {
  it("opens a clause before its subject", () => {
    assert.strictEqual(first("Hast", "Hast du Zeit?"), "haben");
    assert.strictEqual(first("Hast", "Hast macht müde."), "Hast");
  });
});
