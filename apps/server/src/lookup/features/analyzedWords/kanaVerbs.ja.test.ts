import { assert, describe, it } from "@effect/vitest";
import { lookupWord } from "../../lookup.ts";
import { dictionary, languageOf } from "../../testing/dictionary.ts";

const GODAN = "VerbClass=Godan";

const words = dictionary([
  [
    "組む",
    "VERB",
    ["組ん", "くむ", "くんで"],
    ["to assemble"],
    "",
    GODAN,
    "くむ",
  ],
  ["汲む", "VERB", ["汲ん", "くむ", "くんで"], ["to scoop"], "", GODAN, "くむ"],
  ["くん", "INTJ", [], ["sniffing sound"]],
  ["死ぬ", "VERB", ["死ん"], ["to die"], "", GODAN, "しぬ"],
  ["染む", "VERB", ["染ん"], ["to dye"], "", GODAN, "しむ"],
  ["芯", "NOUN", ["しん"], ["core"], "", undefined, "しん"],
  ["生む", "VERB", ["生ん"], ["to give birth"], "", GODAN, "うむ"],
  ["うん", "INTJ", [], ["yeah"]],
  [
    "飼う",
    "VERB",
    ["飼っ", "かって"],
    ["to keep (an animal)"],
    "",
    GODAN,
    "かう",
  ],
  ["買う", "VERB", ["買っ", "かって"], ["to buy"], "", GODAN, "かう"],
  ["駆る", "VERB", ["駆っ", "かって"], ["to drive"], "", GODAN, "かる"],
  ["パン", "NOUN", [], ["bread"]],
  ["解く", "VERB", ["解い"], ["to untie"], "", GODAN, "とく"],
  ["与える", "VERB", ["与え"], ["to give"]],
  ["ておく", "AUX", ["とく", "とい"], ["do in advance"], "grammar"],
  ["やる", "VERB", [], ["to do"]],
  ["綯う", "VERB", ["綯っ"], ["to twist"], "", GODAN, "なう"],
  ["見る", "VERB", ["見"], ["to see"]],
  ["な", "PART", [], ["(sentence-final)"]],
  ["できる", "VERB", ["でき"], ["to be able"]],
  ["来る", "VERB", ["き", "きた"], ["to come"]],
  ["下さる", "VERB", ["ください"], ["to give"]],
  ["て", "PART", ["で"], ["and (te form)"], "grammar"],
  ["た", "AUX", [], ["past"], "grammar"],
]);

const lookup = (word: string, context: string) =>
  lookupWord(words, languageOf("ja_en"), word, context, 1);

const parts = (word: string, context: string) => {
  const { entries, segments } = lookup(word, context);
  return segments?.map(
    (segment) =>
      `${segment.text}: ${(segment.entries ?? []).map((i) => entries[i]!.lemma).join(", ")}`,
  );
};

describe("a godan verb's て form written in kana, which the analyzer misreads", () => {
  it("is the verb, with nothing before it to tell a verb comes", () => {
    // UniDic alone: くん (くれる) + でき (できる) + た.
    const { entries } = lookup("くん", "くんできた");
    assert.strictEqual(entries[0]!.lemma, "汲む");
    assert.deepStrictEqual(parts("くん", "くんできた")?.slice(0, 1), [
      "くんで: 汲む, 組む, て",
    ]);
  });

  it("is the verb the analyzer reads in kana by itself, of those its letters spell", () => {
    // しぬ alone is 死ぬ; しむ alone is no verb. UniDic reads しん as 芯.
    assert.strictEqual(
      lookup("しん", "しんでください").entries[0]!.lemma,
      "死ぬ",
    );
  });

  it("is first the verb the dictionary lists the form under", () => {
    // かう alone is UniDic's old spelling of こう, かる alone is 駆る: the
    // dictionary lists かって under 飼う and 買う first.
    const { entries } = lookup("かって", "かってきたパンを食べよう");
    assert.include(["飼う", "買う"], entries[0]!.lemma);
  });

  it("is the verb in a sentence where the analyzer reads a suffix", () => {
    // UniDic: 硫酸くん "Mr. Sulfuric acid".
    assert.strictEqual(
      lookup("くん", "硫酸くんでくるしかねえ").entries[0]!.lemma,
      "汲む",
    );
  });

  it("stays as read when no verb follows the particle", () => {
    // うん、でも: "yeah, but", not 生んでも.
    assert.strictEqual(
      lookup("うん", "うんでも意外と").entries[0]!.lemma,
      "うん",
    );
  });

  it("stays as read when the analyzer reads a word that inflects there", () => {
    // といて is the casual ておいて (UniDic: とく, 助動詞), not 解いて.
    const { entries } = lookup("とい", "少しでもダメージ与えといてやる");
    assert.isFalse(entries.some((entry) => entry.lemma === "解く"));
  });

  it("stays as read after a sentence-final particle, before the quoting って", () => {
    assert.notStrictEqual(
      lookup("な", "美しいなって見てて思う").entries[0]!.lemma,
      "綯う",
    );
  });
});
