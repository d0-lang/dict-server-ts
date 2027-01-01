import { assert, describe, it } from "@effect/vitest";
import { dedupeLinks } from "./links.ts";

describe("two links to the same word", () => {
  it("are an alternative form's if either is", () => {
    const link = { form: "harnasić", lemma: "bić się", sourcePos: "verb" };
    const altOf = { ...link, altOf: true as const };
    assert.deepStrictEqual(dedupeLinks([link, altOf]), [altOf]);
    assert.deepStrictEqual(dedupeLinks([altOf, link]), [altOf]);
  });
});
