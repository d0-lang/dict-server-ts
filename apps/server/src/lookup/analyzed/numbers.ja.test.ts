import { assert, describe, it } from "@effect/vitest";
import { lookupWord } from "../lookup.ts";
import { dictionary, languageOf } from "../testing/dictionary.ts";
import { inNumerals } from "./numbers.ts";

/**
 * Numbers with counters, on a dictionary with readings: what a browser's
 * segmenter gives is `3|人`, `10|月`, `5|冊`.
 */
describe("numbers and their counters", () => {
  const numbers = dictionary([
    ["十", "NUM", [], ["ten"], "num", undefined, "じゅう"],
    ["一", "NUM", [], ["one"], "num", undefined, "いち"],
    ["一", "PROPN", [], ["a surname"], "name", undefined, "いち"],
    ["五", "NOUN", [], ["five"], "noun", undefined, "いつ"],
    ["五", "NOUN", [], ["five"], "noun", undefined, "ご"],
    ["万", "NOUN", [], ["ten thousand"], "noun", undefined, "まん"],
    ["億", "NUM", [], ["hundred million"], "num", undefined, "おく"],
    ["何", "PRON", [], ["what"], "pron", undefined, "なに"],
    ["何", "X", [], ["how many"], "prefix", undefined, "なん"],
    ["月", "NOUN", [], ["the Moon"], "noun", undefined, "つき"],
    ["月", "PROPN", [], ["a female given name"], "name", undefined, "つき"],
    ["月", "X", [], ["month of the year"], "suffix", undefined, "がつ"],
    ["十月", "NOUN", ["10月"], ["October"], "noun", undefined, "じゅうがつ"],
    ["人", "NOUN", [], ["a person"], "noun", undefined, "ひと"],
    ["人", "X", [], ["counter for people"], "counter", undefined, "にん"],
    // another word that 人 also spells: no counter of 3人
    ["んちゅ", "X", ["人"], ["person (Okinawan)"], "suffix"],
    ["二人", "NOUN", ["2人"], ["two people"], "noun", undefined, "ににん"],
    ["二人", "NOUN", ["2人"], ["two people"], "noun", undefined, "ふたり"],
    ["冊", "X", [], ["books"], "counter", undefined, "さつ"],
    ["年", "NOUN", [], ["a year"], "noun", undefined, "とし"],
    ["年", "X", [], ["years"], "counter", undefined, "ねん"],
    ["円", "NOUN", [], ["a circle"], "noun", undefined, "えん"],
    ["つ", "X", [], ["counter for things"], "counter"],
    ["つ", "SYM", [], ["a giving hand"], "symbol"],
    ["目", "NOUN", [], ["eye"], "noun", undefined, "め"],
    ["目", "X", [], ["-th"], "suffix", undefined, "め"],
    // 三つ目 is the three-eyed, read みつめ; 3つ目 is みっつめ "third"
    [
      "三つ目",
      "NOUN",
      [],
      ["(having) three eyes; three-eyed being"],
      "noun",
      undefined,
      "みつめ",
    ],
    [
      "二つ目",
      "NOUN",
      [],
      ["second (in a series)"],
      "noun",
      undefined,
      "ふたつめ",
    ],
    ["四", "NUM", [], ["four"], "num", undefined, "よん"],
    ["四つ", "NOUN", [], ["four things"], "noun", undefined, "よつ"],
    ["四つ", "NUM", [], ["four; 4"], "num", undefined, "よっつ"],
    ["四つ目", "NOUN", [], ["four-eyed"], "noun", undefined, "よつめ"],
    [
      "一つ目",
      "NOUN",
      [],
      ["one-eyed", "first (in a series); initial"],
      "noun",
      undefined,
      "ひとつめ",
    ],
    ["分", "X", [], ["minutes"], "counter", undefined, "ふん"],
    ["十分", "ADJ", [], ["enough"], "adj", undefined, "じゅうぶん"],
    [
      "十分",
      "NOUN",
      [],
      ["division into ten equal parts"],
      "noun",
      undefined,
      "じゅうぶん",
    ],
    ["十分", "NOUN", [], ["ten minutes"], "noun", undefined, "じっぷん"],
    // JMdict files 番 "number (in a series)" (`n, n-suf`) as a noun's;
    // Wiktionary's counter is "matches"
    [
      "番",
      "NOUN",
      [],
      [
        { gloss: "number (in a series)", alsoPos: ["suffix"] },
        "(one's) turn",
        { gloss: "bout; match", alsoPos: ["suffix"] },
      ],
      "noun",
      undefined,
      "ばん",
    ],
    ["番", "X", [], ["matches"], "counter", undefined, "ばん"],
    // 局 is "bureau" (`n, n-suf`) and "game" (`n, n-suf, ctr`)
    [
      "局",
      "NOUN",
      [],
      [
        { gloss: "bureau; department", alsoPos: ["suffix"] },
        { gloss: "game (of go, shogi, etc.)", alsoPos: ["suffix", "counter"] },
      ],
      "noun",
      undefined,
      "きょく",
    ],
    // JMdict's own counter, and its noun 階 "storey" (`n, n-suf`)
    [
      "階",
      "X",
      [],
      ["counter for storeys and floors of a building"],
      "counter",
      undefined,
      "かい",
    ],
    [
      "階",
      "NOUN",
      [],
      [{ gloss: "storey; story; floor", alsoPos: ["suffix"] }],
      "noun",
      undefined,
      "かい",
    ],
    [
      "号",
      "NOUN",
      [],
      [{ gloss: "number; edition; issue", alsoPos: ["suffix"] }],
      "noun",
      undefined,
      "ごう",
    ],
    [
      "号",
      "X",
      [],
      ["suffix attached to names of ships"],
      "suffix",
      undefined,
      "ごう",
    ],
    ["一番", "ADV", [], ["most"], "adv", undefined, "いちばん"],
    ["一番", "NOUN", [], ["number one"], "noun", undefined, "いちばん"],
    ["一番", "NOUN", [], ["a pair"], "noun", undefined, "ひとつがい"],
    ["節", "X", [], ["verses"], "counter", undefined, "せつ"],
    ["七", "NUM", [], ["seven"], "num", undefined, "なな"],
    ["七節", "NOUN", [], ["a stick insect"], "noun", undefined, "ななふし"],
    ["四月一日", "PROPN", [], ["a surname"], "name", undefined, "わたぬき"],
    ["四月", "NOUN", [], ["April"], "noun", undefined, "しがつ"],
    ["日", "X", [], ["day of the month"], "counter", undefined, "にち"],
    ["三日", "NOUN", [], ["three days"], "noun", undefined, "みっか"],
    ["九日", "NOUN", [], ["nine days"], "noun", undefined, "ここのか"],
    ["三分", "NOUN", [], ["trisection"], "noun", undefined, "さんぶん"],
    ["時間", "NOUN", [], ["hours"], "noun", undefined, "じかん"],
    ["七時", "NOUN", [], ["seven o'clock"], "noun", undefined, "しちじ"],
    ["十分", "NOUN", ["10分"], ["ten minutes"], "noun", undefined, "じっぷん"],
    // 度 counts times read たび, and degrees read ど
    ["度", "X", [], ["times"], "counter", undefined, "たび"],
    // JMdict's counter in Wiktionary's suffix row, and its `n, n-suf` noun
    [
      "度",
      "X",
      [],
      [{ gloss: "counter for occurrences", alsoPos: ["counter"] }],
      "suffix",
      undefined,
      "ど",
    ],
    [
      "度",
      "NOUN",
      [],
      [{ gloss: "degree (angle, temperature)", alsoPos: ["suffix"] }],
      "noun",
      undefined,
      "ど",
    ],
    ["回", "X", [], ["a turn around"], "counter", undefined, "まわり"],
    ["戦", "X", [], ["war; battle"], "suffix", undefined, "せん"],
    ["戦", "NOUN", [], ["battle, conflict, war"], "noun", undefined, "せん"],
    ["回", "X", [], ["counter for occurrences"], "counter", undefined, "かい"],
    ["秒", "X", [], ["seconds"], "counter", undefined, "びょう"],
    ["ヶ月", "X", ["カ月"], ["months"], "counter", undefined, "かげつ"],
    ["カ国", "X", ["ヶ国"], ["countries"], "counter", undefined, "かこく"],
    ["パーセント", "NOUN", ["％", "%"], ["percent"], "noun"],
    ["G", "NOUN", [], ["gravity"], "noun", undefined, "ジー"],
    ["グラム", "NOUN", ["g"], ["gram"], "noun"],
    ["グラム", "X", ["g"], ["gram"], "counter"],
    [
      "第二次世界大戦",
      "PROPN",
      [],
      ["World War II"],
      "name",
      undefined,
      "だいにじせかいたいせん",
    ],
  ]);
  // 階's counter is JMdict's
  numbers.$client.run(
    "UPDATE entries SET pages = ? WHERE lemma = '階' AND source_pos = 'counter'",
    [JSON.stringify(["https://www.edrdg.org/jmwsgi/entr.py?svc=jmdict&q=1"])],
  );
  const language = languageOf("ja_en");
  /** Each entry as `lemma reading`, and `match` when it has one. */
  const shown = (word: string, context?: string) => {
    const { entries, segments } = lookupWord(
      numbers,
      language,
      word,
      context,
      context === undefined ? undefined : 1,
    );
    return {
      entries: entries.map(
        (entry) =>
          `${entry.lemma} ${entry.pron?.reading ?? ""}`.trim() +
          (entry.match === undefined ? "" : ` ${entry.match.join("|")}`),
      ),
      segments: segments?.map(
        (segment) =>
          `${segment.text}: ${(segment.entries ?? []).map((i) => entries[i]!.lemma).join(", ")}`,
      ),
    };
  };

  it("reads a run of digits as one number, under its numerals", () => {
    // the analyzer: 1|0|月
    assert.deepStrictEqual(shown("月", "10月3日に会いましょう。"), {
      entries: ["十月 じゅうがつ 10月", "月 がつ", "月 つき", "十 じゅう"],
      segments: ["10: 十", "月: 月, 月"],
    });
  });

  it("puts the counter's reading and counter entries first, and no names", () => {
    assert.deepStrictEqual(shown("人", "学生が3人います。"), {
      entries: ["3人 さんにん 3人", "人 にん", "人 ひと"],
      segments: ["3: ", "人: 人, 人"],
    });
    assert.deepStrictEqual(shown("年", "1998年には始まった。").entries, [
      "1998年 せんきゅうひゃくきゅうじゅうはちねん 1998年",
      "年 ねん",
      "年 とし",
    ]);
    // a counter after a counter: the ordinal suffix, not "eye", and no symbol
    assert.deepStrictEqual(shown("目", "じゃあ3つ目。").entries, [
      "目 め",
      "目 め",
    ]);
    assert.strictEqual(
      lookupWord(numbers, language, "目", "じゃあ3つ目。", 1).entries[0]!
        .senses[0]!.glosses[0],
      "-th",
    );
    assert.deepStrictEqual(shown("つ", "じゃあ3つ目。").entries, [
      "3つ みっつ 3つ",
      "つ",
    ]);
  });

  it("takes a whole read otherwise than its number and counter for another word", () => {
    // 三つ目 みつめ is not 三つ みっつ and 目: 3つ目 is the ordinal
    assert.notInclude(shown("目", "じゃあ3つ目。").entries.join(" "), "みつめ");
    // a click on the number and its counter shows the two, read as said
    assert.deepStrictEqual(shown("つ", "で4つ目は何だ？"), {
      entries: ["四つ よっつ 4つ", "四つ よつ 4つ", "つ", "四 よん"],
      segments: ["4: 四", "つ: つ"],
    });
    assert.notInclude(
      shown("目", "で4つ目は何だ？").entries.join(" "),
      "よつめ",
    );
    // read so, the whole is the word
    assert.strictEqual(
      shown("目", "2つ目の角を曲がる。").entries[0],
      "二つ目 ふたつめ 2つ目",
    );
    // written with digits, its senses about the number come first
    assert.deepStrictEqual(
      lookupWord(numbers, language, "目", "1つ目は簡単だ。", 1).entries[0]!
        .senses,
      [
        { glosses: ["first (in a series); initial"] },
        { glosses: ["one-eyed"] },
      ],
    );
    // written in numerals, it is any of its words, as the dictionary has them
    assert.strictEqual(
      lookupWord(numbers, language, "三つ目", "三つ目の怪物", 1).entries[0]!
        .senses[0]!.glosses[0],
      "(having) three eyes; three-eyed being",
    );
  });

  it("finds a unit in Latin letters by its spelling, not as the letter is read", () => {
    // the analyzer reads `g` as ジー, which is the entry for gravity alone
    assert.deepStrictEqual(shown("28g", "重さは28gです。"), {
      entries: ["グラム", "G ジー", "グラム"],
      segments: ["28: ", "g: グラム, G, グラム"],
    });
  });

  it("gives a number one entry, read as the analyzer reads it, or none", () => {
    assert.deepStrictEqual(shown("5", "本を5冊買った。").entries, [
      "5冊 ごさつ 5冊",
      "五 ご",
      "冊 さつ",
    ]);
    assert.deepStrictEqual(shown("1998", "1998年には始まった。").entries, [
      "1998年 せんきゅうひゃくきゅうじゅうはちねん 1998年",
      "年 ねん",
      "年 とし",
    ]);
    // a numeral of a big number stands by itself (`2|万`), after the
    // number and its counter
    assert.deepStrictEqual(shown("万", "2万円のローファー。").entries, [
      "2万円 にまんえん 2万円",
      "万 まん",
      "円 えん",
    ]);
  });

  it("reads a number and its counter the dictionary has no entry for", () => {
    assert.deepStrictEqual(shown("冊", "本を5冊買った。"), {
      entries: ["5冊 ごさつ 5冊", "冊 さつ", "五 ご"],
      segments: ["5: 五", "冊: 冊"],
    });
    // with the counter's meaning
    assert.deepStrictEqual(
      lookupWord(numbers, language, "冊", "本を5冊買った。", 1).entries[0]!
        .senses,
      [{ glosses: ["5: books"] }],
    );
    // both readings people say, the one said most first
    assert.deepStrictEqual(shown("冊", "本を8冊買った。").entries.slice(0, 1), [
      "8冊 はっさつ 8冊",
    ]);
    assert.deepStrictEqual(shown("分", "8分待った。").entries.slice(0, 2), [
      "8分 はっぷん 8分",
      "8分 はちふん 8分",
    ]);
    // the pair the click is in
    assert.strictEqual(
      shown("日", "4月11日に会う。").entries[0],
      "11日 じゅういちにち 11日",
    );
  });

  it("takes in the digits a number begins with in the word before", () => {
    // the analyzer: 約7000|万円, the click in the second word; the segments
    // spell the match, as the protocol asks, the digits with no entries
    assert.deepStrictEqual(shown("万", "年俸は約7000万円。"), {
      entries: ["7000万円 ななせんまんえん 7000万円", "万 まん", "円 えん"],
      segments: ["7000: ", "万: 万", "円: 円"],
    });
  });

  it("reads no number and counter a click runs past", () => {
    // the browser's piece `冊目`: no match could hold it
    assert.notInclude(
      shown("冊目", "5冊目を読む。").entries.join(" "),
      "ごさつ",
    );
  });

  it("reads a counter with 間 as the counter before it, then かん", () => {
    // an exception: 4時 is よじ
    assert.strictEqual(
      shown("時間", "4時間かかった。").entries[0],
      "4時間 よじかん 4時間",
    );
    // the dictionary: 三日 is みっか
    assert.strictEqual(
      shown("日間", "3日間いた。").entries[0],
      "3日間 みっかかん 3日間",
    );
    // the rule: 日 after 11 is にち
    assert.strictEqual(
      shown("日間", "11日間いた。").entries[0],
      "11日間 じゅういちにちかん 11日間",
    );
    // the dictionary's word for the count first, then the exceptions (九日
    // くにち is for 19日), over a word that is no count (三分 "trisection")
    assert.deepStrictEqual(shown("日間", "9日間いた。").entries, [
      "9日間 ここのかかん 9日間",
    ]);
    assert.strictEqual(
      shown("日間", "19日間いた。").entries[0],
      "19日間 じゅうくにちかん 19日間",
    );
    assert.strictEqual(
      shown("分間", "3分間待った。").entries[0],
      "3分間 さんぷんかん 3分間",
    );
    // every reading people say of the dictionary's word for the count: the
    // exceptions' (七時 しちじ, ななじ), or the rule's (十分 じっぷん, and
    // じゅっぷん)
    assert.deepStrictEqual(shown("時間", "7時間寝た。").entries.slice(0, 2), [
      "7時間 しちじかん 7時間",
      "7時間 ななじかん 7時間",
    ]);
    assert.deepStrictEqual(
      shown("分間", "10分間待った。").entries.slice(0, 2),
      ["10分間 じゅっぷんかん 10分間", "10分間 じっぷんかん 10分間"],
    );
    // the meaning of the counter before 間, when the dictionary lacks it
    assert.deepStrictEqual(
      lookupWord(numbers, language, "秒間", "3秒間待った。", 1).entries[0]!
        .senses,
      [{ glosses: ["3: seconds"] }],
    );
  });

  it("reads a number in groups of three digits", () => {
    // the analyzer reads 1|,|234, and the segmenter sends 冊 alone
    assert.deepStrictEqual(shown("冊", "本を1,234冊買った。"), {
      entries: ["1,234冊 せんにひゃくさんじゅうよんさつ 1,234冊", "冊 さつ"],
      segments: ["1,: ", "234: ", "冊: 冊"],
    });
    assert.strictEqual(
      shown("冊", "本を1，000冊買った。").entries[0],
      "1，000冊 せんさつ 1，000冊",
    );
    // a list is no number
    assert.strictEqual(shown("冊", "1,2冊ある。").entries[0], "2冊 にさつ 2冊");
  });

  it("reads a percent sign after a number, in either width", () => {
    for (const [word, context] of [
      ["％", "5％増えた。"],
      ["5", "5％増えた。"],
      ["%", "5%増えた。"],
    ] as const) {
      assert.strictEqual(
        shown(word, context).entries[0]?.split(" ")[1],
        "ごパーセント",
        `${word} in ${context}`,
      );
    }
    // after a number in numerals
    assert.strictEqual(
      shown("％", "五％増えた。").entries[0]?.split(" ")[1],
      "ごパーセント",
    );
    // a unit in Latin letters alone is no word (`kg` of `5kg`)
    assert.deepStrictEqual(shown("kg", "5kgの米").entries, []);
    // as written
    assert.strictEqual(
      shown("%", "100%だ").entries[0],
      "100% ひゃくパーセント 100%",
    );
  });

  it("reads a sign by the word it stands for", () => {
    // ℃ is 度, no loanword: さんじゅうど, not さんじゅうド
    assert.strictEqual(
      shown("℃", "気温は30℃だ。").entries[0],
      "30℃ さんじゅうど 30℃",
    );
  });

  it("means by the entries read as the counter is", () => {
    // 度 read ど: the senses tagged a counter's and a suffix's, not たび
    // "times"
    for (const [word, context] of [
      ["℃", "気温は30℃だ。"],
      ["度", "気温は30度だ。"],
    ] as const) {
      assert.deepStrictEqual(
        lookupWord(numbers, language, word, context, 1).entries[0]!.senses,
        [
          {
            glosses: [
              "30: counter for occurrences; degree (angle, temperature)",
            ],
          },
        ],
        context,
      );
    }
    // a second word only when it says something more
    assert.deepStrictEqual(
      lookupWord(numbers, language, "戦", "第3戦で勝った。", 1).entries[0]!
        .senses,
      [{ glosses: ["3: war; battle"] }],
    );
    // a sense the dictionary tags a counter's or a suffix's besides a
    // noun's, over another word's counter entry (番's "matches"); one per
    // entry, so not its "bout; match"
    assert.deepStrictEqual(
      lookupWord(numbers, language, "番", "8番の選手", 1).entries[0]!.senses,
      [{ glosses: ["8: number (in a series)"] }],
    );
    assert.deepStrictEqual(
      lookupWord(numbers, language, "号", "14号に乗った。", 1).entries[0]!
        .senses,
      [{ glosses: ["14: number; edition; issue"] }],
    );
    // a supplement's counter entry before a sense tagged a suffix's
    assert.deepStrictEqual(
      lookupWord(numbers, language, "階", "5階に住む。", 1).entries[0]!.senses,
      [{ glosses: ["5: counter for storeys and floors of a building"] }],
    );
    // of one entry's, a counter's sense before a suffix's
    assert.deepStrictEqual(
      lookupWord(numbers, language, "局", "3局打った。", 1).entries[0]!.senses,
      [{ glosses: ["3: game (of go, shogi, etc.)"] }],
    );
    // 回 read かい: its counter entry, not まわり's
    assert.deepStrictEqual(
      lookupWord(numbers, language, "回", "13回行った。", 1).entries[0]!.senses,
      [{ glosses: ["13: counter for occurrences"] }],
    );
  });

  it("reads no number after a decimal point", () => {
    assert.notInclude(shown("冊", "3.5冊ある。").entries.join(" "), "ごさつ");
  });

  it("reads no number after a word that stands for one", () => {
    // 何億人 is なんおくにん, not 何 and おくにん
    assert.notInclude(
      shown("人", "何億人もいる。").entries.join(" "),
      "おくにん",
    );
  });

  it("shows a word the analyzer tags as a numeral by its own entries", () => {
    // the analyzer: 何|億|人, all three numerals but 人
    assert.deepStrictEqual(shown("何", "何億人もいる。"), {
      entries: ["何 なん"],
      segments: undefined,
    });
    assert.deepStrictEqual(shown("億", "何億人もいる。"), {
      entries: ["億 おく"],
      segments: undefined,
    });
  });

  it("takes the whole's irregular reading from the number written in numerals", () => {
    // the analyzer reads 2|人 as に + にん, and 二人 as ふたり
    assert.deepStrictEqual(shown("人", "2人で行った。").entries.slice(0, 2), [
      "二人 ふたり 2人",
      "二人 ににん 2人",
    ]);
  });

  it("shows a word written with digits by the entries of its number", () => {
    // 十分 is mostly "enough"; 10分 is always ten minutes, read じっぷん
    assert.deepStrictEqual(shown("分", "10分待った。").entries, [
      "十分 じっぷん 10分",
      "分 ふん",
      "十 じゅう",
    ]);
    // written in kanji, every entry of the word answers
    assert.include(
      lookupWord(numbers, language, "十分", "十分です。", 1).entries.flatMap(
        (entry) => entry.senses.flatMap((sense) => sense.glosses),
      ),
      "enough",
    );
    // the other entries read like the number's are the same word: 一番
    // "number one" and "most", not ひとつがい "a pair"
    assert.deepStrictEqual(
      lookupWord(numbers, language, "番", "1番好きだ。", 1)
        .entries.filter((entry) => entry.lemma === "一番")
        .map((entry) => `${entry.pos} ${entry.pron?.reading}`),
      ["NOUN いちばん", "ADV いちばん"],
    );
    // no entry about a number: the number and its counter
    assert.deepStrictEqual(shown("節", "第7節を読む。").entries, [
      "7節 ななせつ 7節",
      "節 せつ",
      "七 なな",
    ]);
    // a month is one
    assert.strictEqual(
      shown("月", "4月に行く。").entries[0],
      "四月 しがつ 4月",
    );
  });

  it("takes no name for a date, and a name read with its number", () => {
    // 四月一日 the surname is read わたぬき, with no four and no one in it
    assert.strictEqual(
      shown("日", "4月1日に会う。").entries[0],
      "1日 いちにち 1日",
    );
    assert.strictEqual(
      shown("月", "4月1日に会う。").entries[0],
      "四月 しがつ 4月",
    );
    assert.strictEqual(
      shown("世界", "第2次世界大戦が終わった。").entries[0],
      "第二次世界大戦 だいにじせかいたいせん 第2次世界大戦",
    );
  });

  it("splits a number and its counter without a sentence", () => {
    // the counter first, when the click covers it
    assert.deepStrictEqual(shown("5冊"), {
      entries: ["5冊 ごさつ", "冊 さつ", "五 ご"],
      segments: ["5: 五", "冊: 冊"],
    });
    assert.deepStrictEqual(shown("1998年").segments, ["1998: ", "年: 年, 年"]);
  });

  it("reads a counter written with a small ヶ or カ in its own sound", () => {
    assert.deepStrictEqual(shown("月", "18ヶ月かかった。").entries, [
      "18ヶ月 じゅうはっかげつ 18ヶ月",
      "18ヶ月 じゅうはちかげつ 18ヶ月",
      "ヶ月 かげつ",
    ]);
    assert.deepStrictEqual(shown("国", "10カ国を回った。").entries, [
      "10カ国 じゅっかこく 10カ国",
      "10カ国 じっかこく 10カ国",
      "カ国 かこく",
      "十 じゅう",
    ]);
  });

  it("reads digits the analyzer does not know as a number", () => {
    // the analyzer: 3000 as one unknown morpheme, but 5|0|0|0
    assert.deepStrictEqual(shown("円", "3000円です。").entries, [
      "3000円 さんぜんえん 3000円",
      "円 えん",
    ]);
    assert.deepStrictEqual(shown("円", "10000円です。").entries, [
      "10000円 いちまんえん 10000円",
      "円 えん",
    ]);
  });

  it("reads numerals written digit by digit before a myriad", () => {
    assert.deepStrictEqual(shown("円", "二〇〇〇万円です。").entries, [
      "二〇〇〇万円 にせんまんえん 二〇〇〇万円",
      "円 えん",
    ]);
  });

  it("writes digits as numerals", () => {
    const numerals = language.context.analyzer!.numerals!;
    assert.strictEqual(inNumerals("10", numerals), "十");
    assert.strictEqual(inNumerals("1998", numerals), "千九百九十八");
    assert.strictEqual(inNumerals("20000", numerals), "二万");
    assert.strictEqual(inNumerals("100000000", numerals), "一億");
    assert.strictEqual(inNumerals("0", numerals), "〇");
    assert.strictEqual(inNumerals("10月", numerals), "十月");
    assert.strictEqual(inNumerals("月", numerals), undefined);
    assert.strictEqual(inNumerals("1".repeat(17), numerals), undefined);
  });
});
