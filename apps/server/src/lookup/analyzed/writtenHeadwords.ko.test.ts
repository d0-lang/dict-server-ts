import { assert, beforeAll, describe, it } from "@effect/vitest";
import { loadAnalyzer } from "./analyzer/analyzer.ts";
import { lookupWord } from "../lookup.ts";
import { dictionary, languageOf } from "../testing/dictionary.ts";

const db = dictionary([
  ["-을 수 있다", "X", ["-ㄹ 수 있다"], ["can"], "grammar"],
  ["-을 것이다", "X", ["-ㄹ 거예요"], ["will"], "grammar"],
  ["-ㄴ 것 같다", "X", ["-은 것 같다"], ["seems"], "grammar"],
  ["-어야 되다", "X", ["-아야 되다"], ["must"], "grammar"],
  ["-을까요", "X", ["-ㄹ까요", "-까요"], ["shall we"], "grammar"],
  ["-습니다", "X", ["-ㅂ니다"], ["polite"], "grammar"],
  ["-어요", "X", ["-아요", "-여요"], ["polite"], "grammar"],
  ["-어", "X", ["-아"], ["casual"], "grammar"],
  ["-었-", "X", ["-았-"], ["past"], "grammar"],
  ["-이다", "PART", ["이다"], ["is"], "grammar"],
  ["-에요", "X", ["-예요", "-이에요"], ["is, politely"], "grammar"],
  ["만나다", "VERB", [], ["meet"]],
  ["하다", "VERB", ["했다"], ["do"]],
  ["가다", "VERB", [], ["go"]],
  ["먹다", "VERB", [], ["eat"]],
  ["오다", "VERB", [], ["come"]],
  ["되다", "VERB", ["돼"], ["become"]],
  ["수", "NOUN", [], ["way"]],
  ["있다", "ADJ", [], ["exist"]],
  ["책", "NOUN", [], ["book"]],
]);

const lookup = (word: string, context: string) =>
  lookupWord(db, languageOf("ko_en"), word, context, 1);

const headwords = (word: string, context: string) =>
  lookup(word, context).entries.map((entry) => entry.lemma);

/** The parts as `text: headword, headword`. */
const parts = (word: string, context: string) => {
  const { entries, segments } = lookup(word, context);
  return segments?.map(
    (segment) =>
      `${segment.text}: ${(segment.entries ?? []).map((i) => entries[i]!.lemma).join(", ")}`,
  );
};

// Kiwi's WebAssembly and model load asynchronously, once.
beforeAll(() => loadAnalyzer(languageOf("ko_en")), 60_000);

describe("Korean endings headed as the sentence writes them", () => {
  it("heads a construction by the ending it starts at", () => {
    assert.include(headwords("할", "수영을 할 수 있어요."), "-ㄹ 수 있다");
    assert.include(headwords("먹을", "이제 먹을 수 있어요."), "-을 수 있다");
  });

  it("heads one by the whole of it when the entry lists that", () => {
    assert.include(headwords("갈", "내일 갈 거예요."), "-ㄹ 거예요");
  });

  it("keeps the short word speech writes in it", () => {
    assert.include(headwords("온", "비가 온 거 같아."), "-ㄴ 거 같다");
  });

  it("heads one whose vowel merged into the stem by what is left of it", () => {
    assert.include(headwords("해야", "숙제를 해야 돼."), "-야 되다");
  });

  it("cuts a longer ending off the stem it is fused onto", () => {
    assert.deepStrictEqual(parts("만날까요", "언제 만날까요?"), [
      "만날: 만나다",
      "까요: -ㄹ까요",
    ]);
    assert.deepStrictEqual(parts("갑니다", "학교에 갑니다."), [
      "갑: 가다",
      "니다: -ㅂ니다",
    ]);
    assert.deepStrictEqual(parts("해요", "숙제를 해요."), [
      "해: 하다",
      "요: -요",
    ]);
  });

  it("heads an ending inside a syllable by the letter it shows", () => {
    assert.deepStrictEqual(parts("했어요", "숙제를 했어요."), [
      "했: -ㅆ-",
      "어요: -어요",
    ]);
    assert.deepStrictEqual(parts("먹었어요", "밥을 먹었어요."), [
      "먹: 먹다",
      "었: -었-",
      "어요: -어요",
    ]);
  });

  it("leaves the copula whole, and an ending that nothing is left of", () => {
    assert.deepStrictEqual(parts("책이에요", "이건 책이에요."), [
      "책: 책",
      "이: -이다",
      "에요: -이에요",
    ]);
    assert.include(headwords("가", "빨리 가."), "-어");
  });
});
