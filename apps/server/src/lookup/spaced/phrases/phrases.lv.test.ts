import { assert, describe, it } from "@effect/vitest";
import { lemmas } from "../../testing/dictionary.ts";
import { latvian } from "../../testing/latvian.ts";

describe("phrases with a placeholder", () => {
  it("lets a placeholder stand for any word in its place", () => {
    assert.deepStrictEqual(
      lemmas(latvian, "lv_en", "pēdās", "Viņš gāja tēva pēdās."),
      ["iet kāda pēdās", "pēda"],
    );
    assert.deepStrictEqual(
      lemmas(latvian, "lv_en", "gāja", "Viņš gāja tēva pēdās."),
      ["iet kāda pēdās", "iet"],
    );
  });

  it("doesn't give the phrase for the word in the placeholder's place", () => {
    assert.deepStrictEqual(
      lemmas(latvian, "lv_en", "tēva", "Viņš gāja tēva pēdās."),
      ["tēvs"],
    );
  });

  it("needs a word for a placeholder inside the phrase", () => {
    assert.deepStrictEqual(
      lemmas(latvian, "lv_en", "maizi", "Viņš ēda maizi."),
      ["maize"],
    );
    assert.deepStrictEqual(
      lemmas(latvian, "lv_en", "maizi", "Viņš ēda tēva maizi."),
      ["ēst kāda maizi", "maize"],
    );
  });

  it("may leave out a placeholder at the end, whose word goes elsewhere", () => {
    assert.deepStrictEqual(
      lemmas(latvian, "lv_en", "roku", "Viņš pakratīja tēvam roku."),
      ["pakratīt roku kādam", "roka"],
    );
  });

  it("reads the placeholder as itself in a phrase of one other word", () => {
    assert.deepStrictEqual(lemmas(latvian, "lv_en", "tur", "Viņa tur dzied."), [
      "tur",
    ]);
    assert.deepStrictEqual(lemmas(latvian, "lv_en", "tur", "Kāds tur dzied."), [
      "kāds tur",
      "tur",
    ]);
  });
});
