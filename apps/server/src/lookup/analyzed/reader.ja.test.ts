import { assert, describe, it } from "@effect/vitest";
import { FormSource } from "@dict/core/schema";
import { lookupWord } from "../lookup.ts";
import { dictionary, languageOf, lemmas } from "../testing/dictionary.ts";
import { japanese } from "../testing/japanese.ts";

const lookup = (word: string, context?: string) =>
  lookupWord(
    japanese,
    languageOf("ja_en"),
    word,
    context,
    context === undefined ? undefined : 1,
  );

/** The parts as `text: lemma, lemma`, for reading at a glance. */
const parts = (word: string, context: string) => {
  const { entries, segments } = lookup(word, context);
  return segments?.map(
    (segment) =>
      `${segment.text}: ${(segment.entries ?? []).map((i) => entries[i]!.lemma).join(", ")}`,
  );
};

describe("words found by the analyzer, in a script without spaces", () => {
  it("reads a piece the segmenter cut off as the whole inflected word", () => {
    // Intl.Segmenter: 食|べ|ま|した
    const context = "昨日、寿司を食べました。";
    for (const piece of ["食", "べ", "した"]) {
      const { entries } = lookup(piece, context);
      assert.strictEqual(entries[0]!.lemma, "食べる");
      assert.deepStrictEqual(entries[0]!.match, ["食べました"]);
    }
    // The stem shows the verb, not an entry spelled as the stem.
    assert.deepStrictEqual(parts("食", context), [
      "食べ: 食べる",
      "まし: ます",
      "た: た",
    ]);
  });

  it("joins a する-noun, the て form and the verb after it into one word", () => {
    // Intl.Segmenter: 勉強|し|てい|ます
    const context = "毎日、日本語を勉強しています。";
    const { entries } = lookup("し", context);
    assert.strictEqual(entries[0]!.lemma, "勉強");
    assert.strictEqual(entries[0]!.pos, "VERB");
    assert.deepStrictEqual(entries[0]!.match, ["勉強しています"]);
    // The て form ends the piece before it, labelled, with the て line.
    assert.deepStrictEqual(parts("し", context), [
      "勉強: 勉強",
      "して: する, て",
      "います: いる, ます",
    ]);
    const suru = entries.find((entry) => entry.lemma === "する")!;
    assert.deepStrictEqual(suru.labels, ["て form"]);
  });

  it("shows a word written in kanji as written, not the analyzer's lemma for its reading", () => {
    // UniDic's lemma of 採る is 取る.
    const db = dictionary([
      ["取る", "VERB", [], ["to take"]],
      ["採る", "VERB", [], ["to pick"]],
      ["た", "AUX", [], ["past"], "grammar"],
    ]);
    const { entries, segments } = lookupWord(
      db,
      languageOf("ja_en"),
      "採っ",
      "花を採った",
      1,
    );
    assert.deepStrictEqual(
      entries.map((entry) => entry.lemma),
      ["採る", "た"],
    );
    assert.deepStrictEqual(
      segments?.map((segment) => segment.text),
      ["採っ", "た"],
    );
  });

  it("shows the verb before a noun spelled as its stem, when the analyzer reads the verb", () => {
    const db = dictionary([
      ["受け", "NOUN", [], ["receiving"]],
      ["受ける", "VERB", ["受け"], ["to receive"]],
    ]);
    const look = (context: string) =>
      lookupWord(db, languageOf("ja_en"), "受け", context, 1).entries.map(
        (entry) => entry.lemma,
      );
    assert.deepStrictEqual(look("衝撃を受け、驚いた"), ["受ける", "受け"]);
  });

  it("shows a verb's stem by the verb alone, not words spelled as the stem or its suffix (つけ of つけた)", () => {
    const db = dictionary([
      ["付ける", "VERB", ["つけ", "つけた", "つける"], ["to attach"]],
      ["付ける", "X", ["つける"], ["be accustomed to"], "suffix"],
      ["つけ", "NOUN", [], ["bill"]],
      ["電気", "NOUN", [], ["electricity"]],
      ["を", "PART", [], ["object"], "grammar"],
      ["た", "AUX", [], ["past"], "grammar"],
    ]);
    const { entries, segments } = lookupWord(
      db,
      languageOf("ja_en"),
      "つけ",
      "電気をつけた",
      1,
    );
    assert.deepStrictEqual(
      entries.map((entry) => `${entry.lemma} ${entry.senses[0]!.glosses[0]}`),
      ["付ける to attach", "た past"],
    );
    assert.deepStrictEqual(
      segments?.map((segment) => segment.text),
      ["つけ", "た"],
    );
  });

  it("splits a piece that ends inside a word, though the dictionary has the piece (何で of 何|でしょう)", () => {
    const db = dictionary([
      ["何", "PRON", [], ["what"]],
      ["何で", "ADV", ["なんで"], ["why"]],
      ["でしょう", "AUX", [], ["probably"], "grammar"],
    ]);
    // Intl.Segmenter: 何で|しょう; UniDic: 何|でしょう.
    const { entries, segments } = lookupWord(
      db,
      languageOf("ja_en"),
      "何で",
      "何でしょう",
      1,
    );
    assert.deepStrictEqual(
      entries.map((entry) => entry.lemma),
      ["何", "でしょう"],
    );
    assert.deepStrictEqual(
      segments?.map((segment) => segment.text),
      ["何", "でしょう"],
    );
    // Where it ends a word, it is the word (何|で "why").
    assert.deepStrictEqual(
      lookupWord(
        db,
        languageOf("ja_en"),
        "何で",
        "何でそんなことを",
        1,
      ).entries.map((entry) => entry.lemma),
      ["何で"],
    );
  });

  it("reads a verb's stem cut short as the verb, not a word spelled alike (あ of あんだ)", () => {
    const db = dictionary([
      ["あ", "INTJ", [], ["ah"], "grammar"],
      ["ある", "VERB", [], ["to exist"]],
      ["手", "NOUN", [], ["hand"]],
      ["は", "PART", [], ["topic"]],
      ["んだ", "AUX", [], ["explains"], "grammar"],
    ]);
    // UniDic: 手|は|あ|ん|だ, あ the verb ある with its る dropped.
    const { entries, segments } = lookupWord(
      db,
      languageOf("ja_en"),
      "はあん",
      "手はあんだ",
      1,
    );
    const a = segments?.find((segment) => segment.text === "あ");
    assert.deepStrictEqual(
      a?.entries?.map((i) => entries[i]!.lemma),
      ["ある"],
    );
  });

  it("labels a ば form run into the verb (行きゃ, できゃ)", () => {
    const db = dictionary([
      ["行く", "VERB", [], ["to go"]],
      ["飲む", "VERB", [], ["to drink"]],
      ["いい", "ADJ", [], ["good"]],
      // Wiktionary spells ていく casually てく
      ["ていく", "AUX", ["てく"], ["go on doing"], "grammar"],
      ["てくる", "AUX", [], ["come to do"], "grammar"],
      ["て", "PART", [], ["and"], "grammar"],
      ["なきゃ", "AUX", [], ["have to"], "grammar"],
      ["食べる", "VERB", [], ["to eat"]],
    ]);
    const labelled = (word: string, context: string) =>
      lookupWord(db, languageOf("ja_en"), word, context, 1).entries.flatMap(
        (entry) =>
          entry.labels?.includes("ば form") === true ? [entry.lemma] : [],
      );
    // UniDic: 行きゃ is one morpheme, 行く in its fused ば form.
    assert.deepStrictEqual(labelled("行きゃ", "早く行きゃいい"), ["行く"]);
    // できゃ: ていく (casual てく) in it.
    assert.deepStrictEqual(labelled("飲", "飲んできゃいい"), ["ていく"]);
    // After the て form: で|くりゃ is てくる (くれば).
    assert.deepStrictEqual(labelled("飲", "飲んでくりゃいい"), ["てくる"]);
    // A line spelled as written says it already.
    assert.deepStrictEqual(labelled("食べ", "食べなきゃ"), []);
  });

  it("labels a verb's can, will and command (使えません, 見つけよう, 行け)", () => {
    const db = dictionary([
      ["使う", "VERB", [], ["to use"]],
      ["見つける", "VERB", [], ["to find"]],
      ["行く", "VERB", [], ["to go"]],
      ["だ", "AUX", ["だろう"], ["is"], "grammar"],
      ["食べる", "VERB", ["食べ"], ["to eat"]],
      ["忘れる", "VERB", ["わすれる"], ["to forget"]],
    ]);
    const labels = (word: string, context: string) =>
      lookupWord(db, languageOf("ja_en"), word, context, 1).entries[0]!
        .labels ?? [];
    // UniDic: 使え is 使える, filed under 使う.
    assert.include(labels("使え", "お湯が使えません。"), "can");
    assert.notInclude(labels("使", "お湯を使います。"), "can");
    // わすれる is made from no other verb, though it ends in れる.
    assert.notInclude(labels("わすれ", "宿題をわすれました。"), "can");
    assert.include(labels("見つけよう", "駅を見つけよう。"), "I'll, let's");
    assert.include(labels("行け", "早く行け。"), "do it!");
    // An ending's own form says nothing of the verb (だろう).
    assert.notInclude(labels("だろう", "犬だろう。"), "I'll, let's");
  });

  it("labels can on the verb as the text spells it, not on the verb made from it", () => {
    const db = dictionary([
      ["帰る", "VERB", ["帰れる"], ["to go home"]],
      ["返る", "VERB", ["返れる"], ["to come back"]],
      ["使う", "VERB", ["使える"], ["to use"]],
      ["使える", "VERB", [], ["to be usable"]],
    ]);
    const labels = (word: string, context: string) =>
      lookupWord(db, languageOf("ja_en"), word, context, 1).entries.map(
        ({ lemma, labels }) => [lemma, labels?.includes("can") === true],
      );
    // UniDic: 帰れる is 返る. One piece, so the plain entries answer.
    assert.deepStrictEqual(labels("帰れる", "早く帰れるわ。"), [
      ["帰る", true],
    ]);
    assert.deepStrictEqual(
      new Map(labels("使える", "まだ使える。") as Array<[string, boolean]>),
      new Map([
        ["使う", true],
        ["使える", false],
      ]),
    );
  });

  it("shows a suffix's own line, not the particle's (高さ), and no noun for た + じゃ", () => {
    const db = dictionary([
      ["高い", "ADJ", [], ["high"]],
      ["さ", "PART", [], ["you know"], "grammar"],
      ["さ", "X", [], ["-ness"], "grammar"],
      ["食べる", "VERB", [], ["to eat"]],
      ["た", "AUX", [], ["past"], "grammar"],
      ["じゃない", "AUX", [], ["isn't it?"], "grammar"],
      ["ただ", "NOUN", ["たじゃ"], ["just"], "grammar"],
    ]);
    const lemmas = (word: string, context: string) =>
      lookupWord(db, languageOf("ja_en"), word, context, 1).entries.map(
        ({ lemma, pos }) => `${lemma} ${pos}`,
      );
    assert.deepStrictEqual(lemmas("さ", "高さがある。"), ["高い ADJ", "さ X"]);
    assert.deepStrictEqual(lemmas("さ", "昨日さ、見たよ。")[0], "さ PART");
    assert.notInclude(lemmas("た", "もう食べたじゃないの。"), "ただ NOUN");
  });

  it("joins に to a な-adjective as its adverb, and leaves いい after it a word of its own", () => {
    const db = dictionary([
      ["普通", "ADJ", ["普通に"], ["ordinary"]],
      ["いい", "ADJ", [], ["good"]],
      ["に", "PART", [], ["to, at"]],
      ["機種", "NOUN", [], ["model"]],
      ["だ", "AUX", [], ["is"], "grammar"],
      ["に", "X", [], ["after a な-adjective: makes it an adverb"], "grammar"],
      ["やる", "VERB", ["やり"], ["to do"]],
      ["たい", "AUX", ["たく"], ["want to"], "grammar"],
      ["ない", "AUX", [], ["not"], "grammar"],
    ]);
    const look = (word: string, context: string) =>
      lookupWord(db, languageOf("ja_en"), word, context, 1).entries.map(
        (entry) =>
          `${entry.lemma} ${entry.pos}${entry.labels ? ` (${entry.labels.join(", ")})` : ""}`,
      );
    // UniDic: 普通|に|いい, with に the auxiliary だ, not the particle.
    // With に's own line, not だ's (its base form), which reads as "is".
    assert.deepStrictEqual(look("に", "普通にいい機種です。"), [
      "普通 ADJ (adverb)",
      "に X",
    ]);
    assert.deepStrictEqual(look("いい", "普通にいい機種です。"), ["いい ADJ"]);
    // A word spelled as written stays first: 別に "not particularly", then
    // 別 (UniDic: a noun used as a な-adjective) as the adverb.
    const betsu = dictionary([
      // Read as the whole word, which the analyzer reads べつ|に.
      [
        "別に",
        "INTJ",
        [],
        ["not particularly"],
        undefined,
        undefined,
        "べつに",
      ],
      ["別", "ADJ", ["別に"], ["separate"], undefined, undefined, "べつ"],
      ["いい", "ADJ", [], ["good"]],
      ["だ", "AUX", [], ["is"], "grammar"],
    ]);
    assert.deepStrictEqual(
      lookupWord(betsu, languageOf("ja_en"), "別", "別にいいんだけど。", 1)
        .entries.slice(0, 2)
        .map((entry) => `${entry.lemma} ${entry.pos}`),
      ["別に INTJ", "別 ADJ"],
    );
    // An adjective's form is of an adjective entry: 風 (UniDic: a noun used
    // as a な-adjective) is also a spelling of 振りする, which is no adverb.
    const fuu = dictionary([
      ["風", "NOUN", [], ["way, manner"], undefined, undefined, "ふう"],
      ["振りする", "VERB", ["風"], ["to pretend"]],
      ["だ", "AUX", [], ["is"], "grammar"],
    ]);
    assert.strictEqual(
      lookupWord(fuu, languageOf("ja_en"), "風", "こんな風に考える。", 1)
        .entries[0]!.lemma,
      "風",
    );
    // After an auxiliary, ない still joins: やり|たく|ない.
    assert.deepStrictEqual(look("ない", "やりたくない。"), [
      "ない AUX",
      "やる VERB",
      "たい AUX",
    ]);
  });

  it("splits a word made with suffixes into the words it holds, opening on the clicked one", () => {
    const db = dictionary([
      ["電化", "NOUN", [], ["electrification"]],
      ["製品", "NOUN", [], ["product"]],
      ["製", "NOUN", [], ["made in"]],
      ["品", "NOUN", [], ["article"]],
    ]);
    // the analyzer: 電化|製|品, 製 and 品 suffixes
    const { entries, segments } = lookupWord(
      db,
      languageOf("ja_en"),
      "製品",
      "電化製品の回路。",
      1,
    );
    assert.deepStrictEqual(
      segments?.map((segment) => segment.text),
      ["電化", "製品"],
    );
    assert.strictEqual(entries[0]!.lemma, "製品");
  });

  it("shows a suffix by its entries as a suffix, read as after the word", () => {
    const db = dictionary([
      ["基礎", "NOUN", [], ["foundation"], "noun", undefined, "きそ"],
      ["的", "X", [], ["-ic, -ical"], "suffix", undefined, "てき"],
      ["的", "X", [], ["target", "bright"], "affix", undefined, "てき"],
      ["的", "NOUN", [], ["a target"], "noun", undefined, "まと"],
      ["日本", "PROPN", [], ["Japan"], "name", undefined, "にほん"],
      ["人", "NOUN", [], ["a person"], "noun", undefined, "ひと"],
      ["人", "X", [], ["counter for people"], "counter", undefined, "にん"],
      ["人", "X", [], ["person from"], "suffix", undefined, "じん"],
    ]);
    const partsOf = (word: string, context: string) => {
      const { entries, segments } = lookupWord(
        db,
        languageOf("ja_en"),
        word,
        context,
        1,
      );
      return segments?.map(
        (segment) =>
          `${segment.text}: ${(segment.entries ?? []).map((i) => entries[i]!.senses[0]!.glosses[0]).join(", ")}`,
      );
    };
    // the analyzer: 基礎|的 (接尾辞, テキ), not the kanji in 目的, nor まと
    assert.deepStrictEqual(partsOf("基礎", "基礎的な知識。"), [
      "基礎: foundation",
      "的: -ic, -ical",
    ]);
    // the analyzer: 日本|人 (接尾辞, ニン, its lemma's reading), so じん the
    // suffix, though read otherwise
    assert.deepStrictEqual(partsOf("人", "日本人です。"), [
      "日本: Japan",
      "人: person from",
    ]);
  });

  it("gives the word's entries to a head with none of its own, so it can be picked", () => {
    const db = dictionary([
      // The dictionary has 飲む under its kana, as Wiktionary does.
      ["のむ", "VERB", ["飲む"], ["to drink"]],
      ["せる", "AUX", [], ["make or let (someone) do"], "grammar"],
      ["て", "PART", [], ["and (te form)"], "grammar"],
      ["頂く", "VERB", ["いただく"], ["to receive"]],
      ["過", "NOUN", [], ["excess"]],
      ["電流", "NOUN", [], ["electric current"]],
    ]);
    const language = languageOf("ja_en");
    const partsOf = (word: string, context: string) => {
      const { entries, segments } = lookupWord(db, language, word, context, 1);
      return {
        // every entry in a part: none for the whole word above them
        whole:
          entries.length -
          (segments ?? []).flatMap((s) => s.entries ?? []).length,
        parts: segments?.map(
          (segment) =>
            `${segment.text}: ${(segment.entries ?? []).map((i) => entries[i]!.lemma).join(", ")}`,
        ),
        first: entries[0]!.lemma,
      };
    };
    // the analyzer: 飲ま|せ|て|いただき; the segmenter sends 飲
    assert.deepStrictEqual(partsOf("飲", "飲ませていただきます。"), {
      whole: 0,
      parts: ["飲ま: のむ", "せて: せる, て", "いただきます: 頂く"],
      first: "のむ",
    });
    // the analyzer: 過 (a prefix)|電流; 過電流 has no entry
    assert.deepStrictEqual(partsOf("過", "過電流が流れた。"), {
      whole: 0,
      parts: ["過: 過", "電流: 電流"],
      first: "電流",
    });
  });

  it("reads よ between two nouns as the particle, not the stem of よい", () => {
    const db = dictionary([
      ["よ", "PART", [], ["used to address someone; O"]],
      ["良い", "ADJ", ["よい"], ["good"]],
      ["鏡", "NOUN", [], ["mirror"]],
      ["気持ち", "NOUN", [], ["feeling"]],
    ]);
    const language = languageOf("ja_en");
    // UniDic: 鏡|よ (よい's stem)|鏡 (a suffix)|よ
    for (const at of [1, 2]) {
      const { entries, segments } = lookupWord(
        db,
        language,
        "よ",
        "鏡よ鏡よ。",
        at,
      );
      assert.isUndefined(segments);
      assert.deepStrictEqual(
        entries.map((entry) => [entry.lemma, entry.match]),
        [["よ", undefined]],
      );
    }
    // the stem before さ|そう stays 良い
    const good = lookupWord(db, language, "よ", "気持ちよさそうだ。", 1);
    assert.strictEqual(good.entries[0]!.lemma, "良い");
  });

  it("joins ながら after the verb, as the て form", () => {
    assert.deepStrictEqual(parts("実", "実験しながら話す。"), [
      // 実験 is the head's entry, so its part can be picked
      "実験: 実験",
      "し: する",
      "ながら: ながら",
    ]);
  });

  it("gives a piece cut across two words both, the one that holds most of it first", () => {
    // Intl.Segmenter: ありま|すか; the analyzer: あり|ます, か
    const context = "東京に行ったことがありますか。";
    const { entries } = lookup("すか", context);
    assert.strictEqual(entries[0]!.lemma, "ある");
    // the run of both words, which holds the clicked piece
    assert.deepStrictEqual(entries[0]!.match, ["ありますか"]);
    // あります is only a form of ある: split as a click inside it shows it
    assert.deepStrictEqual(parts("すか", context), [
      "あり: ある, ある",
      "ます: ます",
      "か: か",
    ]);
  });

  it("ranks the analyzer's lemma first among words written alike", () => {
    // いら is いる "to need" (要る), not いる "to be" (居る)
    assert.strictEqual(
      lookup("い", "何もいらないね。").entries[0]!.lemma,
      "要る",
    );
  });

  it("puts a phrase of several words first, written either way", () => {
    const found = lookup("入る", "安定して手に入るようになった。").entries;
    assert.deepStrictEqual(
      found.map((entry) => entry.lemma),
      ["手に入る", "入る"],
    );
    assert.deepStrictEqual(found[0]!.match, ["手に入る"]);
    // the clicked word's own entry underlines nothing
    assert.isUndefined(found[1]!.match);
    // かもしれない, spelled かも知れない in the dictionary
    const { entries } = lookup("れ", "影響はないのかもしれないですけど。");
    assert.strictEqual(entries[0]!.lemma, "かも知れない");
    assert.deepStrictEqual(entries[0]!.match, ["かもしれない"]);
  });

  it("takes no one-word entry for a phrase", () => {
    // にあわせて is a form of 似合う, but here it is に + あわせて
    assert.strictEqual(
      lookup("あわせて", "ダイヤ改正にあわせて予定した。").entries[0]!.lemma,
      "合わせる",
    );
  });

  it("leaves a word the segmenter keeps whole, and a lookup without context, as they are", () => {
    const { entries } = lookup("日本語", "毎日、日本語を勉強しています。");
    assert.deepStrictEqual(
      entries.map((entry) => entry.lemma),
      ["日本語"],
    );
    assert.isUndefined(entries[0]!.match);
    assert.deepStrictEqual(lemmas(japanese, "ja_en", "食"), ["食"]);
  });

  it("joins no prefix onto a number", () => {
    assert.isUndefined(
      lookup("約", "奠都から約30年になる。").entries[0]!.match,
    );
  });

  it("ranks a kana syllable entry after the word's other entries", () => {
    assert.strictEqual(
      lookup("た").entries.at(-1)!.senses[0]!.glosses[0],
      "The hiragana syllable た",
    );
  });

  it("leaves a piece over several words to the analyzer when the dictionary only redirects it", () => {
    // よね (the segmenter's piece, よ + ね) is redirected to 米 "rice"
    const db = dictionary([
      ["よ", "PART", [], ["emphasis"]],
      ["ね", "PART", [], ["right?"]],
      ["米", "NOUN", [], ["rice"]],
      ["そうですね", "INTJ", [], ["that's right"]],
    ]);
    db.$client.run(
      "INSERT INTO forms (form, entry_id, source) VALUES ('よね', 3, ?)",
      [FormSource.Redirect],
    );
    const language = languageOf("ja_en");
    // both words as parts of the clicked piece, with nothing underlined
    const { entries, segments } = lookupWord(
      db,
      language,
      "よね",
      "できないですよね。",
      1,
    );
    assert.deepStrictEqual(
      entries.map((entry) => [entry.lemma, entry.match]),
      [
        ["よ", undefined],
        ["ね", undefined],
      ],
    );
    assert.deepStrictEqual(segments, [
      { text: "よ", entries: [0] },
      { text: "ね", entries: [1], word: 1 },
    ]);
    // a piece the dictionary spells as a word is left to the plain lookup
    assert.strictEqual(
      lookupWord(db, language, "そうですね", "そうですね、確かに。", 1)
        .entries[0]!.lemma,
      "そうですね",
    );
  });

  it("ranks a clicked word's entries by the analyzer's lemma, with nothing underlined", () => {
    // みる is redirected to 海松 "seaweed", which ranks with lemmas; here it is 見る
    const db = dictionary([
      ["海松", "NOUN", [], ["a seaweed"]],
      ["見る", "VERB", ["みる"], ["to see"]],
      ["海", "NOUN", [], ["sea"]],
    ]);
    db.$client.run(
      "INSERT INTO forms (form, entry_id, source) VALUES ('みる', 1, ?)",
      [FormSource.Redirect],
    );
    const { entries } = lookupWord(
      db,
      languageOf("ja_en"),
      "みる",
      "海をみる。",
      1,
    );
    assert.deepStrictEqual(
      entries.map((entry) => entry.lemma),
      ["見る", "海松"],
    );
    assert.isUndefined(entries[0]!.match);
  });

  it("finds a phrase longer than the segmenter's piece before the piece", () => {
    const db = dictionary([
      ["による", "ADP", [], ["by"], "grammar"],
      ["によると", "ADP", [], ["according to"], "grammar"],
      ["記録", "NOUN", [], ["record"]],
    ]);
    // Intl.Segmenter: 記録|による|と; the analyzer: 記録|に|よる|と
    const { entries } = lookupWord(
      db,
      languageOf("ja_en"),
      "による",
      "記録によると、晴れた。",
      1,
    );
    assert.strictEqual(entries[0]!.lemma, "によると");
    assert.deepStrictEqual(entries[0]!.match, ["によると"]);
  });

  it("puts a kana word's kanji lemma first, when its own entries miss the analyzer's part of speech", () => {
    const db = dictionary([
      ["もの", "PART", [], ["because"]],
      ["物", "NOUN", [], ["thing"]],
      ["ちょっと", "ADV", [], ["a little"]],
      ["一寸", "NOUN", ["ちょっと"], ["a unit of length"]],
      ["一寸", "ADV", [], ["a little"]],
    ]);
    const language = languageOf("ja_en");
    // the analyzer reads もの as the noun 物, and もの has only a particle entry
    assert.deepStrictEqual(
      lookupWord(db, language, "もの", "よくあるもの。", 1).entries.map(
        (entry) => entry.lemma,
      ),
      ["物", "もの"],
    );
    // ちょっと has an adverb entry of its own: 一寸 stays behind it
    assert.strictEqual(
      lookupWord(db, language, "ちょっと", "ちょっと待って。", 1).entries[0]!
        .lemma,
      "ちょっと",
    );
  });

  it("takes the word that holds most of the clicked piece", () => {
    const db = dictionary([
      ["思う", "VERB", ["思っ", "思った"], ["to think"]],
      ["より", "PART", [], ["than"]],
      ["た", "AUX", [], ["past"], "grammar"],
    ]);
    // Intl.Segmenter: 思っ|たより; the analyzer: 思っ|た|より
    const { entries, segments } = lookupWord(
      db,
      languageOf("ja_en"),
      "たより",
      "思ったより安い。",
      1,
    );
    assert.deepStrictEqual(
      entries.map((entry) => [entry.lemma, entry.match]),
      [
        ["より", ["思ったより"]],
        ["思う", undefined],
        ["た", undefined],
      ],
    );
    // in written order, though より is ranked first
    assert.deepStrictEqual(segments, [
      { text: "思っ", entries: [1] },
      { text: "た", entries: [2] },
      { text: "より", entries: [0], word: 1 },
    ]);
  });

  it("leaves a piece to the plain lookup when the dictionary lacks the word that holds most of it", () => {
    const db = dictionary([
      ["でも", "PART", [], ["even"]],
      ["も", "PART", [], ["also"]],
    ]);
    // the analyzer: 横ばえで|も, and 横ばえ is no word the dictionary has
    const { entries, segments } = lookupWord(
      db,
      languageOf("ja_en"),
      "でも",
      "あの横ばえでも朝から大幅安に。",
      1,
    );
    assert.deepStrictEqual(
      entries.map((entry) => entry.lemma),
      ["でも"],
    );
    assert.isUndefined(segments);
  });

  it("splits a compound the segmenter keeps whole into its words", () => {
    const db = dictionary([
      ["年", "NOUN", [], ["year"]],
      ["前", "NOUN", [], ["before, ago"]],
    ]);
    // Intl.Segmenter: 年前, one piece; the analyzer: 2900年|前
    const { entries, segments } = lookupWord(
      db,
      languageOf("ja_en"),
      "年前",
      "約2900年前に噴火した。",
      1,
    );
    assert.deepStrictEqual(
      segments?.map(
        (segment) =>
          `${segment.text}: ${(segment.entries ?? []).map((i) => entries[i]!.lemma).join(", ")}`,
      ),
      ["2900年: 年", "前: 前"],
    );
    // the piece starts inside 2900年, so the parts spell more than the piece
    assert.deepStrictEqual(entries[0]!.match, ["2900年前"]);
  });

  it("lets the dictionary's word answer for a piece of content words the analyzer cut", () => {
    const db = dictionary([
      ["年代", "NOUN", [], ["era; decade"]],
      ["年", "NOUN", [], ["year"]],
      ["代", "NOUN", [], ["generation"]],
      ["とも", "PART", [], ["even if"]],
      ["と", "PART", [], ["as"]],
      ["も", "PART", [], ["also"]],
    ]);
    const language = languageOf("ja_en");
    // the analyzer: 2000年|代, because of the number
    const compound = lookupWord(
      db,
      language,
      "年代",
      "2000年代に入り、公的資金を注入した。",
      1,
    );
    assert.deepStrictEqual(
      compound.entries.map((entry) => [entry.lemma, entry.match]),
      [["年代", undefined]],
    );
    assert.isUndefined(compound.segments);
    // と|も are particles, which stand next to any word: the analyzer's cut stays
    const particles = lookupWord(
      db,
      language,
      "とも",
      "資源の博物館とも呼ばれている。",
      1,
    );
    assert.deepStrictEqual(
      particles.segments?.map(
        (segment) =>
          `${segment.text}: ${(segment.entries ?? []).map((i) => particles.entries[i]!.lemma).join(", ")}`,
      ),
      ["と: と", "も: も"],
    );
  });

  it("underlines nothing when the words are the clicked piece, and for the piece's own entries", () => {
    const db = dictionary([
      ["そう", "ADV", [], ["so"]],
      ["する", "VERB", ["し", "して"], ["to do"]],
      ["甲子", "NOUN", [], ["Wood Rat"]],
      ["園", "NOUN", [], ["garden"]],
    ]);
    const language = languageOf("ja_en");
    const read = (word: string, context: string) => {
      const { entries, segments } = lookupWord(db, language, word, context, 1);
      return {
        matches: entries.map((entry) => entry.match),
        parts: segments?.map(
          (segment) =>
            `${segment.text}: ${(segment.entries ?? []).map((i) => entries[i]!.lemma).join(", ")}`,
        ),
      };
    };
    // Intl.Segmenter: そうして, one piece; the analyzer: そう|して
    assert.deepStrictEqual(read("そうして", "そうしてそれだけの事をした。"), {
      matches: [undefined, undefined],
      parts: ["そう: そう", "して: する"],
    });
    // one word to both, made with a suffix: 甲子|園
    assert.deepStrictEqual(read("甲子園", "甲子園に行った。"), {
      matches: [undefined, undefined],
      parts: ["甲子: 甲子", "園: 園"],
    });
  });

  it("explains a part whose lemma the dictionary writes in kana", () => {
    const db = dictionary([
      ["教える", "VERB", ["教え"], ["to teach"]],
      ["ほしい", "ADJ", ["欲しい"], ["wanted"]],
      ["て", "PART", [], ["and (te form)"], "grammar"],
    ]);
    const { entries, segments } = lookupWord(
      db,
      languageOf("ja_en"),
      "欲しい",
      "教えて欲しい。",
      1,
    );
    const part = segments!.find((segment) => segment.text === "欲しい")!;
    assert.strictEqual(entries[part.entries![0]!]!.lemma, "ほしい");
  });

  it("finds a word's base form when the dictionary lacks the form, and the lemma before a redirect", () => {
    const db = dictionary([
      ["暗い", "ADJ", [], ["dark"]],
      ["常", "NOUN", [], ["eternal"]],
      ["所", "NOUN", [], ["place"]],
    ]);
    db.$client.run(
      "INSERT INTO forms (form, entry_id, source) VALUES ('とこ', 2, ?)",
      [FormSource.Redirect],
    );
    const language = languageOf("ja_en");
    assert.strictEqual(
      lookupWord(db, language, "暗く", "暗くなる前に行こう。", 1).entries[0]!
        .lemma,
      "暗い",
    );
    // とこ, casual ところ: UniDic's lemma 所, before 常, which is only redirected there
    assert.strictEqual(
      lookupWord(db, language, "とこ", "降りるとこ迎えに行く。", 1).entries[0]!
        .lemma,
      "所",
    );
  });

  it("reads a word with no entry by the analyzer when there is no context", () => {
    // お送りします, as a client that sends no sentence picks it: お + 送る
    const db = dictionary([
      ["送る", "VERB", ["送ります"], ["to send"]],
      ["御", "X", [], ["honorific prefix"]],
    ]);
    const language = languageOf("ja_en");
    const { entries, segments } = lookupWord(db, language, "お送り");
    assert.deepStrictEqual(
      entries.map((entry) => entry.lemma),
      ["送る", "御"],
    );
    // `match` names a part of the sentence, and none was sent
    assert.deepStrictEqual(
      entries.map((entry) => entry.match),
      [undefined, undefined],
    );
    assert.deepStrictEqual(
      segments?.map((segment) => segment.text),
      ["お", "送り"],
    );
    // A word with an entry of its own keeps it.
    assert.deepStrictEqual(
      lookupWord(db, language, "送る").entries.map((entry) => entry.lemma),
      ["送る"],
    );
  });

  it("ranks the stem's entries first when a prefix is written before it", () => {
    const db = dictionary([
      ["お", "X", [], ["The hiragana syllable お (o)."], "syllable"],
      ["御", "NOUN", [], ["equestrianism, horseriding"], "noun"],
      ["御", "X", [], ["used to respectfully refer to…"], "prefix"],
      ["送る", "VERB", ["送ります"], ["to send"], "verb"],
      ["送り", "NOUN", [], ["sending"], "noun"],
      ["名前", "NOUN", [], ["name"], "noun"],
      ["お名前", "NOUN", [], ["(polite) name"], "noun"],
      ["は", "PART"],
      ["何", "PRON"],
    ]);
    const language = languageOf("ja_en");
    const shown = (result: ReturnType<typeof lookupWord>) => ({
      entries: result.entries.map(
        (entry) => `${entry.lemma}: ${entry.senses[0]!.glosses[0]}`,
      ),
      segments: result.segments,
    });
    // The whole word, then the stem (the client opens on its segment), then
    // the prefix, by its entries as a prefix first. Segments stay as written.
    assert.deepStrictEqual(shown(lookupWord(db, language, "お送り")), {
      entries: [
        "送る: to send",
        "送り: sending",
        "御: used to respectfully refer to…",
        "御: equestrianism, horseriding",
        "お: The hiragana syllable お (o).",
      ],
      segments: [
        { text: "お", entries: [2, 3, 4] },
        { text: "送り", entries: [1] },
      ],
    });
    const named = shown(
      lookupWord(db, language, "名前", "お名前は何ですか。", 1),
    );
    assert.deepStrictEqual(named.entries.slice(0, 3), [
      "お名前: (polite) name",
      "名前: name",
      "御: used to respectfully refer to…",
    ]);
    assert.deepStrictEqual(
      named.segments?.map((s) => s.text),
      ["お", "名前"],
    );
    assert.deepStrictEqual(named.segments?.[1], { text: "名前", entries: [1] });
  });

  it("shows a word made with a suffix by its parts, not as the word before the suffix", () => {
    // Intl.Segmenter: 機械|屋; the analyzer: 機械 + the suffix 屋
    const db = dictionary([
      ["機械", "NOUN", [], ["machine"]],
      ["屋", "NOUN", [], ["shop; dealer"]],
    ]);
    const { entries, segments } = lookupWord(
      db,
      languageOf("ja_en"),
      "機械",
      "僕は機械屋です。",
      1,
    );
    assert.deepStrictEqual(
      entries.map((entry) => entry.lemma),
      ["機械", "屋"],
    );
    assert.deepStrictEqual(entries[0]!.match, ["機械屋"]);
    assert.deepStrictEqual(segments, [
      { text: "機械", entries: [0] },
      { text: "屋", entries: [1] },
    ]);
  });

  it("lets the plain lookup answer a piece over two words spelled like the first", () => {
    // the segmenter: ポロ|ポロポロ|って; the analyzer: ポロポロ|ポロっ|て.
    // The piece ポロポロ runs across both, and is spelled as the first.
    const db = dictionary([["ぽろぽろ", "ADV", ["ポロポロ"], ["crumbling"]]]);
    const { entries, segments } = lookupWord(
      db,
      languageOf("ja_en"),
      "ポロポロ",
      "そばからポロポロポロって入れちゃう。",
      1,
    );
    assert.deepStrictEqual(
      entries.map((entry) => entry.lemma),
      ["ぽろぽろ"],
    );
    assert.strictEqual(entries[0]!.match, undefined);
    assert.strictEqual(segments, undefined);
  });

  it("places the click by where the copy is, not by the server's segmenter", () => {
    // Chrome sends どうし and った; Bun's segmenter cuts どう|した|の and
    // ことに|な|っ|た, so neither is one of its words
    const db = dictionary([
      ["どうしたの", "X", [], ["what's the matter?"]],
      ["同士", "NOUN", ["どうし"], ["fellow"]],
      ["成る", "VERB", ["なる", "なっ"], ["to become"]],
    ]);
    const language = languageOf("ja_en");
    const first = (word: string, context: string) =>
      lookupWord(db, language, word, context, 1).entries[0];
    assert.strictEqual(first("どうし", "どうしたの")!.lemma, "どうしたの");
    assert.deepStrictEqual(first("った", "ことになった")!.match, ["なった"]);
  });

  it("puts a kana word's own reading first among its kanji lemma's entries", () => {
    // ところ is only redirected to 所, which Wiktionary lists as しょ first
    const db = dictionary([
      ["所", "X", [], ["place (suffix)"], "suffix", undefined, "しょ"],
      ["所", "NOUN", [], ["a place"], "noun", undefined, "ところ"],
    ]);
    db.$client.run(
      "INSERT INTO forms (form, entry_id, source) VALUES ('ところ', 1, 6), ('ところ', 2, 6)",
    );
    const { entries } = lookupWord(
      db,
      languageOf("ja_en"),
      "ところ",
      "そういうところが好き。",
      1,
    );
    assert.strictEqual(entries[0]!.pron?.reading, "ところ");
  });

  it("leaves out Wiktionary's pointer to a compound's literal meaning", () => {
    // the segments show 一 and 発 right after it
    const literal =
      "Used other than figuratively or idiomatically: see 一, 発.";
    const db = dictionary([
      ["一発", "NOUN", [], [literal, "doing something only once"]],
      ["一", "NUM", [], ["one"]],
      ["発", "NOUN", [], ["departure"]],
      [
        "誰が",
        "X",
        [],
        ["Used other than figuratively or idiomatically: see 誰, が."],
      ],
    ]);
    const senses = (word: string, context: string) =>
      lookupWord(db, languageOf("ja_en"), word, context, 1).entries.map(
        (entry) =>
          `${entry.lemma}: ${entry.senses.map((sense) => sense.glosses.join("; ")).join(" | ")}`,
      );
    assert.deepStrictEqual(
      senses("一", "一発で決めた。")[0],
      "一発: doing something only once",
    );
    // an entry with nothing else keeps it
    assert.deepStrictEqual(
      senses("誰が", "誰が来た？")[0],
      "誰が: Used other than figuratively or idiomatically: see 誰, が.",
    );
  });

  it("reads casual writing the analyzer reads letter by letter", () => {
    const db = dictionary([
      ["ちっと", "ADV", [], ["a bit"]],
      ["ずっと", "ADV", ["ずーっと"], ["all along"]],
      ["やばい", "ADJ", [], ["dangerous"]],
      ["たち", "X", [], ["plural"]],
      ["質", "NOUN", ["たち"], ["nature"]],
    ]);
    const first = (word: string, context: string) =>
      lookupWord(db, languageOf("ja_en"), word, context, 1).entries[0];
    // ～ stretches a sound: ち～っと is ちっと, ず～っと is ずーっと
    assert.deepStrictEqual(first("ち", "ち～っと待て。")!.match, ["ち～っと"]);
    assert.strictEqual(first("ち", "ち～っと待て。")!.lemma, "ちっと");
    assert.strictEqual(first("ず", "ず～っと見てた。")!.lemma, "ずっと");
    // half in katakana: ヤベえ is やべえ, the casual やばい
    assert.strictEqual(first("ヤベ", "ヤベえ…")!.lemma, "やばい");
    // a name the analyzer doesn't know stays a name before its suffix
    assert.strictEqual(first("たち", "（モリトたちの笑い声）")!.lemma, "たち");
  });

  it("reads a stretched word as its plainest base form with entries", () => {
    const db = dictionary([
      ["一寸", "NOUN", ["ちょっと"], ["one sun: a unit of length"]],
      ["ちっと", "ADV", [], ["a bit"]],
      ["待つ", "VERB", ["待っ"], ["to wait"]],
    ]);
    const entries = lookupWord(
      db,
      languageOf("ja_en"),
      "ち～っと",
      "ち～っと待ってくれ",
      1,
    ).entries;
    assert.strictEqual(entries[0]!.lemma, "ちっと");
  });

  it("takes a grammar line by its spelling only as the analyzer's part of speech", () => {
    const db = dictionary([
      ["ん", "AUX", ["ぬ"], ["not"], "grammar"],
      ["ねえ", "AUX", [], ["not (casual ない)"], "grammar"],
      ["んだ", "AUX", [], ["explains"], "grammar"],
      ["ね", "INTJ", ["ねえ"], ["right?"]],
      ["かまう", "VERB", ["かまわ"], ["to mind"]],
      ["行く", "VERB", [], ["to go"]],
    ]);
    const shown = (word: string, context: string) =>
      lookupWord(db, languageOf("ja_en"), word, context, 1).entries.map(
        (entry) => `${entry.lemma} ${entry.pos}`,
      );
    // the negative ん (an auxiliary) has the line
    assert.include(shown("ん", "かまわん。"), "ん AUX");
    // the ん of んだ (a particle) opens on んだ
    assert.strictEqual(shown("ん", "行くんだ。")[0], "んだ AUX");
    // ねえ the particle opens on the particle, the line last
    assert.deepStrictEqual(shown("ねえ", "そうねえ。")[0], "ね INTJ");
  });
});
