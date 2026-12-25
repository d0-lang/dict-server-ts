import { createDictionaryFile } from "@dict/core/DictionaryDb";
import { readLanguage } from "@dict/core/language";
import type { UdPos } from "@dict/core/schema";
import { assert, describe, it } from "@effect/vitest";
import type { CamelWord } from "../source/camelMorph.ts";
import type { ImportEntry } from "../transform/types.ts";
import { splitCounts } from "./attachedCounts.ts";
import { addCamelMorph } from "./passes/camelMorph.ts";
import { makeEntryStore } from "./store.ts";
import { addTextShares } from "./textShares.ts";

const entry = (
  lemma: string,
  pos: UdPos,
  gloss: string,
  forms: ReadonlyArray<string> = [],
): ImportEntry => ({
  lemma,
  page: lemma,
  pos,
  sourcePos: pos.toLowerCase(),
  etymology: 0,
  senses: [{ glosses: [gloss], see: [] }],
  pronunciations: [],
  forms,
  derived: [],
  verbalNouns: [],
});

const storeOf = (entries: ReadonlyArray<ImportEntry>) => {
  const store = makeEntryStore(createDictionaryFile(":memory:").$client, false);
  entries.forEach(store.writeEntry);
  return store;
};

const word = (
  lemma: string,
  pos: UdPos,
  equivalent: string,
  forms: ReadonlyArray<string>,
  logShare?: number,
): CamelWord => ({
  lemma,
  pos,
  sourcePos: pos.toLowerCase(),
  equivalents: [equivalent],
  forms,
  ...(logShare === undefined ? {} : { logShare }),
});

describe("splitCounts", () => {
  const attached = readLanguage("ar").attached!;
  const { sqlite } = storeOf([
    entry("كِتَاب", "NOUN", "book"),
    entry("وَجَدَ", "VERB", "to find"),
    entry("جَدّ", "NOUN", "grandfather"),
  ]);

  it("gives a word the count of those it is written in with others, and leaves a word of its own its own", () => {
    const counts = splitCounts(
      sqlite,
      attached,
      new Map([
        ["كتاب", 10],
        ["وكتابه", 5],
        ["وجد", 7],
        ["جد", 1],
      ]),
    );
    assert.strictEqual(counts.get("كتاب"), 15);
    assert.strictEqual(counts.get("وجد"), 7);
    assert.strictEqual(counts.get("جد"), 1);
  });
});

