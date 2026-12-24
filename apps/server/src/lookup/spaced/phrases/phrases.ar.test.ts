import { assert, describe, it } from "@effect/vitest";
import { arabic } from "../../testing/arabic.ts";
import { lemmas } from "../../testing/dictionary.ts";

describe("phrases with a short word written onto them (attached)", () => {
  it("finds one from any of its words, with and written onto the first", () => {
    const sentence = "وعلى سبيل المثال كتب هذا";
    for (const word of ["وعلى", "المثال"]) {
      assert.strictEqual(
        lemmas(arabic, "ar_en", word, sentence)[0],
        "عَلَى سَبِيلِ الْمِثَالِ",
      );
    }
  });

  it("finds one with a pronoun written onto the last", () => {
    assert.strictEqual(
      lemmas(arabic, "ar_en", "كما", "كما أنه كبير")[0],
      "كَمَا أَنَّ",
    );
  });

  it("needs the short word to go with the word: the article is on no conjunction", () => {
    assert.notInclude(
      lemmas(arabic, "ar_en", "أنه", "الكما أنه كبير"),
      "كَمَا أَنَّ",
    );
  });

  it("needs the phrase's other words", () => {
    assert.strictEqual(
      lemmas(arabic, "ar_en", "وعلى", "وعلى المثال كتاب")[0],
      "عَلَى",
    );
  });
});

describe("interjections inside a sentence (context.interjectionsInside)", () => {
  it("finds one no comma sets apart", () => {
    for (const word of ["إن", "شاء", "الله"]) {
      assert.strictEqual(
        lemmas(arabic, "ar_en", word, "يكتب إن شاء الله هذا")[0],
        "إِنْ شَاءَ اللهُ",
      );
    }
  });
});
