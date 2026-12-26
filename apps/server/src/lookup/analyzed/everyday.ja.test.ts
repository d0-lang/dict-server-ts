import { assert, describe, it } from "@effect/vitest";
import { readFileSync } from "node:fs";
import { lookupWord } from "../lookup.ts";
import { dictionary, languageOf, type Word } from "../testing/dictionary.ts";

/** The first entry a click opens on, `lemma POS: gloss`, the piece in brackets (`私は[行き]ます`). */
const opener = (words: ReadonlyArray<Word>, common: ReadonlyArray<string>) => {
  const db = dictionary(words);
  for (const lemma of common) {
    db.$client.run("UPDATE entries SET frequency = 2 WHERE lemma = ?", [lemma]);
  }
  return (marked: string) => {
    const at = marked.indexOf("[");
    const word = marked.slice(at + 1, marked.indexOf("]"));
    const context = marked.replace(/[[\]]/gu, "");
    let occurrence = 1;
    for (
      let k = context.indexOf(word);
      k >= 0 && k < at;
      k = context.indexOf(word, k + word.length)
    ) {
      occurrence++;
    }
    const [first] = lookupWord(
      db,
      languageOf("ja_en"),
      word,
      context,
      occurrence,
    ).entries;
    return first === undefined
      ? undefined
      : `${first.lemma} ${first.pos}: ${first.senses[0]!.glosses[0]}`;
  };
};

const noun = (lemma: string, reading: string, gloss: string): Word => [
  lemma,
  "NOUN",
  [],
  [gloss],
  "noun",
  undefined,
  reading,
];
const verb = (
  lemma: string,
  reading: string,
  gloss: string,
  forms: ReadonlyArray<string> = [],
): Word => [lemma, "VERB", forms, [gloss], "verb", undefined, reading];
const line = (
  lemma: string,
  pos: Word[1],
  ...senses: ReadonlyArray<string>
): Word => [lemma, pos, [], senses, "grammar"];

describe("a run the analyzer cuts wrong (cuts)", () => {
  const open = opener(
    [
      verb("掛ける", "かける", "to hang", ["かけ"]),
      verb("置く", "おく", "to put", ["おか"]),
      ["する", "VERB", ["し", "して"], ["to do"], "verb"],
      ["決して", "ADV", ["けして"], ["never"], "adv", undefined, "けっして"],
      line("お…する", "AUX", "humble"),
      line("て", "PART", "joins"),
    ],
    [],
  );

  it("reads おかけして as かける, not 決して", () => {
    for (const piece of ["お[かけ]して", "おかけ[して]", "[おかけ]して"]) {
      assert.notInclude(open(`ご迷惑を${piece}申し訳ありません。`)!, "決して");
      assert.notInclude(open(`ご迷惑を${piece}申し訳ありません。`)!, "置く");
    }
  });

  it("leaves 決して alone", () => {
    assert.strictEqual(open("[けして]忘れない。"), "決して ADV: never");
  });
});

