import { assert, describe, it } from "@effect/vitest";
import type { JmdictEntry, JmdictSense } from "./jmdict.ts";
import {
  applySenseDecisions,
  formatSenseFile,
  glossHash,
  makeSenseTally,
  parseSenseFile,
  type SenseRow,
} from "./jmdictSenses.ts";

const sense = (...glosses: Array<string>): JmdictSense => ({
  pos: ["v5r", "vi"],
  misc: [],
  field: [],
  dial: [],
  info: [],
  glosses,
  stagk: [],
  stagr: [],
});

// 上がる, shortened.
const agaru: JmdictEntry = {
  seq: "1352290",
  kanji: [{ text: "上がる", info: [] }],
  readings: [{ text: "あがる", noKanji: false, restr: [], info: [] }],
  senses: [
    sense("to rise", "to go up"),
    sense("to enter (a school)"),
    sense("to stop (of rain)"),
    sense("to win (in a card game)"),
    sense("to get nervous"),
    sense("adds the connotation of an action happening strongly"),
  ],
};

const row = (
  n: number,
  decision: SenseRow["do"],
  target = "",
  extra: Partial<SenseRow> = {},
): SenseRow => ({
  seq: agaru.seq,
  sense: n,
  word: "上がる",
  do: decision,
  target,
  first: false,
  hash: glossHash(agaru.senses[n - 1]!.glosses),
  by: "model",
  unsure: false,
  gloss: agaru.senses[n - 1]!.glosses.join("; "),
  why: "",
  ...extra,
});

const targets = {
  phrase: (text: string) => text === "雨が上がる",
  grammar: (word: string) => word === "あがる",
};

const apply = (rows: ReadonlyArray<SenseRow>, entry = agaru) => {
  const file = parseSenseFile(formatSenseFile(rows));
  const tally = makeSenseTally(file);
  const result = applySenseDecisions(
    entry,
    file.rows.get(entry.seq),
    targets,
    tally,
  );
  return { glosses: result.senses.map((s) => s.glosses[0]), tally };
};

describe("parseSenseFile", () => {
  it("reads what formatSenseFile writes", () => {
    const rows = [
      row(2, "fold", "1", { unsure: true, why: "a grade goes up" }),
      row(3, "phrase", "雨が上がる · 雨上がり", { by: "hand" }),
    ];
    const file = parseSenseFile(formatSenseFile(rows, ["a comment"]));
    assert.deepStrictEqual(file.malformed, []);
    assert.deepStrictEqual([...file.rows.get(agaru.seq)!.values()], rows);
  });

  it("counts lines that are no decision, and reads the rest", () => {
    const good = formatSenseFile([row(4, "drop")]).trimEnd();
    const file = parseSenseFile(
      [
        good,
        "1352290\t2\t上がる\tfold\tone\t\tabcdef12\tmodel", // fold without a number
        "1352290\t3\t上がる\tmerge\t\t\tabcdef12\tmodel", // no such decision
        "1352290\t5\t上がる\tkeep\t\t\tnohash\tmodel",
        "1352290\t6\t上がる\tgrammar\t\t\tabcdef12\tmodel", // no line named
      ].join("\n"),
    );
    assert.deepStrictEqual(file.malformed, [3, 4, 5, 6]);
    assert.deepStrictEqual([...file.rows.get(agaru.seq)!.keys()], [4]);
  });
});

describe("applySenseDecisions", () => {
  it("leaves out folded, dropped, phrase and grammar senses", () => {
    const { glosses, tally } = apply([
      row(1, "keep"),
      row(2, "fold", "1"),
      row(3, "phrase", "雨が上がる"),
      row(4, "drop"),
      row(5, "keep"),
      row(6, "grammar", "あがる"),
    ]);
    assert.deepStrictEqual(glosses, ["to rise", "to get nervous"]);
    assert.strictEqual(tally.removed, 4);
  });

  it("keeps a sense whose glosses changed since its decision", () => {
    const { glosses, tally } = apply([
      row(4, "drop", "", { hash: glossHash(["to win (at cards)"]) }),
    ]);
    assert.include(glosses, "to win (in a card game)");
    assert.strictEqual(tally.stale, 1);
  });

  it("keeps a sense whose phrase or grammar line the dictionary lacks", () => {
    const { glosses, tally } = apply([
      row(3, "phrase", "雨上がり"),
      row(6, "grammar", "上がる"),
    ]);
    assert.strictEqual(glosses.length, 6);
    assert.strictEqual(tally.missingTarget, 2);
  });

  it("keeps a sense folded into one that is not shown", () => {
    const { glosses, tally } = apply([
      row(1, "drop"),
      row(2, "fold", "1"),
      row(3, "fold", "3"), // not an earlier sense
    ]);
    assert.deepStrictEqual(glosses.slice(0, 2), [
      "to enter (a school)",
      "to stop (of rain)",
    ]);
    assert.strictEqual(tally.missingTarget, 2);
  });

  it("moves a sense marked first to the front", () => {
    const { glosses, tally } = apply([row(5, "keep", "", { first: true })]);
    assert.strictEqual(glosses[0], "to get nervous");
    assert.strictEqual(glosses.length, 6);
    assert.strictEqual(tally.moved, 1);
  });

  it("counts decisions for senses the entry does not have", () => {
    const { tally } = apply([row(1, "keep"), row(6, "drop")], {
      ...agaru,
      senses: agaru.senses.slice(0, 3),
    });
    assert.strictEqual(tally.noSense, 1);
  });

  it("returns an entry without decisions as it is", () => {
    const tally = makeSenseTally(undefined);
    assert.strictEqual(
      applySenseDecisions(agaru, undefined, targets, tally),
      agaru,
    );
  });
});
