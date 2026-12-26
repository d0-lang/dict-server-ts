import { assert, describe, it } from "@effect/vitest";
import { lookupWord } from "../lookup.ts";
import { dictionary, languageOf } from "../testing/dictionary.ts";

// Wiktionary lists `で` in the tables of や (Kansai) and じゃ, and `ん` as れ.
const db = dictionary([
  ["で", "PART", [], ["in, at"], "grammar"],
  ["で", "AUX", [], ["is ... and"], "grammar"],
  ["で", "X", [], ["voiced form of て"]],
  ["や", "VERB", ["で"], ["to be"]],
  ["出る", "VERB", ["で"], ["to leave"]],
  ["ホテル", "NOUN", [], ["hotel"]],
  ["泊まる", "VERB", ["泊まり", "泊まった"], ["to stay the night"]],
  ["見る", "VERB", ["見", "見た"], ["to see"]],
  ["た", "AUX", [], ["past"], "grammar"],
  ["買う", "VERB", ["買い"], ["to buy"]],
  ["ている", "AUX", ["ていた"], ["going on"], "grammar"],
  ["て", "PART", [], ["joins"], "grammar"],
  ["たがる", "VERB", ["たがっ", "たがって"], ["to seem to want to"]],
  ["が", "PART", [], ["marks who does it"], "grammar"],
  ["が", "NOUN", [], ["moth"]],
  ["朝", "NOUN", [], ["morning"]],
  ["早い", "ADJ", [], ["early"]],
  ["朝が早い", "ADJ", [], ["getting up early"]],
  ["んだ", "AUX", [], ["explains"], "grammar"],
  ["んだ", "INTJ", [], ["that's right"]],
  ["好き", "ADJ", ["好きな"], ["liking"]],
  ["なんだ", "AUX", [], ["explains"], "grammar"],
  ["行く", "VERB", ["行か", "いけ"], ["to go"]],
  ["ない", "AUX", ["なけれ"], ["not"], "grammar"],
  ["いけない", "ADJ", ["いけません"], ["bad, naughty"]],
  [
    "なければいけない",
    "AUX",
    ["なければいけません"],
    ["must, have to"],
    "grammar",
  ],
  ["れ", "NOUN", ["ん"], ["the wind"]],
  ["いる", "AUX", ["い", "いて"], ["going on"], "grammar"],
  ["いる", "VERB", ["い", "いて"], ["to be"]],
  ["子", "NOUN", [], ["child"]],
  ["ただ", "NOUN", [], ["a mere"], "grammar"],
  ["ただ", "CCONJ", [], ["but"]],
  ["高い", "ADJ", [], ["expensive"]],
  ["ばかり", "NOUN", [], ["weight"]],
]);

const look = (word: string, context: string) => {
  const { entries } = lookupWord(db, languageOf("ja_en"), word, context, 1);
  return entries.map((entry) => `${entry.lemma} ${entry.pos}`);
};

describe("a particle the grammar file has a line for", () => {
  it("shows its lines alone (ホテルで)", () => {
    assert.deepStrictEqual(look("で", "ホテルで泊まった。"), [
      "で PART",
      "で AUX",
    ]);
  });

  it("keeps the word that spells the same (家を出)", () => {
    assert.include(look("出", "ホテルを出た。"), "出る VERB");
  });

  it("keeps a phrase it stands in (朝が早い)", () => {
    const entries = look("が", "朝が早い。");
    assert.include(entries, "朝が早い ADJ");
    assert.notInclude(entries, "が NOUN");
  });

  it("leaves out a word spelled like a longer line (んだ)", () => {
    const entries = look("ん", "見たんだ。");
    assert.include(entries, "んだ AUX");
    assert.notInclude(entries, "れ NOUN");
    assert.notInclude(entries, "んだ INTJ");
  });

  it("keeps a verb spelled like an auxiliary (子がいて)", () => {
    assert.include(look("て", "子がいて、高い。"), "いる VERB");
  });

  it("shows the line for the verb inside it (行かなければいけません)", () => {
    for (const piece of ["ばい", "いけ"]) {
      const entries = look(piece, "行かなければいけません。");
      assert.include(entries, "なければいけない AUX");
      assert.notInclude(entries, "いけない ADJ");
    }
  });

  it("keeps the word it belongs to (好きなんだ)", () => {
    assert.include(look("なん", "好きなんだ。"), "好き ADJ");
  });

  it("keeps the word of a part without a line (買いたがっている)", () => {
    assert.include(look("買い", "車を買いたがっている。"), "たがる VERB");
  });

  it("leaves a particle without a line (ばかり)", () => {
    assert.include(look("ばかり", "見たばかりだ。"), "ばかり NOUN");
  });

  it("leaves a conjunction whose line is another word (ただ、)", () => {
    assert.include(look("ただ", "ただ、高い。"), "ただ CCONJ");
  });
});
