import { assert, beforeAll, describe, it } from "@effect/vitest";
import { loadAnalyzer } from "./analyzer/analyzer.ts";
import { lookupWord } from "../lookup.ts";
import { dictionary, languageOf } from "../testing/dictionary.ts";

const db = dictionary([
  ["-어야 되다", "X", ["-아야 되다"], ["must"], "grammar"],
  ["-어 주다", "X", ["-아 주다"], ["do it for someone"], "grammar"],
  ["-지 않다", "X", [], ["not"], "grammar"],
  ["-을 것이다", "X", ["-을 거야", "-ㄹ 거야"], ["will"], "grammar"],
  ["-ㄴ 것 같다", "X", ["-은 것 같다"], ["seems"], "grammar"],
  ["-는", "PART", ["-은"], ["marks the topic"], "grammar"],
  ["-는", "X", [], ["links a verb to a noun"], "grammar"],
  ["-ㄴ", "X", [], ["links to a noun"], "grammar"],
  ["-ㄴ", "PART", [], ["written -는"], "grammar"],
  ["-들", "X", [], ["more than one"], "grammar"],
  ["-었-", "X", [], ["past"], "grammar"],
  ["-었-", "X", [], ["a general past tense marker"], "suffix"],
  ["-어", "X", [], ["casual ending"], "grammar"],
  ["-이다", "PART", ["이다"], ["is"], "grammar"],
  ["-는 한", "X", [], ["as long as"], "suffix"],
  ["한", "DET", [], ["one"]],
  ["하다", "VERB", ["한", "했다"], ["do"]],
  ["그", "PRON", [], ["he"]],
  ["떠나다", "VERB", [], ["leave"]],
  ["되다", "VERB", ["돼"], ["become"]],
  ["알리다", "VERB", [], ["inform"]],
  ["주다", "VERB", [], ["give"]],
  ["가다", "VERB", [], ["go"]],
  ["않다", "VERB", [], ["do not"]],
  ["거", "NOUN", [], ["thing"]],
  ["신경 쓰다", "VERB", [], ["care"]],
  ["신경", "NOUN", [], ["nerve"]],
  ["쓰다", "VERB", [], ["write"]],
  ["신용 카드", "NOUN", [], ["credit card"]],
  ["신용", "NOUN", [], ["trust"]],
  ["상대적", "NOUN", [], ["being relative"]],
  ["-으로", "PART", [], ["to, with"], "grammar"],
  ["-적으로", "X", [], ["-ly"], "grammar"],
  ["카드", "NOUN", [], ["card"]],
  ["사람", "NOUN", ["사람들"], ["person"]],
  ["두", "DET", [], ["two"]],
  ["두시", "NOUN", [], ["douchi"]],
  ["학생", "NOUN", [], ["student"]],
  ["같다", "ADJ", [], ["same"]],
]);

const lookup = (word: string, context: string) =>
  lookupWord(db, languageOf("ko_en"), word, context, 1);

const glosses = (word: string, context: string) =>
  lookup(word, context).entries.map((entry) => entry.senses[0]!.glosses[0]);

const partGlosses = (word: string, context: string) => {
  const { entries, segments } = lookup(word, context);
  return segments?.map(
    (segment) =>
      `${segment.text}: ${(segment.entries ?? []).map((i) => entries[i]!.senses[0]!.glosses[0]).join(", ")}`,
  );
};

beforeAll(() => loadAnalyzer(languageOf("ko_en")), 60_000);

describe("Korean words written without their space", () => {
  it("shows the construction two words make first in the second's part", () => {
    assert.strictEqual(
      partGlosses("떠나야돼", "지금 떠나야돼.")?.at(-1),
      "돼: must, become, casual ending",
    );
  });

  it("shows a construction with an auxiliary written onto the verb", () => {
    assert.strictEqual(
      partGlosses("알려줘", "나한테 알려줘.")
        ?.at(-1)
        ?.startsWith("줘: do it for"),
      true,
    );
  });

  it("finds a phrase or compound the dictionary writes with a space", () => {
    assert.strictEqual(glosses("신경쓰지", "신경쓰지 마.")[0], "care");
    assert.strictEqual(
      glosses("신용카드를", "신용카드를 받아.")[0],
      "credit card",
    );
  });

  it("shows a suffix and its particle by the line for the two", () => {
    assert.deepStrictEqual(
      glosses("상대적으로", "상대적으로 줄었다.").slice(0, 2),
      ["being relative", "-ly"],
    );
  });

  it("reads no noun spelled as a number and what it counts", () => {
    assert.notStrictEqual(glosses("두시", "오후 두시 반이야.")[0], "douchi");
  });
});

describe("Korean particles and endings spelled alike", () => {
  it("starts no construction of a verb's ending at a particle", () => {
    assert.strictEqual(glosses("한", "그는 한 사람이다.")[0], "one");
  });

  it("starts one at the copula fused with its ending", () => {
    assert.strictEqual(glosses("같아", "학생인 것 같아.")[0], "seems");
  });

  it("shows a particle without the ending spelled alike", () => {
    assert.strictEqual(
      partGlosses("학생은", "학생은 한 사람이다.")?.at(-1),
      "은: marks the topic",
    );
  });

  it("keeps the plural's ending as a part", () => {
    assert.strictEqual(
      partGlosses("사람들이", "사람들이 가.")?.some((part) =>
        part.startsWith("들: more than one"),
      ),
      true,
    );
  });

  it("shows the grammar line of a fused ending before the dictionary's", () => {
    assert.strictEqual(partGlosses("했다", "그는 했다.")?.[0], "했: past");
  });

  it("shows what a word's own construction means before the next", () => {
    assert.deepStrictEqual(glosses("않을", "가지 않을 거야.").slice(0, 2), [
      "not",
      "do not",
    ]);
  });
});
