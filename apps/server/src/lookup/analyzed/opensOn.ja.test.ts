import { assert, describe, it } from "@effect/vitest";
import { lookupWord } from "../lookup.ts";
import { dictionary, languageOf } from "../testing/dictionary.ts";

/** What a click opens on: the first entry of the popover, as a beginner reads it. */
const opens =
  (db: ReturnType<typeof dictionary>) => (word: string, context: string) => {
    const [first] = lookupWord(
      db,
      languageOf("ja_en"),
      word,
      context,
      1,
    ).entries;
    return first === undefined ? undefined : `${first.lemma} ${first.pos}`;
  };

describe("one word with several entries", () => {
  const db = dictionary([
    ["彼", "PRON", [], ["that"], "pron", undefined, "か"],
    ["彼", "PRON", [], ["he"], "pron", undefined, "かれ"],
    ["重", "NOUN", [], ["nest of boxes"], "noun", undefined, "じゅう"],
    ["重い", "ADJ", ["重"], ["heavy"], "adj", undefined, "おもい"],
    ["すぎる", "VERB", [], ["too much"]],
    ["生く", "VERB", ["いく"], ["to come back to life"]],
    ["いく", "VERB", [], ["生く: to come back to life"]],
    ["行く", "VERB", [], ["to go"], "verb", undefined, "いく"],
    ["ほう", "INTJ", [], ["oh"]],
    ["方", "NOUN", ["ほう"], ["direction"], "noun", undefined, "ほう"],
    [
      "分かつ",
      "VERB",
      ["分かった"],
      ["to divide"],
      "verb",
      undefined,
      "わかつ",
    ],
    ["分かる", "VERB", [], ["to understand"], "verb", undefined, "わかる"],
    [
      "詰まる",
      "VERB",
      ["つまらない"],
      ["to be full"],
      "v",
      undefined,
      "つまる",
    ],
    [
      "詰まらない",
      "ADJ",
      ["つまらない"],
      ["dull"],
      "a",
      undefined,
      "つまらない",
    ],
    ["た", "AUX", [], ["past"], "grammar"],
    ["が", "PART", [], ["subject"], "grammar"],
  ]);
  db.$client.run("UPDATE entries SET frequency = 2 WHERE lemma = '行く'");
  const open = opens(db);

  it("is the one read as the analyzer reads the word (彼: かれ)", () => {
    const { entries } = lookupWord(
      db,
      languageOf("ja_en"),
      "彼",
      "彼は学生です。",
      1,
    );
    assert.strictEqual(entries[0]!.senses[0]!.glosses[0], "he");
  });

  it("is the adjective of a stem, not a noun spelled alike (重すぎる)", () => {
    assert.strictEqual(open("重", "この箱は重すぎる。"), "重い ADJ");
  });

  it("is the common word a kana one stands for (いく)", () => {
    assert.strictEqual(open("いく", "学校へいく。"), "行く VERB");
  });

  it("is the word of its part of speech, not an exclamation (ほうが)", () => {
    assert.strictEqual(open("ほう", "車のほうが早い。"), "方 NOUN");
  });

  it("is the word the dictionary has whole (つまらない)", () => {
    assert.strictEqual(
      open("つまらない", "この本はつまらない。"),
      "詰まらない ADJ",
    );
  });

  it("is the verb itself when only another lists the form (分かった)", () => {
    assert.strictEqual(open("分", "もう分かった。"), "分かる VERB");
  });
});

describe("a clicked auxiliary", () => {
  const db = dictionary([
    ["来る", "VERB", ["来", "来て"], ["to come"]],
    ["行く", "VERB", ["行か", "行け", "行けない"], ["to go"]],
    ["いけない", "ADJ", [], ["must not"], "grammar"],
    ["食べる", "VERB", ["食べ"], ["to eat"]],
    ["勉強", "NOUN", [], ["study"]],
    ["勉強する", "VERB", ["勉強し"], ["to study"]],
    ["する", "VERB", ["し"], ["to do"]],
    ["て", "PART", [], ["and"], "grammar"],
    ["てほしい", "AUX", [], ["want someone to"], "grammar"],
    ["らしい", "AUX", [], ["it seems"], "grammar"],
    ["ない", "AUX", [], ["not"], "grammar"],
    ["ました", "AUX", [], ["did, politely"], "grammar"],
  ]);
  db.$client.run(
    "INSERT INTO forms (form, entry_id, source) SELECT '行けない', id, 6 FROM entries WHERE lemma = 'いけない'",
  );
  const open = opens(db);

  it("opens on itself when it looks like a word (来てほしい)", () => {
    assert.strictEqual(open("ほしい", "彼に来てほしい。"), "てほしい AUX");
    assert.strictEqual(open("来", "彼に来てほしい。"), "来る VERB");
  });

  it("opens on itself after a verb in its dictionary form (来るらしい)", () => {
    assert.strictEqual(open("らしい", "彼は来るらしい。"), "らしい AUX");
  });

  it("opens on the verb for its endings (食べました, 行かない)", () => {
    assert.strictEqual(open("した", "もう食べました。"), "食べる VERB");
    assert.strictEqual(open("ない", "私は行かない。"), "行く VERB");
  });

  it("opens on the whole する verb (勉強する)", () => {
    assert.strictEqual(open("する", "毎日勉強する。"), "勉強する VERB");
  });

  it("isn't a word in kana the kanji only looks like (行けない)", () => {
    assert.strictEqual(open("ない", "明日は行けない。"), "行く VERB");
  });
});

describe("phrases that only look like the words", () => {
  const db = dictionary([
    ["過渡する", "VERB", ["かとし"], ["to transition"], "verb"],
    ["なんだ", "INTJ", [], ["what!"], "intj"],
    ["時に", "ADV", [], ["sometimes"], "adv"],
    ["時", "NOUN", [], ["time"]],
    ["振りをする", "VERB", ["ふりをした"], ["to pretend"], "phrase"],
    ["ふり", "NOUN", [], ["swing"]],
    ["か", "PART", [], ["question"], "grammar"],
    ["と", "PART", [], ["quotes"], "grammar"],
    ["に", "PART", [], ["at"], "grammar"],
    ["そう", "ADV", [], ["so"]],
    ["んだ", "AUX", [], ["explains"], "grammar"],
    ["だ", "AUX", [], ["is"], "grammar"],
    ["な", "AUX", [], ["is"], "grammar"],
  ]);
  db.$client.run(
    "INSERT INTO forms (form, entry_id, source) SELECT 'かと', id, 6 FROM entries WHERE lemma = '過渡する'",
  );
  const open = opens(db);

  it("are not a word in kanji read like two particles (かと)", () => {
    assert.strictEqual(open("か", "何をするのかと聞いた。"), "か PART");
  });

  it("are not a phrase that is only its words (話す時に)", () => {
    assert.strictEqual(open("時", "話す時に見る。"), "時 NOUN");
  });

  it("are a phrase only at the start of a clause (なんだ)", () => {
    assert.notStrictEqual(open("なん", "そうなんだ。"), "なんだ INTJ");
  });

  it("find a phrase the text writes in kana (ふりをした)", () => {
    assert.strictEqual(open("ふり", "寝たふりをした。"), "振りをする VERB");
  });
});