describe("addCamelMorph", () => {
  const store = storeOf([
    entry("عِلْم", "NOUN", "science"),
    entry("عَلَم", "NOUN", "flag"),
    entry("إِثَارَة", "NOUN", "verbal noun of أَثَارَ (ʔaṯāra) (form IV)"),
  ]);
  const shares = addCamelMorph(store, [
    word("عِلْم", "NOUN", "science", ["علم", "علوم"], Math.log(0.5)),
    word("عَلَم", "NOUN", "flag", ["علم", "اعلام"], Math.log(0.25)),
    word("إِثارَة", "NOUN", "excitement", ["اثاره"]),
    word("تَطْبِيقِيّ", "ADJ", "applied", ["تطبيقي"]),
  ]);
  const idOf = (lemma: string) =>
    store.sqlite
      .query<{ id: number }, [string]>("SELECT id FROM entries WHERE lemma = ?")
      .get(lemma)!.id;
  const glosses = (lemma: string) =>
    store.sqlite
      .query<{ glosses: string }, [number]>(
        "SELECT glosses FROM senses WHERE entry_id = ? ORDER BY idx",
      )
      .all(idOf(lemma))
      .map((row) => JSON.parse(row.glosses) as Array<string>);

  it("tells words spelled alike apart by their vowels, and adds a word's forms to its entry", () => {
    const forms = store.sqlite
      .query<{ form: string }, [number]>(
        "SELECT form FROM forms WHERE entry_id = ? ORDER BY form",
      )
      .all(idOf("عِلْم"))
      .map(({ form }) => form);
    assert.deepStrictEqual(forms, ["علم", "علوم"]);
  });

  it("adds a word that is missing, and a meaning where there is only a verb's noun", () => {
    assert.deepStrictEqual(glosses("تَطْبِيقِيّ"), [["applied"]]);
    assert.deepStrictEqual(glosses("إِثَارَة")[0], ["excitement"]);
    assert.deepStrictEqual(glosses("عِلْم"), [["science"]]);
  });

  it("leaves out a noun that is only the first word of a phrase, as a preposition", () => {
    const store = storeOf([
      entry("بَيْدَ", "ADP", "but"),
      entry("بَيْدَ أَنَّ", "CCONJ", "however"),
      entry("قُبَيْلَ", "ADP", "shortly before"),
    ]);
    addCamelMorph(store, [
      word("بَيْد", "NOUN", "however", ["بيد"]),
      word("قُبَيْل", "NOUN", "shortly before", ["قبيل"]),
    ]);
    const nouns = store.sqlite
      .query<{ lemma: string }, []>(
        "SELECT lemma FROM entries WHERE pos = 'NOUN'",
      )
      .all()
      .map(({ lemma }) => lemma);
    assert.deepStrictEqual(nouns, ["قُبَيْل"]);
  });

  it("counts each word by its share of text, not by its spelling", () => {
    store.sqlite.run("UPDATE entries SET frequency = 1000");
    addTextShares(store.sqlite, shares, {
      counts: new Map([["علم", 1000]]),
      tokens: 1000,
    });
    const count = (lemma: string) =>
      store.sqlite
        .query<{ frequency: number }, [number]>(
          "SELECT frequency FROM entries WHERE id = ?",
        )
        .get(idOf(lemma))!.frequency;
    assert.strictEqual(count("عِلْم"), 500);
    assert.strictEqual(count("عَلَم"), 250);
    assert.strictEqual(count("إِثَارَة"), 20);
  });

  it("puts a grammar line in place of a word first, not one that adds to it", () => {
    const store = storeOf([
      entry("مَغْرِب", "NOUN", "sunset", ["المغرب"]),
      { ...entry("الْمَغْرِب", "PROPN", "Morocco"), sourcePos: "grammar" },
      { ...entry("مُغَرِّب", "NOUN", "added"), sourcePos: "grammar" },
    ]);
    store.sqlite.run("UPDATE entries SET frequency = 100");
    addTextShares(
      store.sqlite,
      new Map([[1, 0.5]]),
      { counts: new Map([["المغرب", 10]]), tokens: 1000 },
      new Set(["الْمَغْرِب"]),
    );
    assert.deepStrictEqual(
      store.sqlite
        .query<{ frequency: number }, []>(
          "SELECT frequency FROM entries ORDER BY id",
        )
        .all()
        .map(({ frequency }) => frequency),
      [500, 20000, 0],
    );
  });

  it("counts a word that comes before an everyday one for more than that counts for", () => {
    const store = storeOf([
      entry("عُنْصُر", "NOUN", "element"),
      entry("عُنْصُرِيّ", "ADJ", "racist"),
      entry("عُنْصُرِيَّة", "NOUN", "racism"),
    ]);
    store.sqlite.run("UPDATE entries SET frequency = 100");
    addTextShares(
      store.sqlite,
      new Map([
        [1, 0.001],
        [2, 0.0001],
        [3, 0.0001],
      ]),
      { counts: new Map(), tokens: 1_000_000 },
      new Set(),
      [
        { lemma: "عُنْصُرِيّ", pos: "ADJ", before: "عُنْصُر" },
        { lemma: "عُنْصُرِيَّة", pos: "NOUN", before: "عُنْصُرِيّ" },
      ],
    );
    assert.deepStrictEqual(
      store.sqlite
        .query<{ frequency: number }, []>(
          "SELECT frequency FROM entries ORDER BY id",
        )
        .all()
        .map(({ frequency }) => frequency),
      [1000, 2000, 4000],
    );
  });

  it("counts an everyday word for more than the news words spelled like it", () => {
    const store = storeOf([
      entry("مُلِحّ", "ADJ", "insistent", ["ملح"]),
      entry("مِلْح", "NOUN", "salt"),
      entry("مَلِك", "NOUN", "king"),
    ]);
    store.sqlite.run("UPDATE entries SET frequency = 100");
    addTextShares(
      store.sqlite,
      new Map([
        [1, 26e-6],
        [2, 2e-6],
        [3, 0.001],
      ]),
      { counts: new Map(), tokens: 1_000_000 },
      new Set(),
      [
        { lemma: "مِلْح", pos: "NOUN" },
        { lemma: "مَلِك", pos: "NOUN" },
      ],
    );
    assert.deepStrictEqual(
      store.sqlite
        .query<{ frequency: number }, []>(
          "SELECT frequency FROM entries ORDER BY id",
        )
        .all()
        .map(({ frequency }) => frequency),
      [26, 90, 1000],
    );
  });

  it("counts a word for twice the one it comes before", () => {
    const store = storeOf([
      entry("فَعَّلَ", "VERB", "to activate", ["تفعل"]),
      entry("فَعَلَ", "VERB", "to do", ["تفعل"]),
    ]);
    store.sqlite.run("UPDATE entries SET frequency = 100");
    addTextShares(
      store.sqlite,
      new Map([
        [1, 0.0002],
        [2, 0.0001],
      ]),
      { counts: new Map(), tokens: 1_000_000 },
      new Set(),
      [{ lemma: "فَعَلَ", pos: "VERB", before: "فَعَّلَ" }],
    );
    assert.deepStrictEqual(
      store.sqlite
        .query<{ frequency: number }, []>(
          "SELECT frequency FROM entries ORDER BY id",
        )
        .all()
        .map(({ frequency }) => frequency),
      [200, 400],
    );
  });
});