describe("everyday words the analyzer files elsewhere", () => {
  const open = opener(
    [
      // As the build has them: the old and rare words before the everyday ones.
      verb("信ずる", "しんずる", "to believe (old)", ["信じ"]),
      verb("信じる", "しんじる", "to believe", ["信じ"]),
      ["いく", "VERB", ["行き"], ["生く: to come back to life"], "verb"],
      verb("行く", "いく", "to go", ["いく", "いき", "行き"]),
      ["いきする", "VERB", ["いき"], ["to breathe"], "verb"],
      verb("掻く", "かく", "to scratch", ["かく", "かき", "かきます"]),
      verb("書く", "かく", "to write", ["かく", "かき", "かきます"]),
      verb("返る", "かえる", "to turn over", ["かえる", "かえります"]),
      verb("帰る", "かえる", "to go home", ["かえる", "かえります"]),
      verb("話す", "はなす", "to talk", ["はなす"]),
      verb("離す", "はなす", "to separate", ["はなす"]),
      verb("賭ける", "かける", "to bet", ["かけます", "かける"]),
      verb("掛ける", "かける", "to put on", ["かける"]),
      noun("与え", "あたえ", "gift"),
      ["あたえる", "VERB", ["与える"], ["to give"], "verb"],
      ["旨い", "ADJ", [], ["delicious"], "adj", undefined, "うまい"],
      ["うまい", "ADJ", ["上手く"], ["good at something"], "adj"],
      ["あの", "X", [], ["that over there"], "adnominal"],
      ["あの", "INTJ", [], ["um"], "intj"],
      ["どれ", "INTJ", [], ["well, now"], "intj"],
      ["どれ", "PRON", [], ["which one"], "pron"],
      line("ます", "AUX", "polite"),
      line("に", "PART", "at"),
      line("を", "PART", "object"),
      line("よ", "PART", "I tell you"),
    ],
    ["信じる", "行く", "掻く", "書く", "返る", "帰る", "話す", "離す"],
  );

  it("open on the usual ending, unless the old one is written (baseEndings)", () => {
    assert.strictEqual(open("彼を[信じ]ます。"), "信じる VERB: to believe");
    assert.strictEqual(open("神を[信ずる]。"), "信ずる VERB: to believe (old)");
  });

  it("open on 行く, in kana and in kanji", () => {
    for (const marked of [
      "学校へ[いく]。",
      "学校へ[行き]ます。",
      "うまく[いき]ます。",
    ]) {
      assert.strictEqual(open(marked), "行く VERB: to go", marked);
    }
  });

  it("open on the word people mean in kana (kanaLemmas)", () => {
    assert.strictEqual(open("手紙を[かき]ます。"), "書く VERB: to write");
    assert.strictEqual(open("名前を[かく]。"), "書く VERB: to write");
    assert.strictEqual(open("いえに[かえり]ます。"), "帰る VERB: to go home");
    assert.strictEqual(open("友だちと[はなす]。"), "話す VERB: to talk");
    // Written in kanji, the word is itself.
    assert.strictEqual(open("頭を[掻く]。"), "掻く VERB: to scratch");
  });

  it("open on the analyzer's verb, not one that lists the form (かけます)", () => {
    assert.strictEqual(open("めがねを[かけ]ます。"), "掛ける VERB: to put on");
  });

  it("open on a verb or adjective the dictionary has in kana", () => {
    assert.strictEqual(open("自由を[与]えよ。"), "あたえる VERB: to give");
    assert.strictEqual(
      open("もっと[上手く]言える。"),
      "うまい ADJ: good at something",
    );
  });

  it("open on the pointing word, not the filler (あの, どれ)", () => {
    assert.strictEqual(open("[あの]山は高い。"), "あの X: that over there");
    assert.strictEqual(open("あなたの本は[どれ]？"), "どれ PRON: which one");
  });
});

describe("a noun with several readings or uses", () => {
  const open = opener(
    [
      ["いつ", "PRON", ["何時"], ["when"], "pron"],
      ["何時", "PRON", [], ["what time"], "pron", undefined, "なんじ"],
      noun("下", "もと", "under (supervision)"),
      noun("下", "した", "below"),
      noun("白髪", "はくはつ", "white hair (formal)"),
      noun("白髪", "しらが", "white hair"),
      noun("実", "じつ", "truth"),
      noun("実", "み", "fruit"),
      ["実を言うと", "ADV", [], ["to tell the truth"], "phrase"],
      ["辛い", "ADJ", [], ["painful"], "adj", undefined, "つらい"],
      ["辛い", "ADJ", [], ["spicy"], "adj", undefined, "からい"],
      noun("万一", "まんいち", "an emergency"),
      ["万一", "ADV", [], ["by some chance"], "adv", undefined, "まんいち"],
      noun("今", "いま", "now"),
      ["今", "ADV", [], ["another; more"], "adv", undefined, "いま"],
      line("に", "PART", "at"),
      line("を", "PART", "object"),
    ],
    [],
  );

  it("opens on the reading people use (usualReadings)", () => {
    assert.strictEqual(open("夕食は[何時]ですか。"), "何時 PRON: what time");
    assert.strictEqual(open("橋の[下]に犬がいる。"), "下 NOUN: below");
    assert.strictEqual(open("祖父は[白髪]だ。"), "白髪 NOUN: white hair");
  });

  it("keeps a phrase the word is in first (実を言うと)", () => {
    assert.strictEqual(
      open("[実]を言うと、知らない。"),
      "実を言うと ADV: to tell the truth",
    );
  });

  it("is read by the word after it (辛い人生, 辛いカレー: readingUse)", () => {
    for (const piece of ["[辛い]", "[辛]い", "辛[い]"]) {
      assert.strictEqual(open(`${piece}人生だ。`), "辛い ADJ: painful");
      assert.strictEqual(open(`${piece}カレーだ。`), "辛い ADJ: spicy");
    }
  });

  it("is read by what it is said of (生活が辛い, 音楽家の下で: readingUse's about)", () => {
    for (const sentence of [
      "生活が[辛い]。",
      "生活がとても[辛い]です。",
      "見ているのが[辛い]。",
      "二日酔いで[辛]かった。",
    ]) {
      assert.strictEqual(open(sentence), "辛い ADJ: painful", sentence);
    }
    for (const sentence of [
      "カレーが[辛い]。",
      "私は[辛い]カレーが好き。",
      "全然[辛]くない。",
    ]) {
      assert.strictEqual(open(sentence), "辛い ADJ: spicy", sentence);
    }
    assert.strictEqual(
      open("音楽家の[下]で訓練を受けた。"),
      "下 NOUN: under (supervision)",
    );
    assert.strictEqual(
      open("彼の[下]で働く。"),
      "下 NOUN: under (supervision)",
    );
    assert.strictEqual(open("橋の[下]で休む。"), "下 NOUN: below");
    assert.strictEqual(open("彼は橋の[下]で休む。"), "下 NOUN: below");
  });

  it("is an adverb with no particle after it (万一), but not 今", () => {
    assert.strictEqual(
      open("[万一]失敗したら困る。"),
      "万一 ADV: by some chance",
    );
    assert.strictEqual(open("[万一]に備える。"), "万一 NOUN: an emergency");
    assert.strictEqual(open("[今]行くよ。"), "今 NOUN: now");
  });
});

