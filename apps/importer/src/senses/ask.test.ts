import { assert, describe, it } from "@effect/vitest";
import type { JmdictEntry, JmdictSense } from "../source/jmdict.ts";
import { glossHash, type SenseRow } from "../source/jmdictSenses.ts";
import {
  askWord,
  readAnswer,
  standsIn,
  undecided,
  type AskItem,
} from "./ask.ts";

const sense = (
  glosses: Array<string>,
  extra: Partial<JmdictSense> = {},
): JmdictSense => ({
  pos: ["n"],
  misc: [],
  field: [],
  dial: [],
  info: [],
  glosses,
  stagk: [],
  stagr: [],
  ...extra,
});

const te: JmdictEntry = {
  seq: "1327190",
  kanji: [{ text: "手", info: [] }],
  readings: [{ text: "て", noKanji: false, restr: [], info: [] }],
  senses: [
    sense(["hand", "arm"]),
    sense(["handle"], { misc: ["obs"] }), // out of use: never asked
    sense(["trouble", "effort"]),
    sense(["hand (of cards)"], { field: ["cards"] }),
    sense(["handwriting"]),
    sense(["direction"]),
  ],
};
const word = askWord(te)!;
const item: AskItem = {
  word,
  open: word.senses.map((s) => s.n),
  phrases: [{ text: "手を焼く", gloss: "to have difficulty" }],
};
const answer = (...lines: Array<object>) =>
  readAnswer(
    lines.map((l) => JSON.stringify({ seq: "1327190", ...l })).join("\n"),
    [item],
  );

describe("askWord", () => {
  it("asks about the senses in use, numbered as JMdict numbers them", () => {
    assert.deepStrictEqual(
      word.senses.map((s) => s.n),
      [1, 3, 4, 5, 6],
    );
    assert.deepStrictEqual(word.senses[2]!.labels, ["cards"]);
  });
});

describe("readAnswer", () => {
  it("reads one decision per line", () => {
    const rows = answer(
      { sense: 1, do: "keep" },
      { sense: 3, do: "phrase", phrase: ["手を焼く"] },
      { sense: 6, do: "fold", into: 1, why: "a direction is at hand" },
    );
    assert.deepStrictEqual(
      rows.map((r) => [r.sense, r.do, r.target]),
      [
        [1, "keep", ""],
        [3, "phrase", "手を焼く"],
        [6, "fold", "1"],
      ],
    );
    assert.strictEqual(rows[0]!.hash, glossHash(["hand", "arm"]));
  });

  it("leaves out what breaks a rule, so the sense is asked again", () => {
    const rows = answer(
      { sense: 2, do: "keep" }, // out of use, not asked
      { sense: 3, do: "phrase", phrase: ["手が掛かる"] }, // not in the list
      { sense: 5, do: "fold", into: 6 }, // into a later sense
      { sense: 6, do: "merge" },
    );
    assert.deepStrictEqual(rows, []);
    assert.deepStrictEqual(readAnswer("not json\n{broken", [item]), []);
  });

  it("keeps a field's sense, and one dropped as rare, that the model dropped", () => {
    const rows = answer(
      { sense: 4, do: "drop", why: "card games only" },
      { sense: 5, do: "drop", why: "rare today" },
      { sense: 6, do: "drop", why: "only in compounds" },
    );
    assert.deepStrictEqual(
      rows.map((r) => r.do),
      ["keep", "keep", "drop"],
    );
    assert.match(rows[0]!.why, /^kept, model dropped it/);
  });
});

describe("undecided", () => {
  it("is every sense without a decision made on its glosses", () => {
    const row = (n: number, hash: string): SenseRow => ({
      seq: te.seq,
      sense: n,
      word: "手",
      do: "keep",
      target: "",
      first: false,
      hash,
      by: "model",
      unsure: false,
      gloss: "",
      why: "",
    });
    const rows = new Map([
      [1, row(1, glossHash(["hand", "arm"]))],
      [3, row(3, "00000000")], // glosses changed since
    ]);
    assert.deepStrictEqual(
      undecided(word, rows).map((s) => s.n),
      [3, 4, 5, 6],
    );
  });
});

describe("standsIn", () => {
  it("finds a kanji word not joined to other kanji", () => {
    assert.isTrue(standsIn("手を焼く", "手"));
    assert.isFalse(standsIn("手間を掛ける", "手"));
  });

  it("finds a kana word next to a particle", () => {
    assert.isTrue(standsIn("気がある", "ある"));
    assert.isFalse(standsIn("あるいは", "ある"));
  });
});
