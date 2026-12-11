import { assert, describe, it } from "@effect/vitest";
import { createDictionaryFile } from "@dict/core/DictionaryDb";
import type { UdPos } from "@dict/core/schema";
import type { SupplementEntry } from "../../source/jmdict.ts";
import type { ImportEntry } from "../../transform/types.ts";
import { makeEntryStore } from "../store.ts";
import { supplementFirst } from "./supplementFirst.ts";

/** An entry of `lemma` read `reading`, with one sense per gloss. */
const entry = (
  lemma: string,
  pos: UdPos,
  reading: string,
  glosses: ReadonlyArray<string>,
  forms: ReadonlyArray<string> = [],
  page = lemma,
): ImportEntry => ({
  lemma,
  page,
  pos,
  sourcePos: pos.toLowerCase(),
  etymology: 0,
  senses: glosses.map((gloss) => ({ glosses: [gloss], see: [] })),
  pronunciations: [{ kind: "reading", value: reading }],
  forms,
  derived: [],
  verbalNouns: [],
});

const item = (
  entries: ReadonlyArray<ImportEntry>,
  kana = false,
  priority?: number,
): SupplementEntry => ({
  spellings: [],
  stems: [],
  entries,
  kana,
  ...(priority === undefined ? {} : { priority }),
});

/** A store with Wiktionary's `entries` written. */
const storeOf = (entries: ReadonlyArray<ImportEntry>) => {
  const store = makeEntryStore(createDictionaryFile(":memory:").$client, false);
  entries.forEach(store.writeEntry);
  return store;
};

type Shown = {
  readonly lemma: string;
  readonly pos: string;
  readonly glosses: ReadonlyArray<string>;
};

/** Every entry, with its first glosses, by id. */
const entriesOf = (store: ReturnType<typeof storeOf>): Array<Shown> =>
  store.sqlite
    .query<{ id: number; lemma: string; pos: string }, []>(
      "SELECT id, lemma, pos FROM entries ORDER BY id",
    )
    .all()
    .map(({ id, lemma, pos }) => ({
      lemma,
      pos,
      glosses: store.sqlite
        .query<{ glosses: string }, [number]>(
          "SELECT glosses FROM senses WHERE entry_id = ? ORDER BY idx",
        )
        .all(id)
        .map((row) => (JSON.parse(row.glosses) as Array<string>)[0]!),
    }));

describe("supplementFirst", () => {
  it("replaces the senses of a word spelled and read alike, keeping Wiktionary's headword", () => {
    const store = storeOf([
      entry(
        "ありがとう",
        "INTJ",
        "ありがとう",
        ["thanks (wikt)"],
        ["有り難う"],
      ),
    ]);
    const { rest, tally } = supplementFirst(store, [
      item(
        [
          entry(
            "有り難う",
            "INTJ",
            "ありがとう",
            ["thank you; thanks"],
            [],
            "有り難う (JMdict)",
          ),
        ],
        true,
      ),
    ]);
    assert.deepStrictEqual(entriesOf(store), [
      { lemma: "ありがとう", pos: "INTJ", glosses: ["thank you; thanks"] },
    ]);
    assert.deepStrictEqual(tally, { replaced: 1, added: 0 });
    assert.strictEqual(rest.length, 0);
    const pages = store.sqlite
      .query<{ pages: string }, []>("SELECT pages FROM entries")
      .get()!.pages;
    assert.include(pages, "有り難う (JMdict)");
  });

  it("leaves a particle as it is and adds a part of speech Wiktionary lacks", () => {
    const store = storeOf([
      entry("ね", "PART", "ね", ["sentence-final (wikt)"]),
    ]);
    const { tally } = supplementFirst(store, [
      item([
        entry("ね", "PART", "ね", ["right?"]),
        entry("ね", "INTJ", "ね", ["hey; say"]),
      ]),
    ]);
    assert.deepStrictEqual(entriesOf(store), [
      { lemma: "ね", pos: "PART", glosses: ["sentence-final (wikt)"] },
      { lemma: "ね", pos: "INTJ", glosses: ["hey; say"] },
    ]);
    assert.deepStrictEqual(tally, { replaced: 0, added: 1 });
  });

  it("adds a kanji word spelled like Wiktionary's but read otherwise", () => {
    const store = storeOf([entry("様", "NOUN", "よう", ["way; manner"])]);
    const { rest } = supplementFirst(store, [
      item([entry("様", "NOUN", "さま", ["Mr; Mrs; Ms"])]),
    ]);
    assert.deepStrictEqual(
      entriesOf(store).map((e) => e.glosses[0]),
      ["way; manner", "Mr; Mrs; Ms"],
    );
    assert.strictEqual(rest.length, 0);
  });

  it("takes no kana word that lacks its kanji spelling", () => {
    const store = storeOf([
      entry("なる", "VERB", "なる", ["to become"], ["成る"]),
    ]);
    const bear = item([entry("生る", "VERB", "なる", ["to bear fruit"])], true);
    const { rest, tally } = supplementFirst(store, [bear]);
    assert.deepStrictEqual(entriesOf(store), [
      { lemma: "なる", pos: "VERB", glosses: ["to become"] },
    ]);
    assert.deepStrictEqual(rest, [bear]);
    assert.deepStrictEqual(tally, { replaced: 0, added: 0 });
  });

  it("gives a word read alike the common entry's senses, whichever comes first", () => {
    const store = storeOf([
      entry("ない", "ADJ", "ない", ["nonexistent (wikt)"], ["亡い", "無い"]),
    ]);
    const { rest, tally } = supplementFirst(store, [
      item([entry("ない", "ADJ", "ない", ["emphatic suffix"])], true),
      // Not written in kana as a rule, but its first sense is, and
      // Wiktionary has it only there.
      {
        ...item([entry("無い", "ADJ", "ない", ["nonexistent"])], false, 2),
        kanaFirst: true,
      },
    ]);
    assert.deepStrictEqual(entriesOf(store), [
      { lemma: "ない", pos: "ADJ", glosses: ["nonexistent"] },
    ]);
    assert.deepStrictEqual(tally, { replaced: 1, added: 0 });
    assert.strictEqual(rest.length, 0);
  });

  it("puts a noun's senses on Wiktionary's name", () => {
    const store = storeOf([
      entry("東京", "PROPN", "とうきょう", ["Tokyo (wikt)"]),
    ]);
    supplementFirst(store, [
      item([entry("東京", "NOUN", "とうきょう", ["Tokyo (capital of Japan)"])]),
    ]);
    assert.deepStrictEqual(entriesOf(store), [
      { lemma: "東京", pos: "PROPN", glosses: ["Tokyo (capital of Japan)"] },
    ]);
  });
});