describe("a grammar line's sense, by its neighbours (senseUse)", () => {
  const open = opener(
    [
      line("な", "PART", "after the plain verb, don't", "elsewhere at the end"),
      line("ない", "ADJ", "there isn't", "not, after an adjective"),
      line(
        "なんて",
        "PART",
        "things like",
        "how, what, in surprise",
        "what, in a question",
      ),
      line("そう", "AUX", "looks, seems", "I hear, people say"),
      line("うち", "NOUN", "home", "while", "among, of"),
      line("の", "PART", "of"),
      line("いけない", "ADJ", "must not"),
      line("て", "PART", "joins"),
      ["行く", "VERB", ["いけない", "いけ"], ["to go"], "verb"],
      ["高い", "ADJ", ["高く"], ["high"], "adj"],
      ["つく", "VERB", ["ついて"], ["to follow"], "verb"],
    ],
    [],
  );

  it("tells the two な and the two ない apart", () => {
    assert.strictEqual(
      open("行く[な]。"),
      "な PART: after the plain verb, don't",
    );
    assert.strictEqual(
      open("これはいい[な]。"),
      "な PART: elsewhere at the end",
    );
    assert.strictEqual(
      open("高く[ない]。"),
      "ない ADJ: not, after an adjective",
    );
    assert.strictEqual(open("お金が[ない]。"), "ない ADJ: there isn't");
  });

  it("tells the three なんて apart", () => {
    assert.strictEqual(
      open("[なんて]きれいな花だ。"),
      "なんて PART: how, what, in surprise",
    );
    assert.strictEqual(
      open("英語で[なんて]言うの。"),
      "なんて PART: what, in a question",
    );
    assert.strictEqual(
      open("勉強[なんて]嫌いだ。"),
      "なんて PART: things like",
    );
  });

  it("tells hearsay from looks (降るそうだ, 降りそうだ)", () => {
    assert.strictEqual(
      open("雨が降る[そう]だ。"),
      "そう AUX: I hear, people say",
    );
    assert.strictEqual(open("雨が降り[そう]だ。"), "そう AUX: looks, seems");
  });

  it("opens うち after の on 'among', and alone on 'home'", () => {
    assert.strictEqual(open("三つの[うち]二つだ。"), "うち NOUN: among, of");
    assert.strictEqual(open("[うち]へ帰る。"), "うち NOUN: home");
  });

  it("reads いけない after a て form as 行く (grammarNotAfter)", () => {
    assert.strictEqual(open("話について[いけ]ない。"), "行く VERB: to go");
  });

  it("names a sense the grammar file has, in every rule", () => {
    const file = readFileSync(
      new URL("../../../../../languages/ja/grammar.tsv", import.meta.url),
      "utf8",
    )
      .split("\n")
      .map((row) => row.split("\t"));
    for (const { line, pos, sense } of languageOf("ja_en").context.analyzer!
      .senseUse) {
      const senses = file
        .filter(([word, tag]) => word!.split("/").includes(line) && tag === pos)
        .flatMap(([, , text]) => text!.split(" | "));
      assert.isTrue(
        senses.some((text) => text.startsWith(sense)),
        `${line} ${pos}: ${sense}`,
      );
    }
  });
});

