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
    ["し", "PART", [], ["and what's more"], "grammar"],
    ["さ", "X", [], ["-ness"], "grammar"],
    ["さ", "PART", [], ["you know"], "grammar"],
    ["電話", "NOUN", ["でんわ"], ["telephone"]],
    ["電話する", "VERB", ["でんわする", "でんわし"], ["to phone"]],
    ["お邪魔します", "X", [], ["I'm coming in"], "phrase"],
    ["邪魔", "NOUN", [], ["hindrance"]],
    ["爪弾く", "VERB", ["つまはじき"], ["to strum"]],
    ["します", "AUX", [], ["do, politely"], "grammar"],
    ["なさい", "AUX", [], ["do it!"], "grammar"],
    ["なさる", "VERB", ["なさい"], ["to do, honorific"]],
    ["座る", "VERB", ["座り"], ["to sit"]],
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

  it("is する after a noun in kana, not the particle し (でんわした)", () => {
    assert.strictEqual(open("した", "昨日でんわした。"), "電話する VERB");
    assert.strictEqual(open("し", "昨日でんわした。"), "電話する VERB");
    assert.strictEqual(open("し", "猛勉強した。"), "する VERB");
    assert.strictEqual(open("さ", "つまはじきされた。"), "する VERB");
  });

  it("stays in a set phrase that is the whole word (お邪魔します)", () => {
    assert.strictEqual(open("します", "お邪魔します。"), "お邪魔します X");
  });

  it("reads なさい after a verb as its ending (座りなさい)", () => {
    const { entries } = lookupWord(
      db,
      languageOf("ja_en"),
      "なさい",
      "座りなさい。",
      1,
    );
    assert.deepStrictEqual(
      entries.map(({ lemma }) => lemma),
      ["座る", "なさい"],
    );
    assert.strictEqual(entries[1]!.labels, undefined);
  });

  it("isn't a word in kana the kanji only looks like (行けない)", () => {
    assert.strictEqual(open("ない", "明日は行けない。"), "行く VERB");
  });
});

describe("phrases that only look like the words", () => {
  const db = dictionary([
    ["過渡する", "VERB", ["かとし"], ["to transition"], "verb"],
    ["なんだ", "INTJ", [], ["what!"], "intj"],
    ["所で", "CCONJ", ["ところで"], ["by the way"]],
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
    assert.notStrictEqual(open("ところ", "今のところで。"), "所で CCONJ");
    assert.strictEqual(open("ところ", "ところで、元気？"), "所で CCONJ");
  });

  it("find a phrase the text writes in kana (ふりをした)", () => {
    assert.strictEqual(open("ふり", "寝たふりをした。"), "振りをする VERB");
  });
});

describe("a conjunction that is also a particle", () => {
  const db = dictionary([
    ["でも", "PART", [], ["even"], "grammar"],
    ["でも", "CCONJ", [], ["but"], "grammar"],
    ["では", "CCONJ", [], ["well then"], "grammar"],
    ["では", "PART", [], ["in"], "grammar"],
    ["で", "PART", [], ["at"], "grammar"],
    ["は", "PART", [], ["as for"], "grammar"],
    ["も", "PART", [], ["also"], "grammar"],
    ["日本", "PROPN", [], ["Japan"], "name"],
    ["子供", "NOUN", [], ["child"]],
  ]);
  const open = opens(db);

  it("opens on the conjunction where a clause starts", () => {
    assert.strictEqual(open("でも", "でも高い。"), "でも CCONJ");
    assert.strictEqual(
      open("では", "はい。では、始めましょう。"),
      "では CCONJ",
    );
  });

  it("opens on the conjunction after a space, which ends a clause", () => {
    assert.strictEqual(open("でも", "暑かった でも寒い。"), "でも CCONJ");
    assert.strictEqual(open("でも", "暑かった　でも寒い。"), "でも CCONJ");
  });

  it("opens on the particle after another word", () => {
    assert.strictEqual(open("でも", "子供でも知っている。"), "でも PART");
    assert.strictEqual(open("では", "日本では人気だ。"), "では PART");
  });
});

describe("a word UniDic reads formally", () => {
  const db = dictionary([
    ["私", "NOUN", [], ["personal"], "noun", undefined, "わたくし"],
    ["私", "PRON", [], ["I (formal)"], "pron", undefined, "わたくし"],
    ["私", "PRON", [], ["I"], "pron", undefined, "わたし"],
    ["日日", "NOUN", ["日にち"], ["daily"], "noun", undefined, "ひび"],
    ["日日", "NOUN", ["日にち"], ["date"], "noun", undefined, "ひにち"],
    ["米", "X", [], ["USA"], "affix", undefined, "べい"],
    ["米", "NOUN", [], ["rice"], "grammar", undefined, "こめ"],
  ]);
  const first = (word: string, context: string) =>
    lookupWord(db, languageOf("ja_en"), word, context, 1).entries[0]?.senses[0]
      ?.glosses[0];

  it("opens on the reading people use (usualReadings)", () => {
    assert.strictEqual(first("私", "私は学生だ。"), "I");
  });

  it("opens on the reading the analyzer gives a word half in kana (日にち)", () => {
    assert.strictEqual(first("日にち", "日にちを決めた。"), "date");
  });

  it("keeps a grammar line however the word is read (米)", () => {
    assert.strictEqual(first("米", "米を食べる。"), "rice");
  });
});

describe("a word that is two parts of speech to the analyzer", () => {
  const db = dictionary([
    ["が", "PART", [], ["who does it"], "grammar"],
    ["が", "SCONJ", [], ["but"], "grammar"],
    ["から", "PART", [], ["from"], "grammar"],
    ["から", "SCONJ", [], ["because"], "grammar"],
    ["高い", "ADJ", [], ["expensive"]],
    ["駅", "NOUN", [], ["station"]],
    ["時々", "ADV", [], ["sometimes"], "adv"],
    ["時々", "NOUN", [], ["the seasons"], "noun"],
  ]);
  const open = opens(db);

  it("opens a particle after a clause on its use as a conjunction", () => {
    assert.strictEqual(open("が", "高いが、買う。"), "が SCONJ");
    assert.strictEqual(open("が", "駅が高い。"), "が PART");
    assert.strictEqual(open("から", "高いから、買わない。"), "から SCONJ");
    assert.strictEqual(open("から", "駅から歩く。"), "から PART");
  });

  it("keeps the dictionary's order of a noun that may be an adverb (ranksAlike)", () => {
    assert.strictEqual(open("時々", "時々行く。"), "時々 ADV");
  });
});

describe("the old form of する before べき", () => {
  it("is no vinegar (尊重すべき)", () => {
    const open = opens(
      dictionary([
        ["す", "NOUN", [], ["vinegar"]],
        ["べき", "AUX", [], ["should"], "grammar"],
        ["尊重する", "VERB", [], ["to respect"]],
        ["尊重", "NOUN", [], ["respect"]],
        ["する", "VERB", [], ["to do"]],
      ]),
    );
    for (const piece of ["す", "すべ"]) {
      assert.notStrictEqual(open(piece, "権利を尊重すべきです。"), "す NOUN");
    }
  });
});
