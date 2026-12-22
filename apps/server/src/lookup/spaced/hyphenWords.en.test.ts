import { assert, describe, it } from "@effect/vitest";
import { lemmas } from "../testing/dictionary.ts";
import { english } from "../testing/english.ts";

describe("English hyphenated words", () => {
  it("shows the hyphenated word a clicked part belongs to, then the part", () => {
    assert.deepStrictEqual(
      lemmas(english, "en_en", "built", "It has a built-in clock."),
      ["built-in", "build"],
    );
  });

  it("shows the part alone where nothing joins it", () => {
    assert.deepStrictEqual(
      lemmas(english, "en_en", "built", "They built in the valley."),
      ["build"],
    );
  });
});
