import { assert, beforeAll, describe, it } from "@effect/vitest";
import { loadAnalyzer } from "./analyzer/analyzer.ts";
import { lookupWord } from "../lookup.ts";
import { dictionary, languageOf } from "../testing/dictionary.ts";

const db = dictionary([
  ["가다", "VERB", [], ["go"]],
  ["벌다", "VERB", [], ["earn"]],
  ["좋다", "ADJ", [], ["good"]],
  ["수영", "NOUN", [], ["swimming"]],
  ["수영하다", "VERB", [], ["swim"]],
  ["하다", "VERB", [], ["do"]],
  ["거", "NOUN", [], ["thing"], "grammar"],
  ["화", "NOUN", [], ["anger"]],
  ["화가", "NOUN", [], ["painter"]],
  ["나다", "VERB", [], ["come out"]],
  ["화가 나다", "VERB", [], ["get angry"]],
  ["비", "NOUN", [], ["rain"]],
  ["따르다", "VERB", [], ["follow"]],
  ["아직", "ADV", [], ["still"]],
  ["아직도", "ADV", [], ["yet"]],
  ["-도", "PART", [], ["too"], "grammar"],
  ["봄", "NOUN", [], ["spring"]],
  ["보다", "VERB", ["봄"], ["see"]],
  ["-을", "PART", [], ["object"], "grammar"],
  ["-가", "PART", [], ["subject"], "grammar"],
  ["-ㄹ", "X", [], ["not done yet"], "grammar"],
  ["-었-", "X", [], ["past"], "grammar"],
  ["-으면", "X", [], ["if"], "grammar"],
  ["-어요", "X", [], ["polite"], "grammar"],
  ["-나요", "X", [], ["asks"], "grammar"],
  ["-는 거", "X", [], ["doing it"], "grammar"],
  ["-ㄹ 거예요", "X", [], ["will"], "grammar"],
  ["-을 거야", "X", [], ["will"], "grammar"],
  ["-지 않다", "X", [], ["not"], "grammar"],
  ["-으면 좋겠", "X", [], ["I hope"], "grammar"],
  ["-ㄹ 수 있다", "X", [], ["can"], "grammar"],
  ["-어 내다", "X", [], ["manage to"], "grammar"],
  ["-에 따라", "PART", [], ["according to"], "grammar"],
]);

/** The parts of the answer with their first meanings, after the entries of the whole; the one it opens on is in brackets. */
const shown = (word: string, context: string) => {
  const { entries, segments } = lookupWord(
    db,
    languageOf("ko_en"),
    word,
    context,
    1,
  );
  const gloss = (i: number) => entries[i]!.senses[0]!.glosses[0]!;
  const inParts = segments?.flatMap((segment) => segment.entries ?? []) ?? [];
  const opens = Math.min(...inParts);
  return {
    match: entries[0]?.match,
    whole: entries
      .map((_, i) => i)
      .filter((i) => !inParts.includes(i))
      .map(gloss),
    parts: segments?.map(({ text, entries: ids = [] }) =>
      ids.includes(opens)
        ? `[${text}: ${ids.map(gloss).join(", ")}]`
        : `${text}: ${ids.map(gloss).join(", ")}`,
    ),
  };
};

beforeAll(() => loadAnalyzer(languageOf("ko_en")), 60_000);

describe("Korean constructions cut into parts", () => {
  it("cuts all that is underlined, and opens on the clicked word", () => {
    const context = "내일 갈 거예요.";
    assert.deepStrictEqual(shown("갈", context), {
      match: ["갈 거예요"],
      whole: [],
      parts: ["[갈: go]", " 거예요: will"],
    });
    assert.deepStrictEqual(shown("거예요", context).parts, [
      "갈: go",
      "[ 거예요: will, thing]",
    ]);
  });

  it("finds a construction from the word that ends it, with its endings", () => {
    const parts = ["벌: earn", "었: past", "으면 좋겠: I hope", "어요: polite"];
    const context = "돈을 벌었으면 좋겠어요.";
    assert.deepStrictEqual(shown("벌었으면", context).parts, [
      `[${parts[0]}]`,
      ...parts.slice(1),
    ]);
    const { match, parts: last } = shown("좋겠어요", context);
    assert.deepStrictEqual(match, ["벌었으면 좋겠어요"]);
    assert.strictEqual(last?.[2], "[으면 좋겠: I hope, good]");
  });

  it("shows two constructions that follow each other", () => {
    for (const word of ["가지", "않을", "거야"]) {
      const { match, parts } = shown(word, "나는 가지 않을 거야.");
      assert.deepStrictEqual(match, ["가지 않을 거야"]);
      assert.deepStrictEqual(
        parts?.map((part) => part.replace(/[[\]]/gu, "").split(":")[0]),
        ["가", "지 않", "을 거야"],
      );
    }
  });

  it("puts a phrase of whole words above the parts", () => {
    assert.deepStrictEqual(shown("화가", "아직 화가 나나요?"), {
      match: ["화가 나나요"],
      // Not 화가 "painter": it is 화 and its particle here.
      whole: ["get angry"],
      parts: ["[화: anger]", "가: subject", " 나: come out", "나요: asks"],
    });
  });

  it("shows the past written into its last syllable, whichever word is clicked", () => {
    for (const word of ["해", "냈다"]) {
      const { parts } = shown(word, "다 해 냈다.");
      assert.match(parts?.[1] ?? "", /냈: manage to.*, past/u);
    }
  });

  it("keeps the particle a construction starts with in it", () => {
    assert.deepStrictEqual(shown("따라", "비에 따라 다르다.").parts, [
      "비: rain",
      "[에 따라: according to, follow]",
    ]);
  });
});

describe("Korean phrases around a click that is more than they hold", () => {
  it("keeps what the clicked word goes on with", () => {
    const { match, parts } = shown("거예요", "내일 가는 거예요.");
    assert.deepStrictEqual(match, ["가는 거예요"]);
    assert.strictEqual(
      parts?.map((part) => part.replace(/[[\]]|:.*/gu, "")).join(""),
      "가는 거예요",
    );
  });
});

describe("Korean words that are one piece", () => {
  it("does not cut the verb that makes a verb of a noun off it", () => {
    assert.deepStrictEqual(shown("수영할", "나는 수영할 수 있어.").parts, [
      "[수영할: swim, swimming]",
      " 수 있: can",
      "어: ",
    ]);
  });

  it("does not cut an adverb of its own", () => {
    assert.deepStrictEqual(shown("아직도", "아직도 비가 와."), {
      match: undefined,
      whole: ["yet"],
      parts: undefined,
    });
  });

  it("shows no verb that a noun is spelled as a form of", () => {
    assert.deepStrictEqual(shown("봄을", "봄을 기다려.").parts, [
      "[봄: spring]",
      "을: object",
    ]);
  });
});
