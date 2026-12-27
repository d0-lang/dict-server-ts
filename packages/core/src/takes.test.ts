import { assert, describe, it } from "@effect/vitest";
import { parseTaken } from "./takes.ts";

describe("what after a word says one of its senses is meant", () => {
  it("reads the preposition, its case, and the nouns", () => {
    assert.deepStrictEqual(parseTaken("za"), {
      preposition: "za",
      sure: false,
    });
    assert.deepStrictEqual(parseTaken("^an"), {
      preposition: "an",
      first: true,
      sure: false,
    });
    assert.deepStrictEqual(parseTaken("za+acc!:someone,ktoś"), {
      preposition: "za",
      case: "acc",
      sure: true,
      object: { not: false, someone: true, lemmas: new Set(["ktoś"]) },
    });
    assert.deepStrictEqual(parseTaken("na+acc:-ucho"), {
      preposition: "na",
      case: "acc",
      sure: false,
      object: { not: true, someone: false, lemmas: new Set(["ucho"]) },
    });
  });

  it("takes nothing else", () => {
    for (const wrong of ["", "+acc", "za+", "za!", "za+acc:", "za acc"]) {
      assert.isUndefined(parseTaken(wrong));
    }
  });
});
