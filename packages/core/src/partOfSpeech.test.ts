import { assert, describe, it } from "@effect/vitest";
import { features, MAX_FEATURES, ROWS, wordsOf } from "./partOfSpeech.ts";

/** The row of a feature's text, as the weights were trained with. */
const row = (text: string): number => {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 15;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  return (h >>> 0) & (ROWS - 1);
};

describe("a word's features", () => {
  it("have the rows of their texts, which the models were trained with", () => {
    const known: Record<string, string> = { je: "PRON", bois: "NOUN/VERB" };
    const sentence = wordsOf(
      ["Je", "bois", "à", "Paris", "."],
      (word) => known[word] ?? "",
    );
    const out = new Int32Array(MAX_FEATURES);
    const rowsOf = (i: number, before: string, before2: string) => [
      ...out.subarray(0, features(sentence, i, before, before2, out)),
    ];
    assert.deepStrictEqual(
      rowsOf(1, "PRON", "<s>"),
      [
        "bias",
        "word bois",
        "end3 ois",
        "end2 is",
        "start bo",
        "shape a false",
        "known NOUN/VERB",
        "previous je",
        "next à",
        "previous word je bois",
        "word next bois à",
        "previous2 <s> je",
        "next2 à paris",
        "tag PRON",
        "tags <s> PRON",
        "tag word PRON bois",
        "tag known PRON NOUN/VERB",
        "tags known <s> PRON NOUN/VERB",
        "known next NOUN/VERB ",
        "tag known next PRON NOUN/VERB ",
        "next known ",
        "known next end NOUN/VERB à",
        "previous end known je NOUN/VERB",
        "previous known je NOUN/VERB",
        "next word known à NOUN/VERB",
      ].map(row),
    );
    // The ends of the sentence, and a word shorter than its endings.
    assert.includeMembers(
      rowsOf(4, "PROPN", "ADP"),
      [
        "word .",
        "end3 .",
        "shape . false",
        "next </s>",
        "known next end  /s>",
        "previous end known ris ",
      ].map(row),
    );
    assert.includeMembers(
      rowsOf(0, "<s>", "<s>"),
      ["shape C true", "previous <s>", "known next PRON NOUN/VERB"].map(row),
    );
  });
});
