import { assert, describe, it } from "@effect/vitest";
import { createDictionaryFile } from "@dict/core/DictionaryDb";
import type { UdPos } from "@dict/core/schema";
import type { SupplementEntry } from "../../source/supplement.ts";
import type { ImportEntry } from "../../transform/types.ts";
import { makeEntryStore } from "../store.ts";
import { snapshotForms, writeSupplement } from "./supplement.ts";
import { namesSomething, supplementFirst } from "./supplementFirst.ts";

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

  it("counts the senses it replaces and adds", () => {
    const store = storeOf([
      entry("東京", "NOUN", "とうきょう", ["Tokyo (wikt)"]),
    ]);
    const before = store.counts.senses;
    supplementFirst(store, [
      item([
        entry("東京", "NOUN", "とうきょう", ["Tokyo", "the capital"]),
        entry("東京", "ADJ", "とうきょう", ["of Tokyo"]),
      ]),
    ]);
    assert.strictEqual(store.counts.senses, before + 2);
  });

  it("gives a part of speech it adds its own reading, not another of the word's", () => {
    const store = storeOf([
      {
        ...entry("上手", "ADJ", "じょうず", ["skilful (wikt)"]),
        pronunciations: [
          { kind: "reading", value: "じょうず" },
          { kind: "reading", value: "うわて" },
        ],
      },
    ]);
    supplementFirst(store, [
      item([entry("上手", "NOUN", "うわて", ["upper part"])]),
    ]);
    const readings = store.sqlite
      .query<{ value: string }, []>(
        `SELECT p.value FROM pronunciations p JOIN entries e ON e.id = p.entry_id
         WHERE e.pos = 'NOUN' AND p.kind = 'reading'`,
      )
      .all()
      .map((row) => row.value);
    assert.deepStrictEqual(readings, ["うわて"]);
  });

  it("takes for a spelling only the entries that spelling reaches", () => {
    const store = storeOf([entry("乙字", "NOUN", "こうじ", ["(wikt)"])]);
    supplementFirst(store, [
      item([
        entry("甲字", "NOUN", "こうじ", ["a sense of 甲字 only"]),
        entry("乙字", "NOUN", "こうじ", ["a shared sense"]),
      ]),
    ]);
    assert.deepStrictEqual(entriesOf(store), [
      { lemma: "乙字", pos: "NOUN", glosses: ["a shared sense"] },
      { lemma: "甲字", pos: "NOUN", glosses: ["a sense of 甲字 only"] },
    ]);
  });

  it("gives a row two spellings reach only the senses both have", () => {
    const store = storeOf([
      entry("こうじ", "NOUN", "こうじ", ["(wikt)"], ["甲字", "乙字"]),
    ]);
    supplementFirst(store, [
      item(
        [
          entry("甲字", "NOUN", "こうじ", [
            "a shared sense",
            "a sense of 甲字 only",
          ]),
          entry("乙字", "NOUN", "こうじ", ["a shared sense"]),
        ],
        true,
      ),
    ]);
    assert.deepStrictEqual(entriesOf(store), [
      { lemma: "こうじ", pos: "NOUN", glosses: ["a shared sense"] },
      { lemma: "甲字", pos: "NOUN", glosses: ["a sense of 甲字 only"] },
    ]);
    const reach = (form: string) =>
      store.sqlite
        .query<{ n: number }, [string]>(
          "SELECT count(DISTINCT entry_id) AS n FROM forms WHERE form = ?",
        )
        .get(form)!.n;
    assert.strictEqual(reach("乙字"), 1);
    assert.strictEqual(reach("甲字"), 2);
  });

  it("adds a pronoun only another of its spellings has", () => {
    const store = storeOf([entry("乙字", "PRON", "こうじ", ["(wikt)"])]);
    supplementFirst(store, [
      item([
        entry("甲字", "PRON", "こうじ", ["a sense of 甲字 only"]),
        entry("乙字", "PRON", "こうじ", ["a shared sense"]),
      ]),
    ]);
    assert.deepStrictEqual(entriesOf(store), [
      { lemma: "乙字", pos: "PRON", glosses: ["(wikt)"] },
      { lemma: "甲字", pos: "PRON", glosses: ["a sense of 甲字 only"] },
    ]);
  });

  it("lets no rarer entry take a part of speech a common one added", () => {
    const store = storeOf([entry("東京", "VERB", "とうきょう", ["(wikt)"])]);
    supplementFirst(store, [
      item([entry("東京", "NOUN", "とうきょう", ["rare"])]),
      item([entry("東京", "NOUN", "とうきょう", ["common"])], false, 2),
    ]);
    assert.deepStrictEqual(
      entriesOf(store).map((e) => e.glosses[0]),
      ["(wikt)", "common"],
    );
  });

  it("keeps out of the rest only what Wiktionary's forms keep out", () => {
    const store = storeOf([entry("甲字", "NOUN", "こうじ", ["(wikt)"])]);
    const otsu = {
      ...item([entry("乙字", "NOUN", "おつじ", ["a word of its own"])]),
      spellings: ["乙字"],
    };
    snapshotForms(store);
    const { rest } = supplementFirst(store, [
      item([entry("甲字", "ADJ", "こうじ", ["an adjective"], ["乙字"])]),
      otsu,
    ]);
    assert.deepStrictEqual(rest, [otsu]);
    writeSupplement(store, rest);
    assert.include(
      entriesOf(store).map((e) => e.glosses[0]),
      "a word of its own",
    );
  });

  it("never takes a word for an item its licence keeps apart (KRDict)", () => {
    const store = storeOf([entry("먹다", "VERB", "먹다", ["to eat (wikt)"])]);
    const krdict: SupplementEntry = {
      ...item([entry("먹다", "VERB", "먹다", ["eat; have"])]),
      spellings: ["먹다"],
      apart: true,
    };
    const { rest, tally } = supplementFirst(store, [krdict]);
    assert.deepStrictEqual(rest, [krdict]);
    assert.deepStrictEqual(tally, { replaced: 0, added: 0 });
    assert.deepStrictEqual(entriesOf(store), [
      { lemma: "먹다", pos: "VERB", glosses: ["to eat (wikt)"] },
    ]);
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

  it("gives Wiktionary's katakana word a loanword's kanji", () => {
    const store = storeOf([
      entry("イスラエル", "PROPN", "イスラエル", ["Israel (wikt)"]),
    ]);
    supplementFirst(store, [
      {
        ...item(
          [entry("イスラエル", "NOUN", "イスラエル", ["Israel"], ["以色列"])],
          true,
          1,
        ),
        rareKanji: ["以色列"],
      },
    ]);
    assert.deepStrictEqual(entriesOf(store), [
      { lemma: "イスラエル", pos: "PROPN", glosses: ["Israel"] },
    ]);
    assert.deepStrictEqual(
      store.sqlite
        .query<{ lemma: string }, []>(
          `SELECT e.lemma FROM forms f JOIN entries e ON e.id = f.entry_id
           WHERE f.form = '以色列'`,
        )
        .all(),
      [{ lemma: "イスラエル" }],
    );
  });

  it("gives a loanword's kanji to Wiktionary's word that keeps it out", () => {
    const store = storeOf([
      entry("バグダード", "PROPN", "バグダード", ["Baghdad"], ["バグダッド"]),
    ]);
    writeSupplement(store, [
      {
        ...item([
          entry("バグダッド", "NOUN", "バグダッド", ["Baghdad"], ["巴格達"]),
        ]),
        spellings: ["バグダッド", "ばぐだっど"],
        rareKanji: ["巴格達"],
      },
    ]);
    assert.deepStrictEqual(
      store.sqlite
        .query<{ lemma: string }, []>(
          `SELECT e.lemma FROM forms f JOIN entries e ON e.id = f.entry_id
           WHERE f.form = '巴格達'`,
        )
        .all(),
      [{ lemma: "バグダード" }],
    );
  });

  it("puts each kind of X on Wiktionary's row of that kind", () => {
    const counter = {
      ...entry("本", "X", "ほん", ["(wikt counter)"]),
      sourcePos: "counter",
    };
    const prefix = {
      ...entry("本", "X", "ほん", ["(wikt prefix)"]),
      sourcePos: "prefix",
    };
    const store = storeOf([counter, prefix]);
    supplementFirst(store, [
      item([
        { ...prefix, senses: [{ glosses: ["this; present"], see: [] }] },
        {
          ...counter,
          senses: [{ glosses: ["counter for long objects"], see: [] }],
        },
      ]),
    ]);
    const bySourcePos = store.sqlite
      .query<{ source_pos: string; glosses: string }, []>(
        "SELECT e.source_pos, s.glosses FROM entries e JOIN senses s ON s.entry_id = e.id ORDER BY e.id",
      )
      .all()
      .map((row) => [row.source_pos, JSON.parse(row.glosses)[0]]);
    assert.deepStrictEqual(bySourcePos, [
      ["counter", "counter for long objects"],
      ["prefix", "this; present"],
    ]);
  });

  it("reads a page of two words spelled alike each its own way", () => {
    // Wiktionary's page has 四時 read しじ and 四時 read よじ as one entry
    const store = storeOf([
      entry("四時", "NOUN", "しじ", ["the four seasons (wikt)"]),
      entry("四時", "NOUN", "よじ", ["four o'clock (wikt)"]),
    ]);
    supplementFirst(store, [
      item([entry("四時", "NOUN", "よじ", ["four o'clock"])], false, 1),
      item([entry("四時", "NOUN", "しじ", ["the four seasons"])]),
    ]);
    const read = store.sqlite
      .query<{ glosses: string; readings: string }, []>(
        `SELECT (SELECT glosses FROM senses s WHERE s.entry_id = e.id AND s.idx = 0) AS glosses,
           (SELECT group_concat(value, ',') FROM (SELECT value FROM pronunciations p
            WHERE p.entry_id = e.id AND p.kind = 'reading' ORDER BY idx)) AS readings
         FROM entries e ORDER BY e.id`,
      )
      .all()
      .map((row) => [JSON.parse(row.glosses)[0], row.readings]);
    assert.deepStrictEqual(read, [
      ["four o'clock", "よじ"],
      ["the four seasons", "しじ"],
    ]);
  });

  it("keeps no IPA on a row whose readings change", () => {
    // readings at 0 and 2, IPA at 1, 3, 4 and 5
    const store = storeOf([entry("四時", "NOUN", "しじ", ["(wikt)"])]);
    const id = store.sqlite
      .query<{ id: number }, []>("SELECT id FROM entries")
      .get()!.id;
    store.sqlite.run("DELETE FROM pronunciations WHERE entry_id = ?", [id]);
    for (const [idx, kind, value] of [
      [0, "reading", "しじ"],
      [1, "ipa", "[ɕid͡ʑi]"],
      [2, "reading", "よじ"],
      [3, "ipa", "[jod͡ʑi]"],
      [4, "ipa", "[a]"],
      [5, "ipa", "[b]"],
    ] as const) {
      store.sqlite.run(
        "INSERT INTO pronunciations (entry_id, idx, kind, value) VALUES (?, ?, ?, ?)",
        [id, idx, kind, value],
      );
    }
    supplementFirst(store, [
      item([entry("四時", "NOUN", "よじ", ["four o'clock"])], false, 1),
      item([entry("四時", "NOUN", "しじ", ["the four seasons"])]),
    ]);
    // the IPA goes too: nothing says which reading it is of
    const prons = store.sqlite
      .query<{ kind: string; value: string }, [number]>(
        "SELECT kind, value FROM pronunciations WHERE entry_id = ? ORDER BY idx",
      )
      .all(id)
      .map((row) => `${row.kind} ${row.value}`);
    assert.deepStrictEqual(prons, ["reading よじ"]);
  });
  it("takes no row of another word through a spelling only for search", () => {
    const store = storeOf([
      entry("草", "NOUN", "くさ", ["grass (wikt)"]),
      { ...entry("草", "NOUN", "そう", ["draft (wikt)"]), etymology: 1 },
    ]);
    const { rest } = supplementFirst(store, [
      item([entry("草", "NOUN", "くさ", ["grass; weed"])], false, 2),
      {
        ...item([entry("壮", "NOUN", "そう", ["vibrancy"], ["草"])]),
        oddSpellings: ["草"],
      },
    ]);
    assert.deepStrictEqual(entriesOf(store), [
      { lemma: "草", pos: "NOUN", glosses: ["grass; weed"] },
      { lemma: "草", pos: "NOUN", glosses: ["draft (wikt)"] },
      { lemma: "壮", pos: "NOUN", glosses: ["vibrancy"] },
    ]);
    assert.strictEqual(rest.length, 0);
    // 草 still finds 壮.
    const found = store.sqlite
      .query<{ lemma: string }, []>(
        "SELECT e.lemma FROM forms f JOIN entries e ON e.id = f.entry_id WHERE f.form = '草' ORDER BY e.id",
      )
      .all()
      .map((row) => row.lemma);
    assert.deepStrictEqual(found, ["草", "草", "壮"]);
  });

  it("takes Wiktionary's row through a spelling only for search no other entry writes", () => {
    const store = storeOf([
      entry("蛸焼き", "NOUN", "たこやき", ["takoyaki (wikt)"]),
    ]);
    supplementFirst(store, [
      {
        ...item([
          entry("たこ焼き", "NOUN", "たこやき", ["takoyaki"], ["蛸焼き"]),
        ]),
        oddSpellings: ["蛸焼き"],
      },
    ]);
    assert.deepStrictEqual(entriesOf(store), [
      { lemma: "蛸焼き", pos: "NOUN", glosses: ["takoyaki"] },
    ]);
  });
});

