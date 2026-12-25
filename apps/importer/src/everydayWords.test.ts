import { languageCodes } from "@dict/core/language";
import { assert, describe, it } from "@effect/vitest";
import { loadEverydayWords, parseEverydayWords } from "./everydayWords.ts";

describe("everydayWords.tsv", () => {
  it("reads a word and its part of speech a line", () => {
    assert.deepStrictEqual(
      parseEverydayWords("# comment\n\nمِلْح\tNOUN\nنَامَ\tVERB\n", "test"),
      [
        { lemma: "مِلْح", pos: "NOUN" },
        { lemma: "نَامَ", pos: "VERB" },
      ],
    );
  });

  it("reads the word it comes before", () => {
    assert.deepStrictEqual(
      parseEverydayWords("فَعَلَ\tVERB\tفَعَّلَ", "test"),
      [{ lemma: "فَعَلَ", pos: "VERB", before: "فَعَّلَ" }],
    );
  });

  it("refuses a line it can't read, and one listed twice", () => {
    const parse = (text: string) => () => parseEverydayWords(text, "test");
    assert.throws(parse("مِلْح"), /test:1: unknown part of speech/);
    assert.throws(parse("مِلْح\tSALT"), /unknown part of speech SALT/);
    assert.throws(parse("مِلْح\tNOUN\tمُلِحّ\tsalt"), /expected a word/);
    assert.throws(parse("مِلْح\tNOUN\nمِلْح\tNOUN"), /test:2: .*twice/);
  });

  it("reads every language's file", () => {
    for (const code of languageCodes()) loadEverydayWords(code);
    assert.isAbove(loadEverydayWords("ar").length, 0);
  });
});
