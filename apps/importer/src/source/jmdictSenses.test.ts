import { assert, describe, it } from "@effect/vitest";
import { senseShown, type JmdictEntry, type JmdictSense } from "./jmdict.ts";
import {
  applySenseDecisions,
  entryHash,
  formatSenseFile,
  makeSenseTally,
  parseSenseFile,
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
  kanji: [{ text: "上がる", info: [], pri: [] }],
  readings: [{ text: "あがる", noKanji: false, restr: [], info: [], pri: [] }],
  senses: [
    sense("to rise", "to go up"),
    sense("to enter (a school)"),
    sense("to stop (of rain)"),
    sense("to win (in a card game)"),
    sense("to get nervous"),
    sense("adds the connotation of an action happening strongly"),
  ],
};
const HASH = entryHash(agaru);

const targets = {
  phrase: (text: string) => text === "雨が上がる",
  grammar: (word: string) => word === "あがる",
};

/** The entry's glosses after the decisions on one line of the file. */
const apply = (decisions: string, entry = agaru, hash = HASH) => {
  const file = parseSenseFile(`${entry.seq}\t上がる\t${hash}\t${decisions}\n`);
  assert.deepStrictEqual(file.malformed, []);
  const tally = makeSenseTally(file);
  const result = applySenseDecisions(
    entry,
    file.words.get(entry.seq),
    targets,
    tally,
  );
  return { glosses: result.senses.map((s) => s.glosses[0]), tally };
};

describe("parseSenseFile", () => {
  it("reads what formatSenseFile writes", () => {
    const text = `# a comment\n1000090\t○\t00b7b811\t\n${agaru.seq}\t上がる\t${HASH}\t2>1 3=雨が上がる,雨上がり 4- 5^ 6@あがる!\n`;
    const file = parseSenseFile(text);
    assert.deepStrictEqual(file.malformed, []);
    assert.deepStrictEqual(file.words.get(agaru.seq)!.senses.get(3), {
      do: "phrase",
      phrases: ["雨が上がる", "雨上がり"],
    });
    assert.deepStrictEqual(file.words.get(agaru.seq)!.senses.get(6), {
      do: "grammar",
      line: "あがる",
      hand: true,
    });
    assert.strictEqual(
      formatSenseFile(file.words.values(), ["a comment"]),
      text,
    );
  });

  it("writes a keep only when it says more than keep", () => {
    assert.strictEqual(
      formatSenseFile([
        {
          seq: "1",
          word: "x",
          hash: HASH,
          senses: new Map([
            [1, { do: "keep" }],
            [2, { do: "keep", hand: true }],
          ]),
        },
      ]),
      `1\tx\t${HASH}\t2!\n`,
    );
  });

  it("counts lines that are no decisions, and reads the rest", () => {
    const file = parseSenseFile(
      [
        `${agaru.seq}\t上がる\t${HASH}\t4-`,
        `2\tx\t${HASH}\t2>one`,
        `3\tx\tnohash\t`,
        `4\tx\t${HASH}\t2~`,
        `5\tx\t${HASH}\t\textra`,
      ].join("\n"),
    );
    assert.deepStrictEqual(file.malformed, [2, 3, 4, 5]);
    assert.deepStrictEqual([...file.words.keys()], [agaru.seq]);
  });
});

