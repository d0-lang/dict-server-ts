import { assert, describe, it } from "@effect/vitest";
import { lookupWord } from "../lookup.ts";
import { arabic } from "../testing/arabic.ts";
import { languageOf } from "../testing/dictionary.ts";
import { misspelledResult } from "./misspellings.ts";

const read = (word: string, context?: string) => {
  const { entries, segments } = lookupWord(
    arabic,
    languageOf("ar_en"),
    word,
    context,
  );
  return {
    first: entries[0]?.lemma,
    segments: segments?.map(({ text }) => text),
  };
};

describe("words written with a common mistake", () => {
  it("finds the word meant, alone and inside a sentence", () => {
    assert.strictEqual(read("إنتظر").first, "اِنْتَظَرَ");
    assert.strictEqual(read("إنتظر", "لم إنتظر").first, "اِنْتَظَرَ");
  });

  it("gives the parts as the text spells them", () => {
    assert.deepStrictEqual(read("والمدرسه"), {
      first: "مَدْرَسَة",
      segments: ["و", "ال", "مدرسه"],
    });
    // The alef of an indefinite object, on a plural that takes none.
    assert.deepStrictEqual(read("وكتبا").segments, ["و", "كتبا"]);
  });

  it("leaves a word that has an entry, and one nothing fits", () => {
    assert.strictEqual(read("كتابه").first, "كِتَاب");
    assert.strictEqual(read("إبستين").first, undefined);
  });

  it("corrects a letter once before throughout the word", () => {
    const rules = [{ written: "ى", meant: "ي" }].map((rule) => ({
      atStart: false,
      atEnd: false,
      ...rule,
    }));
    const tried = (word: string) => {
      const spellings: Array<string> = [];
      misspelledResult(rules, word, (spelling) => {
        spellings.push(spelling);
        return { entries: [] };
      });
      return spellings;
    };
    assert.deepStrictEqual(tried("ىحيى"), ["يحيى", "يحيي"]);
    assert.deepStrictEqual(tried("ىوم"), ["يوم"]);
  });
});
