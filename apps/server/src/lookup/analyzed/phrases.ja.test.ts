import { assert, describe, it } from "@effect/vitest";
import { lookupWord } from "../lookup.ts";
import { dictionary, languageOf } from "../testing/dictionary.ts";

/** Grammar-file constructions over several words, and endings shown together. */
describe("grammar phrases and endings", () => {
  const words = dictionary([
    ["ことになる", "AUX", [], ["it is decided that"], "grammar"],
    ["ようとする", "AUX", ["うとする"], ["try to"], "grammar"],
    ["なかった", "AUX", [], ["past of ない"], "grammar"],
    ["ない", "AUX", [], ["not"], "grammar"],
    ["た", "AUX", ["たら"], ["past", "たら: if"], "grammar"],
    ["て", "PART", [], ["and"], "grammar"],
    // Wiktionary makes て a form of ている, by the stem of てる
    ["ている", "AUX", ["て"], ["be ...ing"], "grammar"],
    ["てみる", "AUX", [], ["try doing"], "grammar"],
    ["ちゃいけない", "AUX", [], ["must not"], "grammar"],
    ["なくちゃいけない", "AUX", [], ["must"], "grammar"],
    ["なきゃいけない", "AUX", [], ["must"], "grammar"],
    ["こと", "NOUN", [], ["thing"]],
    ["成る", "VERB", ["なる", "なっ"], ["to become"]],
    ["出る", "VERB", ["出よう"], ["to leave"]],
    ["行く", "VERB", ["行こう"], ["to go"]],
    ["する", "VERB", ["し"], ["to do"]],
    ["と", "PART", [], ["quotative"]],
    ["言える", "VERB", ["言え"], ["can say"]],
    ["言えない", "VERB", ["言えなかった"], ["can't say"]],
    // a Wiktionary phrase never starts inside a word
    ["うとした", "X", [], ["junk"]],
    ["手がある", "VERB", [], ["to have means"]],
    ["手", "NOUN", [], ["hand"]],
    ["は", "PART", [], ["topic"]],
    ["ある", "VERB", [], ["to exist"]],
    ["もの", "NOUN", [], ["thing"]],
    ["ものを", "PART", [], ["although"]],
    ["手を出す", "VERB", [], ["to try one's hand at"]],
    ["を", "PART", [], ["object marker"]],
    ["出す", "VERB", ["出さ"], ["to take out"]],
    ["ず", "AUX", [], ["not, without doing it"], "grammar"],
    ["丸を付ける", "VERB", [], ["to mark with a circle"]],
    ["○", "NOUN", [], ["circle"]],
    ["付ける", "VERB", ["つける"], ["to attach"]],
  ]);
  const language = languageOf("ja_en");
  const shown = (word: string, context: string) => {
    const { entries, segments } = lookupWord(words, language, word, context, 1);
    return {
      first:
        `${entries[0]?.lemma} ${entries[0]?.match?.join("|") ?? ""}`.trim(),
      segments: segments?.map((segment) => segment.text),
    };
  };

  it("finds a phrase from a symbol, as from any word", () => {
    // ○ is read as 丸, and a symbol is no punctuation mark
    assert.strictEqual(
      shown("○", "○をつけてください。").first,
      "丸を付ける ○をつけてください",
    );
  });

  it("finds a construction from a word's start", () => {
    assert.strictEqual(
      shown("った", "ことになった").first,
      "ことになる ことになった",
    );
  });

  it("finds a grammar construction that starts inside a conjugated verb", () => {
    // the analyzer: 出よう|と|し|た, one morpheme 出よう
    assert.strictEqual(
      shown("と", "出ようとした").first,
      "ようとする ようとした",
    );
    // 行こう has no よう: the line's other spelling, うとする
    assert.strictEqual(
      shown("た", "行こうとした").first,
      "ようとする うとした",
    );
    // a click on the verb before it shows the verb
    assert.strictEqual(shown("出", "出ようとした").first, "出る 出よう");
  });

  it("takes the longer construction, which may mean the opposite", () => {
    // なくちゃいけない "must" holds ちゃいけない "must not"
    assert.strictEqual(
      shown("ちゃ", "行かなくちゃいけない。").first,
      "なくちゃいけない なくちゃいけない",
    );
    assert.strictEqual(
      shown("いけ", "行かなくちゃいけない。").first,
      "なくちゃいけない なくちゃいけない",
    );
    // なきゃ is one morpheme, with the base ない
    assert.strictEqual(
      shown("なきゃ", "出なきゃいけない。").first,
      "なきゃいけない なきゃいけない",
    );
    // without なく before it, "must not"
    assert.strictEqual(
      shown("ちゃ", "行っちゃいけない。").first,
      "ちゃいけない ちゃいけない",
    );
  });

  it("shows an ending by its own line, not by a line it is a form of", () => {
    // 言え|て is one segment, 言えて: the て form ends 言え, and shows
    // the て line, not ている's.
    const { entries } = lookupWord(words, language, "て", "言えて、出る。", 1);
    assert.deepStrictEqual(
      entries.map((entry) => entry.lemma),
      ["言える", "て"],
    );
  });

  it("shows endings the grammar file lists together as one segment", () => {
    assert.deepStrictEqual(shown("言", "言えなかった。").segments, [
      "言え",
      "なかった",
    ]);
    // by the base form of the last ending: みよう is みる; the て form
    // ends 出, and みよう shows てみる
    assert.deepStrictEqual(shown("出", "出てみよう。").segments, [
      "出て",
      "みよう",
    ]);
    // たら is its base た and "if": it stays out of the group
    assert.deepStrictEqual(shown("言", "言えなかったら困る。").segments, [
      "言え",
      "なかっ",
      "たら",
    ]);
  });

  it("finds a phrase written with は where the dictionary has が", () => {
    assert.strictEqual(shown("手", "手はある").first, "手がある 手はある");
    // Not a particle at the phrase's end: ものは is no ものを "although".
    assert.strictEqual(shown("もの", "ものはある").first, "もの");
  });

  it("shows a phrase's endings and the word's own entries, as a word's", () => {
    const { entries, segments } = lookupWord(
      words,
      language,
      "出",
      "手を出さず",
      1,
    );
    assert.deepStrictEqual(entries[0]!.match, ["手を出さず"]);
    assert.deepStrictEqual(
      segments?.map(
        (segment) =>
          `${segment.text}: ${(segment.entries ?? []).map((i) => entries[i]!.lemma).join(", ")}`,
      ),
      ["手を: ", "出さ: 出す", "ず: ず"],
    );
    // Only the phrase underlines the run: the word's own entries are its
    // part's.
    assert.deepStrictEqual(
      entries.filter((entry) => entry.match !== undefined).length,
      1,
    );
  });
});
