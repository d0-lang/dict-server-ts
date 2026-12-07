import { assert, describe, it } from "@effect/vitest";
import { Database } from "bun:sqlite";
import { Effect } from "effect";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importWiktextract } from "./Importer.ts";

/** Trimmed German lines, as the dump writes them. */
const LINES = [
  {
    word: "Wehr",
    pos: "noun",
    etymology_number: 1,
    senses: [
      {
        glosses: ["defence"],
        raw_glosses: ["(archaic) defence"],
        tags: ["archaic", "feminine"],
      },
      {
        glosses: ["ellipsis of Feuerwehr"],
        tags: ["abbreviation", "alt-of", "ellipsis", "feminine"],
        alt_of: [{ word: "Feuerwehr" }],
      },
    ],
  },
  {
    word: "Wehr",
    pos: "noun",
    etymology_number: 2,
    senses: [{ glosses: ["weir"], tags: ["neuter"] }],
  },
  {
    word: "Feuerwehr",
    pos: "noun",
    senses: [{ glosses: ["fire brigade"], tags: ["feminine"] }],
  },
  {
    word: "Fisch",
    pos: "noun",
    senses: [
      { glosses: ["fish"], tags: ["masculine"] },
      {
        glosses: ["any animal living in water"],
        raw_glosses: ["(archaic) any animal living in water"],
        tags: ["archaic", "masculine"],
      },
    ],
  },
  {
    word: "Klausur",
    pos: "noun",
    senses: [
      { glosses: ["seclusion"], tags: ["feminine"] },
      {
        glosses: ["short for Klausurarbeit: a written exam"],
        tags: ["abbreviation", "alt-of", "feminine"],
        alt_of: [{ word: "Klausurarbeit", extra: "a written exam" }],
      },
    ],
  },
  {
    word: "Kita",
    pos: "noun",
    senses: [
      {
        glosses: ["short for Kindertagesstätte: daycare centre"],
        tags: ["abbreviation", "alt-of", "feminine"],
        alt_of: [{ word: "Kindertagesstätte" }],
      },
    ],
  },
  {
    word: "Kindertagesstätte",
    pos: "noun",
    senses: [{ glosses: ["daycare centre"], tags: ["feminine"] }],
  },
].map((line) => JSON.stringify({ lang_code: "de", ...line }));

const imported = Effect.acquireRelease(
  Effect.promise(() => mkdtemp(join(tmpdir(), "dict-de-"))),
  (dir) => Effect.promise(() => rm(dir, { recursive: true, force: true })),
).pipe(
  Effect.flatMap((dir) =>
    Effect.gen(function* () {
      const input = join(dir, "de.jsonl");
      const out = join(dir, "de.sqlite");
      yield* Effect.promise(() => writeFile(input, LINES.join("\n") + "\n"));
      yield* importWiktextract({ lang: "de", input, out });
      return new Database(out, { readonly: true });
    }),
  ),
);

const glossesOf = (db: Database, table: string, lemma: string) =>
  db
    .query<{ glosses: string }, [string]>(
      `SELECT t.glosses FROM ${table} t JOIN entries e ON e.id = t.entry_id
       WHERE e.lemma = ? ORDER BY e.id, t.idx`,
    )
    .all(lemma)
    .map((row) => (JSON.parse(row.glosses) as Array<string>).join("; "));

describe("German import", () => {
  it.effect(
    "keeps a word's out-of-use senses apart, for compounds' parts",
    () =>
      Effect.gen(function* () {
        const db = yield* imported;
        assert.deepStrictEqual(glossesOf(db, "senses", "Fisch"), ["fish"]);
        assert.deepStrictEqual(glossesOf(db, "old_senses", "Fisch"), [
          "any animal living in water",
        ]);
        // An old sense on a line of its own goes on the word's living entry.
        assert.deepStrictEqual(glossesOf(db, "old_senses", "Wehr"), [
          "defence",
        ]);
        assert.notInclude(glossesOf(db, "senses", "Wehr"), "defence");
      }).pipe(Effect.scoped),
  );

  it.effect(
    "keeps a short form's meaning when the long form has no entry",
    () =>
      Effect.gen(function* () {
        const db = yield* imported;
        assert.deepStrictEqual(glossesOf(db, "senses", "Klausur"), [
          "seclusion",
          "short for Klausurarbeit: a written exam",
        ]);
        // The long form has an entry: the link reads it, as before.
        assert.deepStrictEqual(glossesOf(db, "senses", "Kita"), []);
      }).pipe(Effect.scoped),
  );
});
