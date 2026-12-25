import { assert, describe, it } from "@effect/vitest";
import { afterArticle, firstVowel, marksAllow } from "./vowelMarks.ts";

const allow = (written: string, lemma: string, pos = "NOUN", plural = false) =>
  marksAllow(written, lemma, { pos, plural });

describe("marksAllow", () => {
  it("says nothing without marks", () => {
    assert.isTrue(allow("قدم", "قَدَم"));
    assert.isTrue(allow("قدم", "قَدَّمَ", "VERB"));
  });

  it("compares the vowels and the doubled letters of a headword", () => {
    assert.isFalse(allow("مَن", "مِنْ", "ADP"));
    assert.isTrue(allow("مَن", "مَنْ", "PRON"));
    assert.isFalse(allow("قدّم", "قَدَم"));
    assert.isTrue(allow("قدّم", "قَدَّمَ", "VERB"));
    // The doubling may be left out, but not another vowel written.
    assert.isFalse(allow("قدِم", "قَدَّمَ", "VERB"));
    assert.isTrue(allow("قدَم", "قَدَّمَ", "VERB"));
    assert.isFalse(allow("الكِتاب", "كُتَّاب"));
    assert.isTrue(allow("الكِتاب", "كِتَاب"));
  });

  it("leaves the last letter's vowel out, but not that it is doubled", () => {
    assert.isTrue(allow("كتابٌ", "كِتَاب"));
    assert.isTrue(allow("مِنَ", "مِنْ", "ADP"));
    assert.isFalse(allow("أنْ", "أَنَّ", "SCONJ"));
    assert.isFalse(allow("أنَّ", "أَنْ", "SCONJ"));
    assert.isTrue(allow("كلُ", "كُلّ", "DET"));
    assert.isTrue(allow("حتَى", "حَتَّى", "ADP"));
  });

  it("tells -an from a long a, however its marks are written", () => {
    for (const written of ["إذًا", "إذاً"]) {
      assert.isTrue(allow(written, "إِذًا", "ADV"));
      assert.isFalse(allow(written, "إِذَا", "SCONJ"));
    }
    assert.isTrue(allow("جدًا", "جِدًّا", "ADV"));
  });

  it("takes a verb with a damma first for its passive", () => {
    assert.isTrue(allow("قُتِل", "قَتَلَ", "VERB"));
    assert.isFalse(allow("قُتل", "قَتْل"));
    assert.isFalse(allow("شُرْب", "شَرِبَ", "VERB"));
    assert.isFalse(allow("قُدّم", "قَدِمَ", "VERB"));
    // "presents", of قَدَّمَ; but "was left"
    assert.isFalse(allow("تُقدم", "تَقَدَّمَ", "VERB"));
    assert.isTrue(allow("تُقدم", "قَدَّمَ", "VERB"));
    assert.isTrue(allow("تُرك", "تَرَكَ", "VERB"));
  });

  it("asks of another form only that a doubled letter is doubled in the headword", () => {
    assert.isTrue(allow("يُقدّم", "قَدَّمَ", "VERB"));
    assert.isFalse(allow("يُقدّم", "قَدِمَ", "VERB"));
    assert.isTrue(allow("كُتب", "كِتَاب", "NOUN", true));
  });

  it("knows the doubled letters that aren't the headword's", () => {
    // After the article, in a plural, and of "my" on a ya.
    assert.isTrue(allow("الشّمس", "شَمْس"));
    assert.isTrue(allow("الشّموس", "شَمْس", "NOUN", true));
    assert.isTrue(allow(afterArticle("شَّمس"), "شَمْس"));
    assert.isFalse(allow("ثّق", "وَثِقَ", "VERB"));
    assert.isTrue(allow("حكّام", "حَاكِم", "NOUN", true));
    assert.isFalse(allow("فكّر", "فِكْرَة", "NOUN", true));
    assert.isTrue(allow("لديّ", "لَدَى", "ADP"));
  });
});

describe("firstVowel", () => {
  it("is the vowel on the first letter, doubled or not", () => {
    assert.strictEqual(firstVowel("وَ"), "\u064E");
    assert.strictEqual(firstVowel("بِـ"), "\u0650");
    assert.isUndefined(firstVowel("كتَب"));
  });
});
