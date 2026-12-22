import { assert, describe, it } from "@effect/vitest";
import { Database } from "bun:sqlite";
import { Effect } from "effect";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importWiktextract } from "./Importer.ts";

const jsonl = (lines: ReadonlyArray<object>) =>
  lines.map((line) => JSON.stringify({ lang_code: "en", ...line })).join("\n");

const commons = "https://upload.wikimedia.org/wikipedia/commons";

/** Trimmed English lines, as the dump writes them. */
const WIKTIONARY = jsonl([
  {
    word: "reveal",
    pos: "noun",
    senses: [{ glosses: ["The outer side of a window or door frame."] }],
  },
  {
    word: "reveal",
    pos: "verb",
    senses: [
      { glosses: ["To uncover; to show and display."] },
      { glosses: ["(theology) To communicate a divine truth."] },
    ],
    sounds: [
      { ipa: "/ɹəˈviːl/", tags: ["Scotland"] },
      { ipa: "/ɹɪˈviːl/", tags: ["Received-Pronunciation"] },
      { ipa: "[ɹɪˈvɪil]", tags: ["General-American"] },
      { ipa: "/ɹɪˈvil/", tags: ["General-American"] },
      { ogg_url: `${commons}/a/aa/a.ogg`, mp3_url: `${commons}/a/aa/a.mp3` },
      { ogg_url: `${commons}/b/bb/b.ogg`, mp3_url: `${commons}/b/bb/b.mp3` },
    ],
  },
  {
    word: "of",
    pos: "prep",
    senses: [{ glosses: ["Expressing distance or motion."] }],
  },
  {
    word: "center",
    pos: "noun",
    senses: [{ glosses: ["The middle of a circle."] }],
  },
  {
    word: "centre",
    pos: "noun",
    senses: [
      {
        glosses: ["UK, Canada, and Ireland standard spelling of center."],
        links: [["center", "center#English"]],
      },
    ],
  },
  {
    word: "ken",
    pos: "noun",
    senses: [
      {
        glosses: ["Knowledge, perception, or sight."],
        examples: [
          { text: "A long line from a novel.", ref: "1920, A Novel" },
          { text: "Another line.", type: "quotation" },
          { text: "beyond my ken", type: "example" },
        ],
      },
    ],
  },
]);

const SIMPLE = jsonl([
  {
    word: "reveal",
    pos: "verb",
    senses: [
      {
        glosses: ["If you reveal something, you show it."],
        examples: [{ text: "He revealed his plan." }],
      },
    ],
  },
  {
    word: "of",
    pos: "prep",
    senses: [{ glosses: ["Of shows what something belongs to."] }],
  },
]);

const imported = (simple: boolean) =>
  Effect.gen(function* () {
    const dir = yield* Effect.acquireRelease(
      Effect.promise(() => mkdtemp(join(tmpdir(), "dict-en-"))),
      (dir) => Effect.promise(() => rm(dir, { recursive: true })),
    );
    const input = join(dir, "en.jsonl");
    const simpleWiktionary = join(dir, "simple.jsonl");
    const out = join(dir, "en_en.sqlite");
    yield* Effect.promise(() => writeFile(input, WIKTIONARY));
    yield* Effect.promise(() => writeFile(simpleWiktionary, SIMPLE));
    yield* importWiktextract({
      lang: "en",
      input,
      out,
      grammar: [],
      ...(simple ? { simpleWiktionary } : {}),
    });
    const db = new Database(out, { readonly: true });
    const rows = db
      .query<
        {
          word: string;
          glosses: string;
          examples: string | null;
          pages: string;
        },
        []
      >(
        `SELECT e.lemma || ' ' || e.pos AS word, s.glosses, s.examples, e.pages
         FROM entries e JOIN senses s ON s.entry_id = e.id ORDER BY e.id, s.idx`,
      )
      .all()
      .map((row) => ({
        word: row.word,
        glosses: JSON.parse(row.glosses) as Array<string>,
        examples: (
          JSON.parse(row.examples ?? "[]") as Array<{ text: string }>
        ).map((example) => example.text),
        pages: JSON.parse(row.pages) as Array<string>,
      }));
    const sounds = db
      .query<{ value: string }, []>(
        "SELECT value FROM pronunciations ORDER BY entry_id, idx",
      )
      .all()
      .map((row) => row.value);
    const centre = db
      .query<{ lemma: string }, []>(
        "SELECT e.lemma FROM forms f JOIN entries e ON e.id = f.entry_id WHERE f.form = 'centre'",
      )
      .all()
      .map((row) => row.lemma);
    db.close();
    return { rows, sounds, centre };
  });

describe("English import", () => {
  it.effect(
    "puts Simple Wiktionary's senses before Wiktionary's, less those that repeat one",
    () =>
      Effect.gen(function* () {
        const { rows } = yield* imported(true);
        assert.deepStrictEqual(rows, [
          {
            word: "reveal VERB",
            glosses: ["If you reveal something, you show it."],
            examples: ["He revealed his plan."],
            pages: ["reveal", "https://simple.wiktionary.org/wiki/reveal"],
          },
          {
            word: "reveal VERB",
            glosses: ["(theology) To communicate a divine truth."],
            examples: [],
            pages: ["reveal", "https://simple.wiktionary.org/wiki/reveal"],
          },
          {
            word: "reveal NOUN",
            glosses: ["The outer side of a window or door frame."],
            examples: [],
            pages: ["reveal"],
          },
          {
            word: "of ADP",
            glosses: ["Of shows what something belongs to."],
            examples: [],
            pages: ["of", "https://simple.wiktionary.org/wiki/of"],
          },
          {
            word: "of ADP",
            glosses: ["Expressing distance or motion."],
            examples: [],
            pages: ["of", "https://simple.wiktionary.org/wiki/of"],
          },
          {
            word: "center NOUN",
            glosses: ["The middle of a circle."],
            examples: [],
            pages: ["center"],
          },
          {
            word: "ken NOUN",
            glosses: ["Knowledge, perception, or sight."],
            examples: ["beyond my ken"],
            pages: ["ken"],
          },
        ]);
      }),
  );

  it.effect("keeps Wiktionary's own without the supplement", () =>
    Effect.gen(function* () {
      const { rows } = yield* imported(false);
      assert.deepStrictEqual(
        rows.map((row) => row.word),
        [
          "reveal NOUN",
          "reveal VERB",
          "reveal VERB",
          "of ADP",
          "center NOUN",
          "ken NOUN",
        ],
      );
    }),
  );

  it.effect("reads another country's spelling as the word it spells", () =>
    Effect.gen(function* () {
      const { centre } = yield* imported(true);
      assert.deepStrictEqual(centre, ["center"]);
    }),
  );

  it.effect(
    "keeps one British and one American pronunciation, and the first recording",
    () =>
      Effect.gen(function* () {
        const { sounds } = yield* imported(true);
        assert.deepStrictEqual(sounds, [
          "/ɹɪˈviːl/",
          "/ɹɪˈvil/",
          `${commons}/a/aa/a.ogg`,
          `${commons}/a/aa/a.mp3`,
        ]);
      }),
  );
});
