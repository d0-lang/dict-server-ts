import { assert, describe, it } from "@effect/vitest";
import { languageOf } from "../testing/dictionary.ts";
import { contextRules } from "./contextRules.ts";

describe("a reflexive entry's lemma", () => {
  it("has the pronoun at its verb, also in a phrase", () => {
    for (const [pair, lemma, is] of [
      ["es_en", "acostarse", true],
      ["es_en", "darse cuenta", true],
      ["es_en", "dar cuenta", false],
      ["it_en", "farsi carico", true],
      ["it_en", "fare", false],
      ["fr_en", "se passer", true],
      ["fr_en", "s'évanouir", true],
      ["fr_en", "passer", false],
    ] as const) {
      assert.strictEqual(
        contextRules(languageOf(pair)).isReflexiveLemma(lemma),
        is,
        lemma,
      );
    }
  });
});