describe("the pieces the two browsers cut", () => {
  const open = opener(
    [
      verb("教える", "おしえる", "to teach", ["教え", "教えて"]),
      verb("燃える", "もえる", "to burn", ["燃え", "燃えて"]),
      line("てください", "AUX", "please do"),
      line("ている", "AUX", "going on right now"),
      line("て", "PART", "joins"),
      line("た", "AUX", "past"),
      line("は", "PART", "topic"),
      line("の", "PART", "of"),
      line("です", "AUX", "polite"),
      line("のです", "AUX", "explains"),
      line("が", "PART", "subject"),
      line("ね", "PART", "isn't it"),
      ["まだ", "ADV", [], ["still"], "adv"],
      ["いつも", "ADV", [], ["always"], "adv"],
      ["うんざり", "ADV", [], ["fed up"], "adv"],
      ["いい", "ADJ", [], ["good"], "adj"],
      ["いいん", "NOUN", [], ["committee member"], "noun"],
      ["いいね", "NOUN", [], ["a like"], "noun"],
      ["もと", "NOUN", [], ["origin"], "noun"],
      line("んだ", "AUX", "explains, casually"),
      line("だ", "AUX", "is"),
    ],
    [],
  );
  const same = (first: string, pieces: ReadonlyArray<string>) => {
    for (const piece of pieces) assert.strictEqual(open(piece), first, piece);
  };

  it("open て and what follows it on the auxiliary they make", () => {
    same("てください AUX: please do", [
      "本名を教え[て]ください。",
      "本名を教え[てく]ださい。",
      "本名を教えて[ください]。",
      "本名を教えて[く]ださい。",
      "本名を教えてく[ださい]。",
    ]);
    same("ている AUX: going on right now", [
      "家が燃え[て]いた。",
      "家が燃え[てい]た。",
      "家が燃えて[い]た。",
    ]);
  });

  it("open a particle and the start of a word on the word", () => {
    same("まだ ADV: still", [
      "彼[はま]だ来ない。",
      "彼は[まだ]来ない。",
      "彼は[ま]だ来ない。",
      "彼はま[だ]来ない。",
    ]);
    same("いつも ADV: always", [
      "父[はい]つも忙しい。",
      "父は[いつも]忙しい。",
    ]);
    same("うんざり ADV: fed up", [
      "彼に[はう]んざりだ。",
      "彼には[うんざり]だ。",
    ]);
  });

  it("open a word cut in two on the whole word (もと)", () => {
    same("もと NOUN: origin", [
      "失敗の[もと]だ。",
      "失敗の[も]とだ。",
      "失敗のも[と]だ。",
    ]);
  });

  it("open on the phrase the piece runs past (のですが)", () => {
    same("のです AUX: explains", [
      "席を頼んだの[です]が。",
      "席を頼んだの[ですが]。",
    ]);
  });

  it("open on いい, not on a noun it spells with a particle", () => {
    same("いい ADJ: good", ["この車は[いい]ね。", "行けば[いい]んだ。"]);
  });
});

describe("spellings that only look like another word", () => {
  const open = opener(
    [
      noun("一人", "ひとり", "one person"),
      ["一人", "ADV", [], ["just; only"], "adv", undefined, "ひとり"],
      ["がか", "PROPN", [], ["Song of Songs"], "name"],
      ["にし", "PRON", [], ["you (dialect)"], "pron"],
      noun("仮名", "かな", "kana"),
      line("が", "PART", "who does it"),
      line("が", "SCONJ", "but"),
      line("な", "PART", "a feeling"),
      line("か", "PART", "a question"),
      line("に", "PART", "to"),
      line("あと", "NOUN", "after: 食べたあと", "more, still to go: あと三日"),
      noun("寿司", "すし", "sushi"),
      noun("持ち帰り", "もちかえり", "takeaway"),
      ["持ち帰る", "VERB", ["持ち帰り"], ["to take home"], "verb"],
      verb("返る", "かえる", "to come back"),
      verb("帰る", "かえる", "to go home"),
    ],
    ["返る", "帰る"],
  );

  it("counts a person as a noun (一人), not the adverb", () => {
    assert.strictEqual(open("妹が[一人]いる。"), "一人 NOUN: one person");
  });

  it("reads particles as particles (議論が|か, 待つ|に|し, ひでえ|が|な)", () => {
    assert.strictEqual(open("味の議論[が]か？"), "が PART: who does it");
    assert.strictEqual(open("待つ[に]した。"), "に PART: to");
    assert.strictEqual(open("ひでえ[が]な。"), "が SCONJ: but");
  });

  it("opens a verb's stem as the noun before a noun (持ち帰り寿司)", () => {
    assert.strictEqual(
      open("[持ち帰り]寿司を買う。"),
      "持ち帰り NOUN: takeaway",
    );
    assert.strictEqual(
      open("寿司を[持ち帰り]ます。"),
      "持ち帰る VERB: to take home",
    );
  });

  it("goes by the kanji written (帰ろ is 帰る, not 返る)", () => {
    assert.strictEqual(open("もう[帰ろ]"), "帰る VERB: to go home");
  });

  it("opens あと before a number on what is still to go (senseUse)", () => {
    assert.include(open("[あと]三日で終わる。"), "more, still to go");
    assert.include(open("食べた[あと]、寝る。"), "after");
  });
});
