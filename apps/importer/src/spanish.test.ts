import { assert, describe, it } from "@effect/vitest";
import { Database } from "bun:sqlite";
import { Effect } from "effect";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importWiktextract } from "./Importer.ts";

const combined = (form: string, ...tags: Array<string>) => ({
  form,
  tags: ["accusative", "combined-form", ...tags],
  source: "conjugation",
});

/** Trimmed Spanish lines, as the dump writes them. */
const LINES = [
  {
    word: "levantar",
    pos: "verb",
    forms: [
      {
        form: "levanto",
        tags: ["first-person", "indicative", "present", "singular"],
        source: "conjugation",
      },
      combined(
        "levántate",
        "imperative",
        "object-second-person",
        "object-singular",
        "second-person",
        "singular",
      ),
      combined(
        "levántame",
        "imperative",
        "object-first-person",
        "object-singular",
        "second-person",
        "singular",
      ),
    ],
    senses: [
      { glosses: ["to lift"] },
      {
        glosses: ["to get up"],
        raw_glosses: ["(reflexive) to get up"],
        tags: ["reflexive"],
      },
    ],
  },
  // Wiktionary's own pages for the forms with a pronoun, which only link.
  {
    word: "levántate",
    pos: "verb",
    senses: [
      {
        glosses: [
          "second-person singular imperative of levantar combined with te",
        ],
        form_of: [{ word: "levantar" }],
        tags: ["form-of", "imperative", "second-person", "singular"],
      },
    ],
  },
  {
    word: "levántame",
    pos: "verb",
    senses: [
      {
        glosses: [
          "second-person singular imperative of levantar combined with me",
        ],
        form_of: [{ word: "levantar" }],
        tags: ["form-of", "imperative", "second-person", "singular"],
      },
    ],
  },
].map((line) => JSON.stringify({ lang_code: "es", ...line }));

const imported = Effect.acquireRelease(
  Effect.promise(() => mkdtemp(join(tmpdir(), "dict-es-"))),
  (dir) => Effect.promise(() => rm(dir, { recursive: true, force: true })),
).pipe(
  Effect.flatMap((dir) =>
    Effect.gen(function* () {
      const input = join(dir, "es.jsonl");
      const out = join(dir, "es.sqlite");
      yield* Effect.promise(() => writeFile(input, LINES.join("\n") + "\n"));
      yield* importWiktextract({ lang: "es", input, out });
      return new Database(out, { readonly: true });
    }),
  ),
);

const lemmasOf = (db: Database, form: string) =>
  db
    .query<{ lemma: string }, [string]>(
      `SELECT e.lemma FROM forms f JOIN entries e ON e.id = f.entry_id
       WHERE f.form = ? ORDER BY e.id`,
    )
    .all(form)
    .map((row) => row.lemma);

describe("Spanish import of a verb with reflexive senses", () => {
  it.effect(
    "gives the reflexive its forms with the pronoun, the page linking one to the verb aside",
    () =>
      Effect.gen(function* () {
        const db = yield* imported;
        assert.deepStrictEqual(lemmasOf(db, "levántate"), ["levantarse"]);
        assert.deepStrictEqual(lemmasOf(db, "me levanto"), ["levantarse"]);
        // the plain verb keeps its own: "lift me"
        assert.include(lemmasOf(db, "levántame"), "levantar");
        assert.deepStrictEqual(lemmasOf(db, "levanto"), [
          "levantar",
          "levantarse",
        ]);
      }).pipe(Effect.scoped),
  );
});
