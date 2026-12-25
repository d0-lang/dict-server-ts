import { assert, beforeAll, describe, it } from "@effect/vitest";
import { loadAnalyzer } from "./analyzer/analyzer.ts";
import { lookupWord } from "../lookup.ts";
import { languageOf } from "../testing/dictionary.ts";
import { korean } from "../testing/korean.ts";

const lookup = (word: string, context: string) =>
  lookupWord(korean, languageOf("ko_en"), word, context, 1);

/** The parts, the one the popover opens on starred when it is not the first. */
const parts = (word: string, context: string) => {
  const { entries, segments } = lookup(word, context);
  return segments?.map(
    ({ text, entries: ids = [] }) =>
      `${text}: ${ids.map((i) => entries[i]!.lemma).join(", ")}`,
  );
};

const first = (word: string, context: string) =>
  lookup(word, context).entries[0]?.lemma;

// Kiwi's WebAssembly and model load asynchronously, once.
beforeAll(() => loadAnalyzer(languageOf("ko_en")), 60_000);

describe("Korean constructions over words a space apart", () => {
  it("starts no construction at the ending of an adverb", () => {
    // 어떻게 "how" is a word of its own: 어떻게 한 is no -게 하다.
    assert.notStrictEqual(first("한", "아빠 어떻게 한 거야?"), "-게 하다");
    assert.strictEqual(first("하고", "환경을 좋게 하고 있다."), "-게 하다");
  });

  it("finds a construction over words a space apart, from an ending", () => {
    // 갈 is 가 + ㄹ: the construction is -ㄹ 수 있다.
    assert.strictEqual(first("수", "내일 갈 수 있다."), "-ㄹ 수 있다");
    assert.strictEqual(first("있다", "내일 갈 수 있다."), "-ㄹ 수 있다");
    // From a particle, a word of its own.
    assert.strictEqual(first("따라", "급수에 따라 다르다."), "-에 따라");
    // From a word's start.
    assert.strictEqual(first("들어", "예를 들어 사과."), "예를 들어");
  });
});

describe("Korean constructions the dictionaries write from an ending", () => {
  it("finds one that is no grammar-file line", () => {
    assert.strictEqual(
      first("것", "답변이 부적절한 것 같아요."),
      "-ㄴ 것 같다",
    );
  });

  it("finds one written with the ending's other spelling", () => {
    // 될 is 되 + ㄹ; the dictionary writes -을 것이다 only.
    assert.strictEqual(first("것이다", "기둥이 될 것이다."), "-ㄹ 것이다");
  });

  it("finds one written with 것 where speech has 거", () => {
    assert.strictEqual(first("거", "펀딩에서 온 거 같죠?"), "-ㄴ 거 같다");
  });

  it("keeps the clicked word's endings after one in its base form", () => {
    const lemmas = lookup("있으면", "가방에 들어 있으면 좋다.").entries.map(
      (e) => e.lemma,
    );
    assert.strictEqual(lemmas[0], "-어 있다");
    assert.include(lemmas, "-으면");
  });

  it("finds one from the clicked word's own ending", () => {
    // The click is all of 하면; the construction starts at its -면.
    const lemmas = lookup("하면", "숙제를 하면 돼요.").entries.map(
      (e) => e.lemma,
    );
    // The word first, then what its ending builds.
    assert.deepStrictEqual(lemmas.slice(0, 2), ["하다", "-면 되다"]);
    // 하면 is 하 + -면 here, not 하면 "bottom surface".
    assert.notInclude(lemmas, "하면");
  });

  it("keeps what comes between the stem and that ending", () => {
    // 해주고 is 하 + -어 + 주 + -고: 주다 is no part of -고 있다.
    assert.deepStrictEqual(parts("해주고", "숙제를 해주고 있어요."), [
      "해: 하다",
      "주: 주다",
      "고 있: -고 있다",
      "어요: -어요",
    ]);
  });

  it("starts none where nothing follows the noun", () => {
    assert.notStrictEqual(first("것", "부적절한 것을 버렸다."), "-ㄴ 것 같다");
  });
});

describe("Korean set phrases written as one word", () => {
  it("shows the phrase first for the word as written", () => {
    assert.strictEqual(first("안녕하세요", "안녕하세요."), "안녕하세요");
  });

  it("is not another form of its verb", () => {
    assert.notStrictEqual(first("안녕하셨어요", "안녕하셨어요?"), "안녕하세요");
  });
});
