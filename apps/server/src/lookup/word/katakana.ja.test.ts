import { assert, describe, it } from "@effect/vitest";
import { lookupWord } from "../lookup.ts";
import { dictionary, languageOf, lemmas } from "../testing/dictionary.ts";

describe("katakanaWords", () => {
  const db = dictionary([
    ["玉", "NOUN", ["たま"], ["ball"]],
    ["ネコ", "NOUN", [], ["cat"]],
    ["猫", "NOUN", ["ねこ"], ["cat"]],
  ]);

  it("finds a katakana word with no entry by its hiragana spelling", () => {
    assert.deepStrictEqual(lemmas(db, "ja_en", "タマ"), ["玉"]);
    assert.deepStrictEqual(lemmas(db, "ja_en", "タマ", "タマを取る", 1), [
      "玉",
    ]);
    // Written with the combining voicing mark (ハ + ゛ for バ).
    const baka = dictionary([["馬鹿", "NOUN", ["ばか"], ["fool"]]]);
    assert.deepStrictEqual(lemmas(baka, "ja_en", "ハ\u3099カ"), ["馬鹿"]);
  });

  it("leaves out one letter, a piece of a longer word", () => {
    assert.deepStrictEqual(
      lemmas(dictionary([["区", "NOUN", ["く"], ["ward"]]]), "ja_en", "ク"),
      [],
    );
  });

  it("keeps a katakana word's own entry", () => {
    assert.deepStrictEqual(lemmas(db, "ja_en", "ネコ"), ["ネコ"]);
  });

  it("is off for a language that doesn't set it", () => {
    const language = { ...languageOf("ja_en"), katakanaWords: false };
    assert.deepStrictEqual(lookupWord(db, language, "タマ").entries, []);
  });
});
