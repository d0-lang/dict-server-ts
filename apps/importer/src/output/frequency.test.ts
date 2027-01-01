import { assert, describe, it } from "@effect/vitest";
import { createDictionaryFile } from "@dict/core/DictionaryDb";
import { caseClass, lookupKey } from "@dict/core/lookupKey";
import { FormSource } from "@dict/core/schema";
import { parseCountLine } from "../source/frequencyWords.ts";
import { addFrequencies } from "./frequency.ts";

describe("parseCountLine", () => {
  it("reads a word and its count", () => {
    assert.deepStrictEqual(parseCountLine("как 1174339"), ["как", 1174339]);
    assert.deepStrictEqual(parseCountLine("c'est 42"), ["c'est", 42]);
  });

  it("skips a line that isn't one", () => {
    for (const line of ["", "как", " 12", "как x", "как 0", "как -3"]) {
      assert.strictEqual(parseCountLine(line), undefined, line);
    }
  });
});

/** [lemma, pos, forms (the lemma first), senses' `see`, forms of other entries that name it]. */
type Word = readonly [
  string,
  string,
  ReadonlyArray<string>,
  string?,
  ReadonlyArray<string>?,
];

/** Each entry's [frequency, form_count], and the file's form counts. */
const estimate = (
  words: ReadonlyArray<Word>,
  counts: Readonly<Record<string, number>>,
  reflexiveVerbs: ReadonlyMap<number, string> = new Map(),
) => {
  const db = createDictionaryFile(":memory:");
  words.forEach(([lemma, pos, forms, see, formOf = []], i) => {
    db.$client.run(
      "INSERT INTO entries VALUES (?, ?, ?, ?, 0, ?, NULL, NULL, NULL, NULL, NULL)",
      [i + 1, lemma, pos, pos.toLowerCase(), caseClass(lemma)],
    );
    db.$client.run(
      "INSERT INTO senses VALUES (?, 0, '[\"x\"]', ?, NULL, NULL, NULL, NULL)",
      [i + 1, see === undefined ? null : JSON.stringify([see])],
    );
    forms.forEach((form, j) =>
      db.$client.run(
        "INSERT INTO forms (form, entry_id, source) VALUES (?, ?, ?)",
        [
          lookupKey(form),
          i + 1,
          j === 0 ? FormSource.Lemma : FormSource.Inflection,
        ],
      ),
    );
    for (const form of formOf) {
      db.$client.run(
        "INSERT INTO forms (form, entry_id, source) VALUES (?, ?, ?)",
        [lookupKey(form), i + 1, FormSource.FormOf],
      );
    }
  });
  addFrequencies(db.$client, new Map(Object.entries(counts)), reflexiveVerbs);
  return {
    entries: db.$client
      .query<{ frequency: number | null; formCount: number | null }, []>(
        "SELECT frequency, form_count AS formCount FROM entries ORDER BY id",
      )
      .all()
      .map((row) => [row.frequency, row.formCount]),
  };
};

describe("addFrequencies", () => {
  it("gives a verb the forms its reflexive shares", () => {
    // `creerse` (id 2) has all of `creer`'s forms; `cree` is also `crear`'s.
    const words: ReadonlyArray<Word> = [
      ["creer", "VERB", ["creer", "creo", "cree"]],
      ["creerse", "VERB", ["creerse", "creer", "creo", "cree"]],
      ["crear", "VERB", ["crear", "creo", "cree", "creamos"]],
    ];
    const counts = {
      creer: 100,
      creo: 600,
      cree: 300,
      creerse: 5,
      crear: 50,
      creamos: 20,
    };
    const { entries } = estimate(words, counts, new Map([[2, "creer"]]));
    // `creer` keeps `creer` to itself, and its share of `creo` and `cree`
    // goes by that evidence, not by a guess; `creerse` has only `creerse`.
    assert.deepStrictEqual(entries[0]![1], 3);
    assert.isAbove(entries[0]![0]!, entries[2]![0]!);
    const { entries: unlinked } = estimate(words, counts);
    assert.deepStrictEqual(unlinked[0]![1], null);
  });

  it("counts a word's own forms whole and gives a rare word little of a shared one", () => {
    const { entries } = estimate(
      [
        ["как", "ADV", ["как"]],
        ["ка́ка", "NOUN", ["ка́ка", "ка́ки", "ка́ку", "как"]],
      ],
      { как: 1000, кака: 3, каки: 5, каку: 2 },
    );
    // как has no form of its own: its share of `как` is a guess.
    assert.deepStrictEqual(entries, [
      [989, null],
      [21, 4],
    ]);
  });

  it("doesn't take a word's own forms as evidence when they are few of its forms", () => {
    // The adverb has only the rare superlative to itself, so `bien` is split
    // evenly between the two, and `mejor` by `bien` against `bueno`'s own forms.
    const { entries } = estimate(
      [
        ["bien", "ADV", ["bien", "biensísimo", "mejor"]],
        ["bien", "CCONJ", ["bien"]],
        ["bueno", "ADJ", ["bueno", "buena", "buenos", "mejor"]],
      ],
      { bien: 2000, biensísimo: 2, mejor: 500, bueno: 900, buena: 600 },
    );
    assert.deepStrictEqual(entries, [
      [1288, 3],
      [1000, null],
      [1714, 4],
    ]);
  });

  it("doesn't take old spellings as evidence against another word", () => {
    // `thing` is a spelling of `ting` too, and shares `things` with the entry
    // for one's belongings.
    const { entries } = estimate(
      [
        [
          "thing",
          "NOUN",
          ["thing", "things"],
          undefined,
          ["thynge", "thinge", "thin'"],
        ],
        ["ting", "NOUN", ["ting", "tings"], undefined, ["thing"]],
        ["things", "NOUN", ["things"]],
      ],
      { thing: 700, things: 500, thynge: 1, ting: 40, tings: 2 },
    );
    assert.isAbove(entries[0]![0]!, 600);
    assert.isBelow(entries[1]![0]!, 100);
  });

  it("counts forms shared with the same word, or with a line pointing at it, whole", () => {
    const { entries } = estimate(
      [
        ["мочь", "VERB", ["мочь", "мог", "могу"]],
        ["мог", "VERB", ["мог"], "мочь"],
        ["главный", "ADJ", ["главный", "главного"]],
        ["главный", "NOUN", ["главный", "главного"]],
      ],
      { мочь: 10, мог: 100, могу: 50, главный: 40, главного: 20 },
    );
    assert.deepStrictEqual(entries, [
      [160, 3],
      [39, null],
      // The headword's own spelling is shared by the two parts of speech.
      [40, 2],
      [40, 2],
    ]);
  });

  it("gives entries of several words none", () => {
    const { entries } = estimate([["в общем", "ADV", ["в общем"]]], {
      в: 10,
    });
    assert.deepStrictEqual(entries, [[null, null]]);
  });
});
