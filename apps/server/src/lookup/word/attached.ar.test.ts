import { assert, describe, it } from "@effect/vitest";
import { lookupWord } from "../lookup.ts";
import { arabic } from "../testing/arabic.ts";
import { languageOf } from "../testing/dictionary.ts";

const read = (word: string) => {
  const { entries, segments } = lookupWord(arabic, languageOf("ar_en"), word);
  return {
    entries: entries.map(({ lemma, pos }) => `${lemma} ${pos}`),
    segments: segments?.map(({ text, entries }) => [text, entries ?? []]),
  };
};

describe("words written onto a word", () => {
  it("shows the word first, then each short word, a segment each", () => {
    assert.deepStrictEqual(read("وبكتابه"), {
      entries: ["كِتَاب NOUN", "وَـ CCONJ", "بِـ ADP", "ـهُ DET"],
      segments: [
        ["و", [1]],
        ["ب", [2]],
        ["كتاب", [0]],
        ["ه", [3]],
      ],
    });
  });

  it("explains an ending by the word it is on: his on a noun, him on a verb", () => {
    assert.deepStrictEqual(read("كتابه").entries.slice(0, 2), [
      "كِتَاب NOUN",
      "ـهُ DET",
    ]);
    assert.deepStrictEqual(read("وجده").entries.slice(0, 2), [
      "وَجَدَ VERB",
      "ـهُ PRON",
    ]);
  });

  it("finds the word where the ending changes its last letter", () => {
    assert.deepStrictEqual(read("مدرسته").segments, [
      ["مدرست", [0, 1]],
      ["ه", [2]],
    ]);
    assert.strictEqual(read("مدرسته").entries[0], "مَدْرَسَة NOUN");
    assert.strictEqual(read("كتبوه").entries[0], "كَتَبَ VERB");
  });

  it("splits the article where the spelling merges it", () => {
    assert.deepStrictEqual(read("للكتاب").segments, [
      ["ل", [1]],
      ["ل", [2]],
      ["كتاب", [0]],
    ]);
  });

  it("reads a word whole where that is the more common reading", () => {
    const found = read("وجد");
    assert.strictEqual(found.segments, undefined);
    assert.deepStrictEqual(found.entries, ["وَجَدَ VERB", "جَدّ NOUN"]);
  });

  it("reads a word the grammar file lists whole, and as the longest listed one before an ending", () => {
    assert.strictEqual(read("لأن").segments, undefined);
    // ل and أنه is another reading: it goes with the word, after its own.
    assert.deepStrictEqual(read("لأنه"), {
      entries: ["لِأَنَّ SCONJ", "ـهُ PRON", "أَنَّ SCONJ"],
      segments: [
        ["لأن", [0, 2]],
        ["ه", [1]],
      ],
    });
    assert.strictEqual(read("كله").entries[0], "كُلّ DET");
  });

  it("splits a word Wiktionary lists as a form that leaves the ending out", () => {
    assert.deepStrictEqual(read("عليه").entries, ["عَلَى ADP", "ـهُ PRON"]);
  });

  it("reads my friend, not the two friends of, but keeps the teachers of", () => {
    assert.deepStrictEqual(read("صديقي").entries, ["صَدِيق NOUN", "ـِي DET"]);
    assert.strictEqual(read("ولصديقي").segments?.length, 4);
    assert.strictEqual(read("معلمي").segments, undefined);
  });
});

describe("the most common word first", () => {
  it("never reads a word with an article as a verb first", () => {
    assert.strictEqual(read("الخارج").entries[0], "خَارِج NOUN");
    assert.strictEqual(read("والخارج").entries[0], "خَارِج NOUN");
    assert.strictEqual(read("خارج").entries[0], "خَرَجَ VERB");
  });

  it("reads a letter by itself as the grammar file's word, not a prefix", () => {
    assert.strictEqual(read("م").entries[0], "م NOUN");
  });

  it("puts a form of a common word before a rare word spelled so", () => {
    assert.deepStrictEqual(read("كبيرة").entries, [
      "كَبِير ADJ",
      "كَبِيرَة NOUN",
    ]);
  });

  it("finds a word however its vowels are written", () => {
    assert.strictEqual(read("كَبِيرَةٌ").entries[0], "كَبِير ADJ");
  });
});