describe("applySenseDecisions", () => {
  it("leaves out folded, dropped, phrase and grammar senses", () => {
    const { glosses, tally } = apply("2>1 3=雨が上がる 4- 6@あがる");
    assert.deepStrictEqual(glosses, ["to rise", "to get nervous"]);
    assert.strictEqual(tally.removed, 4);
  });

  it("keeps every sense of a word whose senses changed since", () => {
    const { glosses, tally } = apply("4-", agaru, "00000000");
    assert.strictEqual(glosses.length, 6);
    assert.strictEqual(tally.stale, 1);
  });

  it("keeps a sense whose phrase or grammar line the dictionary lacks", () => {
    const { glosses, tally } = apply("3=雨上がり 6@上がる");
    assert.strictEqual(glosses.length, 6);
    assert.strictEqual(tally.missingTarget, 2);
  });

  it("keeps a sense folded into one that is not shown", () => {
    const { glosses, tally } = apply("1- 2>1 3>3");
    assert.deepStrictEqual(glosses.slice(0, 2), [
      "to enter (a school)",
      "to stop (of rain)",
    ]);
    assert.strictEqual(tally.missingTarget, 2);
  });

  it("keeps a sense when any of its phrases is missing", () => {
    const { glosses, tally } = apply("3=雨が上がる,雨上がり");
    assert.strictEqual(glosses.length, 6);
    assert.strictEqual(tally.missingTarget, 1);
  });

  it("keeps a sense folded into one the import leaves out", () => {
    // Sense 1 went out of use: folding 2 into it would lose both.
    const old = {
      ...agaru,
      senses: [
        { ...sense("to rise"), misc: ["arch"] },
        ...agaru.senses.slice(1),
      ],
    };
    const { glosses, tally } = apply("2>1", old, entryHash(old));
    assert.strictEqual(glosses.length, 6);
    assert.strictEqual(tally.missingTarget, 1);
  });

  it("keeps a sense folded into one limited to fewer spellings", () => {
    // Sense 1 holds for 上がる only; sense 2 for 揚がる too.
    const two = {
      ...agaru,
      kanji: [...agaru.kanji, { text: "揚がる", info: [], pri: [] }],
      senses: [
        { ...sense("to rise"), stagk: ["上がる"] },
        ...agaru.senses.slice(1),
      ],
    };
    const { glosses, tally } = apply("2>1", two, entryHash(two));
    assert.strictEqual(glosses.length, 6);
    assert.strictEqual(tally.missingTarget, 1);
  });

  it("folds a sense the import leaves out anyway", () => {
    const old = {
      ...agaru,
      senses: agaru.senses.map((s, i) =>
        i < 2 ? { ...s, misc: ["arch"] } : s,
      ),
    };
    const { glosses, tally } = apply("2>1", old, entryHash(old));
    assert.strictEqual(glosses.length, 5);
    assert.strictEqual(tally.missingTarget, 0);
  });

  it("keeps a word what it is when its one sense not in kana goes", () => {
    // 乍ら: a noun sense, then particles written in kana. Dropping the noun
    // leaves only uk senses; they stay a kanji word's, and shown.
    const nagara: JmdictEntry = {
      ...agaru,
      senses: [
        sense("a noun"),
        ...[1, 2, 3, 4].map((i) => ({
          ...sense(`particle ${i}`),
          pos: ["prt"],
          misc: ["uk"],
        })),
      ],
    };
    const file = parseSenseFile(
      `${nagara.seq}\t乍ら\t${entryHash(nagara)}\t1-\n`,
    );
    const result = applySenseDecisions(
      nagara,
      file.words.get(nagara.seq),
      targets,
      makeSenseTally(file),
    );
    assert.strictEqual(result.kana, false);
    assert.isTrue(result.senses.every(senseShown(result)));
  });

  it("makes decisions stale when a sense's tags change, not only its glosses", () => {
    const old = {
      ...agaru,
      senses: [
        { ...sense("to rise", "to go up"), misc: ["arch"] },
        ...agaru.senses.slice(1),
      ],
    };
    assert.notStrictEqual(entryHash(old), HASH);
  });

  it("moves a sense marked first to the front", () => {
    const { glosses, tally } = apply("5^");
    assert.strictEqual(glosses[0], "to get nervous");
    assert.strictEqual(glosses.length, 6);
    assert.strictEqual(tally.moved, 1);
  });

  it("counts decisions for senses the entry does not have", () => {
    const short = { ...agaru, senses: agaru.senses.slice(0, 3) };
    const { tally } = apply("6-", short, entryHash(short));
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
