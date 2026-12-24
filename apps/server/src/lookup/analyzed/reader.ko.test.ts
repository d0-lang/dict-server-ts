import { assert, beforeAll, describe, it } from "@effect/vitest";
import { loadAnalyzer } from "./analyzer/analyzer.ts";
import { lookupWord } from "../lookup.ts";
import { dictionary, languageOf } from "../testing/dictionary.ts";
import { korean } from "../testing/korean.ts";

const lookup = (word: string, context: string) =>
  lookupWord(korean, languageOf("ko_en"), word, context, 1);

const first = (word: string, context: string) =>
  lookup(word, context).entries[0]?.lemma;

/** The parts as `text: lemma, lemma`, for reading at a glance. */
const parts = (word: string, context: string) => {
  const { entries, segments } = lookup(word, context);
  return segments?.map(
    (segment) =>
      `${segment.text}: ${(segment.entries ?? []).map((i) => entries[i]!.lemma).join(", ")}`,
  );
};

// Kiwi's WebAssembly and model load asynchronously, once.
beforeAll(() => loadAnalyzer(languageOf("ko_en")), 60_000);

describe("Korean words, cut by Kiwi", () => {
  it("finds a verb by its stem with 다, and its endings with hyphens", () => {
    // Kiwi: 먹 + 었 + 습니다; Wiktionary: 먹다, -었-, -습니다.
    assert.strictEqual(first("먹었습니다", "많이 먹었습니다."), "먹다");
    assert.deepStrictEqual(parts("먹었습니다", "많이 먹었습니다."), [
      "먹: 먹다",
      "었: -었-",
      "습니다: -습니다",
    ]);
  });

  it("finds a particle by its hyphenated spelling, not a word spelled alike", () => {
    assert.deepStrictEqual(parts("학교에서", "학교에서 공부해요."), [
      "학교: 학교",
      "에서: -에서",
    ]);
  });

  it("reads a noun with 하다 as the verb (stemSuffixes)", () => {
    // Kiwi: 공부 + 했 (하 + 었) + 어요.
    assert.strictEqual(first("공부했어요", "어제 공부했어요."), "공부하다");
  });

  it("finds a verb whose stem changes", () => {
    // Kiwi reads 들 as 듣다's stem here; ko-dic read 들다.
    const lemmas = lookup("들었는데", "음악을 들었는데 좋았다.").entries.map(
      (entry) => entry.lemma,
    );
    assert.strictEqual(lemmas[0], "듣다");
  });

  it("reads 이 after a noun as a particle", () => {
    // Lindera's ko-dic, which lacks 이, read 생 + 각이.
    assert.deepStrictEqual(parts("생각이", "그런 생각이 들어요."), [
      "생각: 생각",
      "이: -이",
    ]);
    // A word that ends in 이 stays whole.
    assert.strictEqual(first("호랑이는", "호랑이는 크다."), "호랑이");
  });

  it("reads 이 at a word's start before a particle as the pronoun", () => {
    // ko-dic read 이를 as 이르다 + -ㄹ.
    const { entries } = lookup("이를", "이를 통해 알 수 있다.");
    assert.oneOf(entries[0]!.lemma, ["이"]);
    assert.notInclude(
      entries.map((entry) => entry.lemma),
      "이르다",
    );
  });

  it("takes no single verb for a phrase, with spaces (우리다 is no phrase)", () => {
    assert.strictEqual(first("우리는", "오늘날 우리는 어떤가요?"), "우리");
  });

  it("puts a headword spelled as written first, not a noun spelled alike", () => {
    // The analyzer: 하 + 지만, and 하 + 지.
    assert.strictEqual(first("하지만", "하지만 괜찮아요."), "하지만");
    assert.strictEqual(first("하지", "그 일을 하지 말라."), "하다");
    assert.strictEqual(first("다른", "다른 사람이 왔다."), "다른");
  });

  it("ranks entries by Kiwi's part of speech (ranksByPos)", () => {
    // 우리 the pronoun, before 우리 "cage".
    const { entries } = lookup("우리", "우리 집에 와요.");
    assert.strictEqual(entries[0]!.pos, "PRON");
  });

  it("reads the word after a number as a counter (numbers, counters)", () => {
    // The segmenter gives 번 alone in 3번.
    assert.strictEqual(lookup("번", "3번 갔다.").entries[0]!.pos, "X");
  });

  it("reads a particle after Latin letters as the particle", () => {
    // The segmenter gives 가 alone in TV가.
    assert.strictEqual(first("가", "그 TV가 사라졌다."), "-가");
  });

  it("reads an auxiliary verb with the verb before it (auxiliaries)", () => {
    assert.strictEqual(
      first("전해진다고", "시간을 넘어 전해진다고."),
      "전해지다",
    );
  });

  it("reads no word across a space (no multi-word dictionary)", () => {
    // Kiwi's multi-word dictionary has 백일의 낭군님, a drama's title.
    assert.strictEqual(
      first("백일의", "나 백일의 낭군님만 보거든 요즘에."),
      "백",
    );
  });

  it("lists an ending fused into the stem after the word, alone and in a sentence", () => {
    const db = dictionary([
      ["빠르다", "ADJ", ["빠른"], ["to be fast"]],
      ["일어나다", "VERB", ["일어날"], ["to happen"]],
      ["-ㄴ", "X", [], ["describes the noun after it"], "grammar"],
      ["-ㄹ", "X", [], ["describes it, as to come"], "grammar"],
    ]);
    const language = languageOf("ko_en");
    const lemmas = (word: string, context?: string) =>
      lookupWord(
        db,
        language,
        word,
        context,
        context === undefined ? undefined : 1,
      ).entries.map((entry) => entry.lemma);
    // Kiwi: 빠른 is one morpheme, 빠르다 + -ㄴ.
    assert.deepStrictEqual(lemmas("빠른"), ["빠르다", "-ㄴ"]);
    assert.deepStrictEqual(lemmas("빠른", "빠른 차를 샀다."), [
      "빠르다",
      "-ㄴ",
    ]);
    assert.deepStrictEqual(lemmas("일어날", "무슨 일이 일어날 거야."), [
      "일어나다",
      "-ㄹ",
    ]);
  });

  it("shows a word's endings when the dictionary lacks its stem", () => {
    const db = dictionary([["-으며", "X", ["-며"], ["while"], "grammar"]]);
    const { entries, segments } = lookupWord(
      db,
      languageOf("ko_en"),
      "허우적거리며",
      "물속에서 허우적거리며 소리쳤다.",
      1,
    );
    assert.deepStrictEqual(
      segments?.map(
        (segment) =>
          `${segment.text}: ${(segment.entries ?? []).map((i) => entries[i]!.lemma).join(", ")}`,
      ),
      ["허우적거리: ", "며: -으며"],
    );
  });
});

