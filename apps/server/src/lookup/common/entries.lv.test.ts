import { assert, describe, it } from "@effect/vitest";
import { lemmas } from "../testing/dictionary.ts";
import { latvian } from "../testing/latvian.ts";

describe("a Latvian form's entries", () => {
  it("puts a word Tēzaurs gives no part of speech after the word it is a form of", () => {
    assert.deepStrictEqual(lemmas(latvian, "lv_lv", "tika"), ["tikt", "tika"]);
  });
});
