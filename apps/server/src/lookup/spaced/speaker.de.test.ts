import { assert, describe, it } from "@effect/vitest";
import { lookupWord } from "../lookup.ts";
import { dictionary, languageOf } from "../testing/dictionary.ts";

const german = dictionary([
  [
    "finden",
    "VERB",
    ["find", "finde"],
    ["to find"],
    "verb",
    undefined,
    undefined,
    { find: "=command" },
  ],
  ["ich", "PRON"],
  ["das", "PRON"],
  ["gut", "ADJ"],
]);
const labels = (context: string) =>
  lookupWord(german, languageOf("de_en"), "find", context).entries[0]!
    .forms?.[0]?.labels;

describe("a German verb without its ending", () => {
  it("is no command where the speaker does it", () => {
    for (const context of [
      "Das find ich gut.",
      "Ich find das gut.",
      "Weil ich das gut find.",
    ]) {
      assert.isUndefined(labels(context), context);
    }
  });

  it("is a command without ich in its clause", () => {
    assert.deepStrictEqual(labels("Find das!"), ["command"]);
    assert.deepStrictEqual(labels("Gut, ich und das, find das!"), ["command"]);
  });
});