describe("Korean words spelled like something else", () => {
  const top = (word: string, context: string) => {
    const entry = lookup(word, context).entries[0]!;
    return `${entry.lemma} ${entry.pos}`;
  };

  it("reads a verb that closes the sentence as the verb", () => {
    assert.strictEqual(top("좋아", "날씨가 좋아."), "좋다 ADJ");
    assert.strictEqual(top("와", "집에 와."), "오다 VERB");
  });

  it("reads an interjection where the word is a clause of its own", () => {
    assert.strictEqual(top("좋아", "좋아, 가자."), "좋아 INTJ");
  });

  it("counts after a number, a word or digits, and nowhere else", () => {
    assert.strictEqual(top("개", "가방 두 개 주세요."), "개 X");
    assert.strictEqual(top("개", "개 있어요."), "개 NOUN");
  });

  it("reads 네 before a noun as your, elsewhere as yes", () => {
    assert.strictEqual(top("네", "네 책은 어디 있어?"), "네 PRON");
    assert.strictEqual(top("네", "네, 알겠어요."), "네 INTJ");
    assert.strictEqual(top("네", "네 감사합니다."), "네 INTJ");
  });

  it("shows an ending's line for an ending, a particle's for a particle", () => {
    const lines = (word: string, context: string) =>
      lookup(word, context)
        .entries.filter((e) => e.lemma === "-은")
        .map((e) => e.pos);
    assert.deepStrictEqual(lines("좋은", "좋은 생각이에요."), ["X"]);
    assert.strictEqual(lines("사람은", "사람은 많다.")[0], "PART");
  });

  it("shows our line of a construction before the dictionary's", () => {
    const entry = lookup("돼", "이제 가야 돼.").entries[0]!;
    assert.deepStrictEqual(entry.senses[0]!.glosses, ["must"]);
  });

  it("finds a 하다 verb clicked in its dictionary form", () => {
    assert.strictEqual(top("필요하다", "물이 필요하다."), "필요하다 ADJ");
  });

  it("reads a verb's form as the verb, not as a determiner", () => {
    assert.strictEqual(top("온", "집에 온 사람."), "오다 VERB");
    // Unless the grammar file lists it.
    assert.strictEqual(top("지난", "지난 수업."), "지난 DET");
  });

  it("takes no noun with its particle for a set phrase", () => {
    assert.strictEqual(top("아이가", "아이가 듣고 있어요."), "아이 NOUN");
  });

  it("keeps the space inside a phrase (이 다 is not 이다)", () => {
    assert.strictEqual(top("다", "사람이 다 왔다."), "다 ADV");
  });
});
