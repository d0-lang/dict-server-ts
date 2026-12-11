import { assert, describe, it } from "@effect/vitest";
import { lemmas } from "../testing/dictionary.ts";
import { french } from "../testing/french.ts";

describe("phrases looked up whole", () => {
  it("find the phrase with a word in another form", () => {
    for (const word of ["moyens de transports", "moyen de transports"]) {
      assert.deepStrictEqual(lemmas(french, "fr_en", word), [
        "moyen de transport",
      ]);
    }
  });

  it("leave a phrase with entries as written alone", () => {
    assert.deepStrictEqual(lemmas(french, "fr_en", "moyens de transport"), [
      "moyen de transport",
    ]);
  });

  it("never open on one of the phrase's words", () => {
    assert.deepStrictEqual(lemmas(french, "fr_en", "moyens de homme"), []);
  });
});
