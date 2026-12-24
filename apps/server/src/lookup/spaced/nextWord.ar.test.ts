import { assert, describe, it } from "@effect/vitest";
import { lookupWord } from "../lookup.ts";
import { arabic } from "../testing/arabic.ts";
import { languageOf } from "../testing/dictionary.ts";

const first = (word: string, context: string) =>
  lookupWord(arabic, languageOf("ar_en"), word, context).entries[0]?.lemma;

describe("words spelled alike, by the word after", () => {
  it('opens on "who" before a verb and on "from" before a noun', () => {
    assert.strictEqual(first("من", "هذا من يكتب"), "مَنْ");
    assert.strictEqual(first("من", "هذا من المدرسة"), "مِنْ");
    assert.strictEqual(first("من", "هذا من"), "مِنْ");
  });

  it("passes over a negation, and not over punctuation", () => {
    assert.strictEqual(first("من", "هذا من لم يكتب"), "مَنْ");
    assert.strictEqual(first("من", "هذا من، يكتب"), "مِنْ");
  });

  it("asks a verb that may be a noun for no answer", () => {
    // شعر is "hair" and "he felt".
    assert.strictEqual(first("من", "هذا من شعر"), "مِنْ");
  });

  it('opens on "who" where it opens a question', () => {
    assert.strictEqual(first("من", "من المدرسة؟"), "مَنْ");
    assert.strictEqual(first("من", "من المدرسة. كتاب؟"), "مِنْ");
    assert.strictEqual(first("من", "من أين؟"), "مِنْ");
  });

  it("reads a word with another written before it", () => {
    assert.strictEqual(first("ومن", "كتاب ومن يكتب"), "مَنْ");
  });

  it('opens on "yet" where nothing follows it', () => {
    assert.strictEqual(first("بعد", "لم يكتب بعد."), "بَعْدُ");
    assert.strictEqual(first("بعد", "بعد المدرسة"), "بَعْدَ");
  });

  it("reads لما by where it stands", () => {
    assert.strictEqual(first("لما", "لو وجد هذا لما كتب"), "لَمَا");
    assert.strictEqual(first("لما", "لما كتبوا هذا"), "لَمَّا");
    assert.strictEqual(first("لما", "ينتظر لما كتبوا"), "لِمَا");
  });

  it("tells a cup of from Cuba", () => {
    assert.strictEqual(first("كوبا", "يطلب كوبا من هذا"), "كُوب");
    assert.strictEqual(first("كوبا", "يعيش في كوبا"), "كُوبَا");
  });
});
