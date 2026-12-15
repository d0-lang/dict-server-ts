import { assert, describe, it } from "@effect/vitest";
import { languageOf } from "../testing/dictionary.ts";
import { counterReadings, numberValue } from "./counterReadings.ts";

/** How a number and its counter are read by Japanese's `counterReadings`. */
describe("readings of a number and its counter", () => {
  const analyzer = languageOf("ja_en").context.analyzer!;
  const numerals = analyzer.numerals!;
  /** `number` and `counter`, the counter read as UniDic reads it. */
  const read = (number: string, counter: string, reading: string) =>
    counterReadings(
      number,
      counter,
      reading,
      numerals,
      analyzer.counterReadings!,
    );

  it("reads a number by its numerals", () => {
    assert.strictEqual(numberValue("1998", numerals), 1998);
    assert.strictEqual(numberValue("２０２６", numerals), 2026);
    assert.strictEqual(numberValue("三百", numerals), 300);
    assert.strictEqual(numberValue("二〇二六", numerals), 2026);
    assert.strictEqual(numberValue("2万", numerals), 20000);
    assert.strictEqual(numberValue("十", numerals), 10);
    assert.strictEqual(numberValue("何", numerals), undefined);
    assert.strictEqual(numberValue("100億万", numerals), undefined);
    // a run of digits is the coefficient of the myriad after it
    assert.strictEqual(numberValue("10000万", numerals), 100000000);
    assert.strictEqual(numberValue("1万2000", numerals), 12000);
    assert.strictEqual(numberValue("万", numerals), 10000);
    // a written zero before a myriad is no number
    assert.strictEqual(numberValue("0万", numerals), undefined);
    assert.strictEqual(numberValue("〇万", numerals), undefined);
    assert.strictEqual(numberValue("〇十万", numerals), undefined);
    assert.strictEqual(numberValue("0百", numerals), undefined);
    assert.strictEqual(numberValue("二〇〇〇万", numerals), 20000000);
    assert.strictEqual(numberValue("一億二〇〇〇万", numerals), 120000000);
    assert.strictEqual(numberValue("二三十", numerals), undefined);
    assert.strictEqual(numberValue("千二三", numerals), undefined);
    assert.deepStrictEqual(read("2026", "年", "ネン"), [
      "にせんにじゅうろくねん",
    ]);
    assert.deepStrictEqual(read("300", "円", "エン"), ["さんびゃくえん"]);
    assert.deepStrictEqual(read("8000", "円", "エン"), ["はっせんえん"]);
    assert.deepStrictEqual(read("1万", "円", "エン"), ["いちまんえん"]);
    assert.deepStrictEqual(read("万", "円", "エン"), ["まんえん"]);
  });

  it("shortens the number before a k, s, t or p sound", () => {
    assert.deepStrictEqual(read("1", "回", "カイ"), ["いっかい"]);
    assert.deepStrictEqual(read("6", "回", "カイ"), ["ろっかい"]);
    assert.deepStrictEqual(read("6", "冊", "サツ"), ["ろくさつ"]);
    assert.deepStrictEqual(read("1", "冊", "サツ"), ["いっさつ"]);
    assert.deepStrictEqual(read("10", "歳", "サイ"), [
      "じゅっさい",
      "じっさい",
    ]);
    assert.deepStrictEqual(read("8", "個", "コ"), ["はっこ", "はちこ"]);
    assert.deepStrictEqual(read("100", "回", "カイ"), ["ひゃっかい"]);
    assert.deepStrictEqual(read("11", "回", "カイ"), ["じゅういっかい"]);
    assert.deepStrictEqual(read("2", "回", "カイ"), ["にかい"]);
    assert.deepStrictEqual(read("1", "枚", "マイ"), ["いちまい"]);
  });

  it("turns h into p after the small っ, and into b after the ん of three", () => {
    assert.deepStrictEqual(read("1", "本", "ホン"), ["いっぽん"]);
    assert.deepStrictEqual(read("3", "本", "ホン"), ["さんぼん"]);
    assert.deepStrictEqual(read("4", "本", "ホン"), ["よんほん"]);
    assert.deepStrictEqual(read("6", "匹", "ヒキ"), ["ろっぴき"]);
    assert.deepStrictEqual(read("8", "匹", "ヒキ"), ["はっぴき", "はちひき"]);
    assert.deepStrictEqual(read("10", "杯", "ハイ"), [
      "じゅっぱい",
      "じっぱい",
    ]);
    assert.deepStrictEqual(read("1000", "本", "ホン"), ["せんぼん"]);
    assert.deepStrictEqual(read("3000", "本", "ホン"), ["さんぜんぼん"]);
  });

  it("reads a counter that goes its own way by its exception", () => {
    assert.deepStrictEqual(read("3", "階", "カイ"), ["さんがい", "さんかい"]);
    assert.deepStrictEqual(read("23", "階", "カイ"), [
      "にじゅうさんがい",
      "にじゅうさんかい",
    ]);
    assert.deepStrictEqual(read("3", "分", "フン"), ["さんぷん"]);
    assert.deepStrictEqual(read("4", "時", "ジ"), ["よじ"]);
    assert.deepStrictEqual(read("14", "日", "ニチ"), ["じゅうよっか"]);
    assert.deepStrictEqual(read("19", "日", "ニチ"), [
      "じゅうくにち",
      "じゅうきゅうにち",
    ]);
    assert.deepStrictEqual(read("3", "つ", "ツ"), ["みっつ"]);
  });

  it("keeps a loanword's sound, and reads it with the number unchanged too", () => {
    // #185
    assert.deepStrictEqual(read("1", "センチ", "センチ"), [
      "いっセンチ",
      "いちセンチ",
    ]);
    assert.deepStrictEqual(read("3", "キロ", "キロ"), ["さんキロ"]);
    // before k and p, the number unchanged first
    assert.deepStrictEqual(read("1", "キロ", "キロ"), ["いちキロ", "いっキロ"]);
    assert.deepStrictEqual(read("1", "ページ", "ページ"), [
      "いちページ",
      "いっページ",
    ]);
    // a counter that starts as a loanword keeps its sound
    assert.deepStrictEqual(
      read("200", "キロメートル毎時", "キロメートルマイジ"),
      ["にひゃくキロメートルマイジ", "にひゃっキロメートルマイジ"],
    );
    // a symbol is read in katakana, as a loanword
    assert.deepStrictEqual(read("100", "％", "パーセント"), [
      "ひゃくパーセント",
      "ひゃっパーセント",
    ]);
    assert.deepStrictEqual(read("1", "ヘクタール", "ヘクタール"), [
      "いちヘクタール",
    ]);
  });

  it("reads no number too big for its numerals", () => {
    assert.deepStrictEqual(read("1".repeat(17), "円", "エン"), []);
  });
});
