import { assert, describe, it } from "@effect/vitest";
import { Database } from "bun:sqlite";
import { Effect } from "effect";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importWiktextract } from "./Importer.ts";
import { krdictJson, makeZip } from "./source/krdictFixture.ts";

/** Trimmed Korean lines, as the dump writes them. */
const LINES = [
  { word: "먹다", pos: "verb", senses: [{ glosses: ["to eat"] }] },
  { word: "-에서", pos: "particle", senses: [{ glosses: ["at, in"] }] },
  {
    word: "거리끼다",
    pos: "verb",
    senses: [{ glosses: ["to be hindered"] }],
    forms: [{ form: "거리낌", tags: ["formal", "noun-from-verb"] }],
  },
  { word: "가정교사", pos: "noun", senses: [{ glosses: ["tutor (wikt)"] }] },
].map((line) => JSON.stringify({ lang_code: "ko", ...line }));

/** KRDict's entries: some Wiktionary has, some it lacks. */
const KRDICT = krdictJson([
  {
    id: "58272",
    written: "먹다",
    pos: "동사",
    homonym: "2",
    senses: [{ en: "eat; have", definition: "To put food into one's mouth." }],
  },
  {
    id: "1",
    written: "에서",
    pos: "조사",
    senses: [{ en: "eseo", definition: "A particle for a place." }],
  },
  {
    id: "2",
    written: "취합하다",
    pos: "동사",
    senses: [
      { en: "gather; collect", definition: "To gather things together." },
    ],
  },
  {
    id: "3",
    written: "미역국(을) 먹다",
    unit: "관용구",
    senses: [
      { en: "eat miyeokguk, seaweed soup", definition: "To fail an exam." },
    ],
  },
  {
    id: "5",
    written: "거리낌",
    pos: "명사",
    senses: [{ en: "hesitation", definition: "A feeling of hesitation." }],
  },
  {
    id: "6",
    written: "가정 교사",
    unit: "구",
    pos: "품사 없음",
    senses: [{ en: "tutor", definition: "A private teacher." }],
  },
  {
    id: "4",
    written: "까지",
    pos: "조사",
    senses: [{ en: "kkaji", definition: "A particle marking an end." }],
  },
]);

const imported = Effect.acquireRelease(
  Effect.promise(() => mkdtemp(join(tmpdir(), "dict-ko-"))),
  (dir) => Effect.promise(() => rm(dir, { recursive: true, force: true })),
).pipe(
  Effect.flatMap((dir) =>
    Effect.gen(function* () {
      const input = join(dir, "ko.jsonl");
      const krdict = join(dir, "krdict.zip");
      const out = join(dir, "ko.sqlite");
      yield* Effect.promise(() => writeFile(input, LINES.join("\n") + "\n"));
      yield* Effect.promise(() =>
        writeFile(
          krdict,
          makeZip([
            { name: "1_5_20261119.json", text: JSON.stringify(KRDICT) },
          ]),
        ),
      );
      yield* importWiktextract({ lang: "ko", input, krdict, out, grammar: [] });
      return new Database(out, { readonly: true });
    }),
  ),
);

const entriesOf = (db: Database, form: string) =>
  db
    .query<{ lemma: string; pos: string; pages: string }, [string]>(
      `SELECT e.lemma, e.pos, e.pages FROM forms f
       JOIN entries e ON e.id = f.entry_id
       WHERE f.form = ? ORDER BY e.id`,
    )
    .all(form);

const glossesOf = (db: Database, lemma: string) =>
  db
    .query<{ glosses: string }, [string]>(
      `SELECT s.glosses FROM senses s JOIN entries e ON e.id = s.entry_id
       WHERE e.lemma = ? ORDER BY s.entry_id, s.idx`,
    )
    .all(lemma)
    .map((row) => JSON.parse(row.glosses)[0] as string);

describe("Korean import with KRDict", () => {
  it.effect(
    "gives Wiktionary's words its senses, and adds words Wiktionary lacks",
    () =>
      Effect.gen(function* () {
        const db = yield* imported;
        // KRDict's senses, word for word, on Wiktionary's 먹다; the particle
        // stays Wiktionary's.
        assert.deepStrictEqual(glossesOf(db, "먹다"), ["eat; have"]);
        assert.deepStrictEqual(glossesOf(db, "-에서"), ["at, in"]);
        assert.deepStrictEqual(glossesOf(db, "취합하다"), ["gather; collect"]);
        assert.deepStrictEqual(glossesOf(db, "-까지"), [
          "A particle marking an end.",
        ]);
      }).pipe(Effect.scoped),
  );

  it.effect(
    "adds a noun that is only another word's form, not a noun Wiktionary writes as one",
    () =>
      Effect.gen(function* () {
        const db = yield* imported;
        assert.deepStrictEqual(
          entriesOf(db, "거리낌").map((e) => e.lemma),
          ["거리끼다", "거리낌"],
        );
        assert.deepStrictEqual(glossesOf(db, "거리낌"), ["hesitation"]);
        assert.deepStrictEqual(glossesOf(db, "가정 교사"), []);
      }).pipe(Effect.scoped),
  );

  it.effect("finds an idiom by each spelling, credited to its page", () =>
    Effect.gen(function* () {
      const db = yield* imported;
      const idiom = {
        lemma: "미역국을 먹다",
        pos: "VERB",
        pages: JSON.stringify([
          "https://krdict.korean.go.kr/eng/dicSearch/SearchView?ParaWordNo=3&nation=eng&nationCode=6",
        ]),
      };
      assert.deepStrictEqual(entriesOf(db, "미역국을 먹다"), [idiom]);
      assert.deepStrictEqual(entriesOf(db, "미역국 먹다"), [idiom]);
    }).pipe(Effect.scoped),
  );

  it.effect("keeps the download's date in meta", () =>
    Effect.gen(function* () {
      const db = yield* imported;
      assert.deepStrictEqual(
        db.query("SELECT value FROM meta WHERE key = 'krdict'").get(),
        { value: "2026-11-19" },
      );
    }).pipe(Effect.scoped),
  );
});
