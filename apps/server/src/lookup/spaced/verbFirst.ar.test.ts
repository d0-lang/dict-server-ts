import { assert, describe, it } from "@effect/vitest";
import { lookupWord } from "../lookup.ts";
import { arabic } from "../testing/arabic.ts";
import { languageOf } from "../testing/dictionary.ts";

const first = (word: string, context: string) =>
  lookupWord(arabic, languageOf("ar_en"), word, context).entries[0]?.lemma;

describe("a verb opening the sentence (context.verbFirst)", () => {
  it("opens on the verb spelled like a noun", () => {
    assert.strictEqual(first("طلب", "طلب المعلم الكتاب"), "طَلَبَ");
    assert.strictEqual(first("طلب", "هذا طلب المعلم"), "طَلَب");
  });

  it("does so with and written before it, and after a question word", () => {
    assert.strictEqual(first("وطلب", "وطلب المعلم الكتاب"), "طَلَبَ");
    assert.strictEqual(first("طلب", "هل طلب المعلم الكتاب؟"), "طَلَبَ");
  });

  it("not with an ending written on: his request", () => {
    assert.strictEqual(first("طلبه", "طلبه كبير"), "طَلَب");
  });

  it("not on a verb hardly anyone writes", () => {
    assert.strictEqual(first("عام", "عام كبير"), "عَام");
  });

  it("not where the word is an adjective", () => {
    assert.strictEqual(first("سهل", "سهل جدا"), "سَهْل");
  });
});
