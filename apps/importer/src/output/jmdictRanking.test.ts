import { assert, describe, it } from "@effect/vitest";
import { createDictionaryFile } from "@dict/core/DictionaryDb";
import { FormSource } from "@dict/core/schema";
import type { Priority } from "../source/jmdictPriority.ts";
import { addPriorityFrequencies, rankKanaSpellings } from "./jmdictRanking.ts";

/** [lemma, pos, reading, the reading's form source]. */
type Word = readonly [string, string, string, number];

const file = (words: ReadonlyArray<Word>) => {
  const db = createDictionaryFile(":memory:");
  words.forEach(([lemma, pos, reading, source], i) => {
    db.$client.run(
      "INSERT INTO entries VALUES (?, ?, ?, ?, 0, 0, NULL, NULL, NULL, NULL, NULL)",
      [i + 1, lemma, pos, pos.toLowerCase()],
    );
    db.$client.run("INSERT INTO pronunciations VALUES (?, 0, 'reading', ?)", [
      i + 1,
      reading,
    ]);
    db.$client.run(
      "INSERT INTO forms (form, entry_id, source) VALUES (?, ?, ?)",
      [lemma, i + 1, FormSource.Lemma],
    );
    // A word in kana is its own reading.
    if (reading === lemma) return;
    db.$client.run(
      "INSERT INTO forms (form, entry_id, source) VALUES (?, ?, ?)",
      [reading, i + 1, source],
    );
  });
  return db.$client;
};

const priorities = new Map<string, Array<Priority>>([
  ["掛かる", [{ readings: ["かかる"], count: 2 }]],
  ["捲る", [{ readings: ["まくる"], count: 2 }]],
  ["刳る", []],
  ["辞意", [{ readings: ["じい"], count: 2 }]],
]);

describe("addPriorityFrequencies", () => {
  it("gives a listed word its count, over one form", () => {
    const sqlite = file([
      ["掛かる", "VERB", "かかる", FormSource.Inflection],
      ["斯かる", "X", "かかる", FormSource.Redirect],
    ]);
    assert.strictEqual(addPriorityFrequencies(sqlite, priorities), 1);
    assert.deepStrictEqual(
      sqlite
        .query(
          "SELECT frequency, form_count AS formCount FROM entries ORDER BY id",
        )
        .all(),
      [
        { frequency: 2, formCount: 1 },
        { frequency: null, formCount: null },
      ],
    );
  });
});

describe("addPriorityFrequencies of a word in kana", () => {
  /** The count `とる` gets with these senses. */
  const counted = (...glosses: ReadonlyArray<string>) => {
    const sqlite = file([["とる", "VERB", "とる", FormSource.Lemma]]);
    glosses.forEach((gloss, i) =>
      sqlite.run(
        "INSERT INTO senses (entry_id, idx, glosses) VALUES (1, ?, ?)",
        [i, JSON.stringify([gloss])],
      ),
    );
    addPriorityFrequencies(
      sqlite,
      new Map([
        ["取る", [{ readings: ["とる"], count: 5 }]],
        ["採る", [{ readings: ["とる"], count: 2 }]],
      ]),
    );
    return sqlite
      .query<{ frequency: number | null }, []>("SELECT frequency FROM entries")
      .get()!.frequency;
  };

  it("takes the commonest of the kanji spellings its senses name", () => {
    assert.strictEqual(counted("採る: to adopt", "取る, 採る: to take"), 5);
  });

  it("is not counted by its spellings when a sense names none", () => {
    assert.strictEqual(counted("取る: to take", "to be brief"), null);
  });
});

describe("rankKanaSpellings", () => {
  const source = (sqlite: ReturnType<typeof file>, id: number) =>
    sqlite
      .query<{ source: number }, [number]>(
        "SELECT source FROM forms WHERE entry_id = ? AND form <> (SELECT lemma FROM entries WHERE id = ?1)",
      )
      .get(id)!.source;

  it("makes a common word written in kana its kana spelling's word", () => {
    const sqlite = file([
      ["掛かる", "VERB", "かかる", FormSource.Inflection],
      ["刳る", "VERB", "くる", FormSource.Inflection],
      ["辞意", "NOUN", "じい", FormSource.Inflection],
    ]);
    const kanaUsual = new Map([
      ["掛かる\tかかる", true],
      ["刳る\tくる", true], // written in kana, but no list has it
      ["辞意\tじい", false], // written in kanji: left as it was
    ]);
    assert.strictEqual(rankKanaSpellings(sqlite, kanaUsual, priorities), 1);
    assert.strictEqual(source(sqlite, 1), FormSource.Redirect);
    assert.strictEqual(source(sqlite, 2), FormSource.Inflection);
    assert.strictEqual(source(sqlite, 3), FormSource.Inflection);
  });

  it("keeps the order of a word's own entries", () => {
    // The suffix 捲る (〜まくる) before the verb: neither moves.
    const sqlite = file([
      ["捲る", "X", "まくる", FormSource.Inflection],
      ["捲る", "VERB", "まくる", FormSource.Inflection],
    ]);
    assert.strictEqual(
      rankKanaSpellings(sqlite, new Map([["捲る\tまくる", true]]), priorities),
      0,
    );
  });
});