describe("also_pos", () => {
  const alsoPosOf = (store: ReturnType<typeof storeOf>) =>
    store.sqlite
      .query<{ alsoPos: string | null }, []>(
        "SELECT also_pos AS alsoPos FROM senses ORDER BY entry_id, idx",
      )
      .all()
      .map((row) => row.alsoPos);

  it("keeps a sense's other parts of speech from any line that gives it", () => {
    const plain = entry("番", "NOUN", "ばん", ["number (in a series)"]);
    const tagged: ImportEntry = {
      ...plain,
      senses: [
        { glosses: ["number (in a series)"], see: [], alsoPos: ["suffix"] },
      ],
    };
    for (const lines of [
      [plain, tagged],
      [tagged, plain],
    ]) {
      assert.deepStrictEqual(alsoPosOf(storeOf(lines)), ['["suffix"]']);
    }
  });

  it("gives a row the sources tag otherwise the supplement's part of speech", () => {
    // Wiktionary's suffix 度 takes JMdict's counter "counter for occurrences"
    const store = storeOf([
      { ...entry("度", "X", "ど", ["degrees"]), sourcePos: "suffix" },
    ]);
    supplementFirst(store, [
      item([
        {
          ...entry("度", "X", "ど", ["counter for occurrences"]),
          sourcePos: "counter",
        },
      ]),
    ]);
    assert.deepStrictEqual(entriesOf(store), [
      { lemma: "度", pos: "X", glosses: ["counter for occurrences"] },
    ]);
    assert.deepStrictEqual(alsoPosOf(store), ['["counter"]']);
  });

  it("puts a common noun in Wiktionary's name's place, the name after it", () => {
    const store = storeOf([
      entry("道端", "PROPN", "みちばた", ["a surname"], ["みちばた"]),
    ]);
    supplementFirst(store, [
      item([entry("道端", "NOUN", "みちばた", ["roadside; wayside"])]),
    ]);
    assert.deepStrictEqual(entriesOf(store), [
      { lemma: "道端", pos: "NOUN", glosses: ["roadside; wayside"] },
      { lemma: "道端", pos: "PROPN", glosses: ["a surname"] },
    ]);
    // The name keeps its spellings and reading.
    const rows = (sql: string) =>
      store.sqlite
        .query<{ id: number; value: string }, []>(sql)
        .all()
        .map((row) => `${row.id} ${row.value}`);
    const [noun, name] = store.sqlite
      .query<{ id: number }, []>("SELECT id FROM entries ORDER BY id")
      .all()
      .map((row) => row.id);
    assert.includeMembers(
      rows("SELECT entry_id AS id, form AS value FROM forms"),
      [`${noun} みちばた`, `${name} みちばた`, `${name} 道端`],
    );
    assert.includeMembers(
      rows(
        "SELECT entry_id AS id, value FROM pronunciations WHERE kind = 'reading'",
      ),
      [`${noun} みちばた`, `${name} みちばた`],
    );
  });

  it("keeps a name no sense of the spellings reaching it shares", () => {
    const store = storeOf([
      entry("こうじ", "PROPN", "こうじ", ["a surname"], ["甲字", "乙字"]),
    ]);
    supplementFirst(store, [
      item(
        [
          entry("甲字", "NOUN", "こうじ", ["a sense of 甲字 only"]),
          entry("乙字", "NOUN", "こうじ", ["a sense of 乙字 only"]),
        ],
        true,
      ),
    ]);
    assert.deepStrictEqual(entriesOf(store), [
      { lemma: "こうじ", pos: "PROPN", glosses: ["a surname"] },
      { lemma: "甲字", pos: "NOUN", glosses: ["a sense of 甲字 only"] },
      { lemma: "乙字", pos: "NOUN", glosses: ["a sense of 乙字 only"] },
    ]);
  });

  it("tells a noun that names something by its first gloss", () => {
    const noun = (gloss: string) => entry("x", "NOUN", "x", [gloss]);
    for (const gloss of [
      "Tokyo Bay",
      "the Big Dipper",
      "(United States of) America",
      '"Kimigayo"',
    ]) {
      assert.isTrue(namesSomething(noun(gloss)), gloss);
    }
    for (const gloss of ["roadside", "(one's) whereabouts", "the moat"]) {
      assert.isFalse(namesSomething(noun(gloss)), gloss);
    }
  });

  const alsoAdj = (e: ImportEntry): ImportEntry => ({
    ...e,
    senses: e.senses.map((sense) => ({ ...sense, alsoPos: ["adj"] })),
  });

  it("puts a noun that is also a na-adjective on Wiktionary's noun, leaving its adjective", () => {
    const store = storeOf([
      entry("自由", "NOUN", "じゆう", ["freedom (wikt)"]),
      entry("自由", "ADJ", "じゆう", ["free"]),
    ]);
    supplementFirst(store, [
      item([alsoAdj(entry("自由", "NOUN", "じゆう", ["freedom; liberty"]))]),
    ]);
    assert.deepStrictEqual(entriesOf(store), [
      { lemma: "自由", pos: "NOUN", glosses: ["freedom; liberty"] },
      { lemma: "自由", pos: "ADJ", glosses: ["free"] },
    ]);
  });

  it("puts a noun that is also a na-adjective on Wiktionary's adjective when it has no noun", () => {
    const store = storeOf([
      {
        ...entry("ナンセンス", "ADJ", "ナンセンス", ["nonsensical"]),
        sourcePos: "adj",
      },
    ]);
    supplementFirst(store, [
      item([
        {
          ...alsoAdj(entry("ナンセンス", "NOUN", "ナンセンス", ["nonsense"])),
          sourcePos: "noun",
        },
      ]),
    ]);
    assert.deepStrictEqual(entriesOf(store), [
      { lemma: "ナンセンス", pos: "ADJ", glosses: ["nonsense"] },
    ]);
    assert.deepStrictEqual(alsoPosOf(store), ['["noun"]']);
  });

  it("lets only an adjective reaching Wiktionary's adjective keep it from a noun", () => {
    const run = (adjective: string) => {
      const store = storeOf([entry("甲字", "ADJ", "こうじ", ["(wikt)"])]);
      supplementFirst(store, [
        item([
          alsoAdj(entry("甲字", "NOUN", "こうじ", ["a noun's sense"])),
          entry(adjective, "ADJ", "こうじ", ["an adjective's sense"]),
        ]),
      ]);
      return entriesOf(store);
    };
    // 乙字's adjective is another spelling's: the noun takes the row.
    assert.deepStrictEqual(run("乙字"), [
      { lemma: "甲字", pos: "ADJ", glosses: ["a noun's sense"] },
      { lemma: "乙字", pos: "ADJ", glosses: ["an adjective's sense"] },
    ]);
    // 甲字's own adjective keeps it.
    assert.deepStrictEqual(run("甲字"), [
      { lemma: "甲字", pos: "ADJ", glosses: ["an adjective's sense"] },
      { lemma: "甲字", pos: "NOUN", glosses: ["a noun's sense"] },
    ]);
  });
});
