import { assert, describe, it } from "@effect/vitest";
import { createDictionaryFile } from "@dict/core/DictionaryDb";
import type { UdPos } from "@dict/core/schema";
import type { SupplementEntry } from "../../source/supplement.ts";
import type { ImportEntry } from "../../transform/types.ts";
import { makeEntryStore } from "../store.ts";
import { supplementSenses } from "./supplementSenses.ts";

const entry = (
  lemma: string,
  pos: UdPos,
  glosses: ReadonlyArray<string>,
  page = lemma,
): ImportEntry => ({
  lemma,
  page,
  pos,
  sourcePos: pos.toLowerCase(),
  etymology: 0,
  senses: glosses.map((gloss) => ({ glosses: [gloss], see: [] })),
  pronunciations: [],
  forms: [],
  derived: [],
  verbalNouns: [],
});

const item = (e: ImportEntry): SupplementEntry => ({
  spellings: [],
  stems: [],
  entries: [e],
  apart: true,
  pos: e.pos,
});

const storeOf = (entries: ReadonlyArray<ImportEntry>) => {
  const store = makeEntryStore(createDictionaryFile(":memory:").$client, false);
  entries.forEach(store.writeEntry);
  return store;
};

const shown = (store: ReturnType<typeof storeOf>) =>
  store.sqlite
    .query<{ id: number; lemma: string; pos: string; pages: string }, []>(
      "SELECT id, lemma, pos, pages FROM entries ORDER BY id",
    )
    .all()
    .map(({ id, lemma, pos, pages }) => ({
      lemma,
      pos,
      pages: JSON.parse(pages) as Array<string>,
      glosses: store.sqlite
        .query<{ glosses: string }, [number]>(
          "SELECT glosses FROM senses WHERE entry_id = ? ORDER BY idx",
        )
        .all(id)
        .map((row) => (JSON.parse(row.glosses) as Array<string>)[0]!),
    }));

describe("supplementSenses", () => {
  it("pairs homographs by the words their glosses share", () => {
    const store = storeOf([
      entry("차", "NOUN", ["vehicle (usually refers to car)"]),
      { ...entry("차", "NOUN", ["tea"], "차 (tea)"), etymology: 1 },
    ]);
    const { rest, tally } = supplementSenses(store, [
      item(entry("차", "NOUN", ["tea"], "kr:1")),
      item(entry("차", "NOUN", ["car; automobile"], "kr:2")),
      item(entry("차", "X", ["-th (a counter)"], "kr:3")),
    ]);
    assert.deepStrictEqual(rest, []);
    assert.deepStrictEqual(tally, {
      replaced: 2,
      added: 1,
      repeated: 0,
    });
    const entries = shown(store);
    assert.deepStrictEqual(
      entries.map((e) => [e.pos, e.glosses[0], e.pages.at(-1)]),
      [
        ["NOUN", "car; automobile", "kr:2"],
        ["NOUN", "tea", "kr:1"],
        ["X", "-th (a counter)", "kr:3"],
      ],
    );
  });

  it("pairs a lone pair whatever its glosses, and leaves particles and new words alone", () => {
    const store = storeOf([
      entry("다음", "NOUN", ["the next, the following"]),
      entry("-는", "PART", ["topic marker"]),
      entry("-면", "X", ["if"]),
    ]);
    const { rest } = supplementSenses(store, [
      item(entry("다음", "NOUN", ["next; following"], "kr:1")),
      item(entry("-는", "PART", ["neun"], "kr:2")),
      item(entry("-면", "X", ["myeon (connecting objects)"], "kr:4")),
      item(entry("취합하다", "VERB", ["gather"], "kr:3")),
    ]);
    assert.deepStrictEqual(
      rest.map((r) => r.entries[0]!.lemma),
      ["취합하다"],
    );
    assert.deepStrictEqual(
      shown(store).map((e) => e.glosses[0]),
      ["next; following", "topic marker", "if"],
    );
  });

  it("keeps an example on the sense that means what its own did", () => {
    const base = entry("쓰다", "VERB", ["to write", "to wear", "to dig"]);
    const example = (text: string, translation: string) => ({
      examples: [{ text, translation }],
    });
    const store = storeOf([
      {
        ...base,
        senses: [
          {
            ...base.senses[0]!,
            ...example("편지를 쓰다", "to write a letter"),
          },
          { ...base.senses[1]!, ...example("모자를 쓰다", "to wear a hat") },
          { ...base.senses[2]!, ...example("묘를 쓰다", "to dig a grave") },
        ],
      },
    ]);
    supplementSenses(store, [
      item(entry("쓰다", "VERB", ["wear; put on", "write; compose"], "kr:1")),
    ]);
    assert.deepStrictEqual(
      store.sqlite
        .query("SELECT glosses, examples FROM senses ORDER BY idx")
        .all(),
      [
        {
          glosses: '["wear; put on"]',
          examples: '[{"text":"모자를 쓰다","translation":"to wear a hat"}]',
        },
        {
          glosses: '["write; compose"]',
          examples:
            '[{"text":"편지를 쓰다","translation":"to write a letter"}]',
        },
      ],
    );
  });

  it("drops a sense whose every meaning an earlier one has", () => {
    const store = storeOf([entry("가다", "VERB", ["to go"])]);
    supplementSenses(store, [
      item(
        entry("가다", "VERB", ["go; travel", "head for", "go", "go; leave"]),
      ),
    ]);
    assert.deepStrictEqual(shown(store)[0]?.glosses, [
      "go; travel",
      "head for",
      "go; leave",
    ]);
  });

  it("leaves an entry out of use alone, and writes the word as its own", () => {
    // The old entry is dropped later, KRDict's senses with it; nor may the
    // word go to writeSupplement, which keeps out a headword Wiktionary has.
    const store = storeOf([entry("갓", "NOUN", ["(obsolete) a sense"])]);
    store.sqlite.run("INSERT INTO out_of_use VALUES (?, 0)", [
      shown(store).length,
    ]);
    const { rest, tally } = supplementSenses(store, [
      item(entry("갓", "NOUN", ["gat (traditional hat)"], "kr:5")),
    ]);
    assert.deepStrictEqual(tally, {
      replaced: 0,
      added: 1,
      repeated: 0,
    });
    assert.deepStrictEqual(rest, []);
    assert.deepStrictEqual(
      shown(store).map((e) => e.glosses[0]),
      ["(obsolete) a sense", "gat (traditional hat)"],
    );
  });
});
