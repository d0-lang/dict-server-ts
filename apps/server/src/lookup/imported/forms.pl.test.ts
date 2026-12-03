import { assert, describe, it } from "@effect/vitest";
import { Effect } from "effect";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDictionary } from "@dict/core/DictionaryDb";
import { importWiktextract } from "@dict/importer/Importer";

const tempDir = Effect.acquireRelease(
  Effect.promise(() => mkdtemp(join(tmpdir(), "dict-import-"))),
  (dir) => Effect.promise(() => rm(dir, { recursive: true, force: true })),
);

const cell = (form: string, ...tags: ReadonlyArray<string>) => ({
  form,
  tags,
  source: "declension",
});

const template = (name: string) => cell(name, "inflection-template");

describe("importWiktextract", () => {
  it.effect(
    "stores the case and number of Polish table forms: a vocative only where it isn't the nominative, none from the Middle Polish table",
    () =>
      Effect.gen(function* () {
        const dir = yield* tempDir;
        const input = join(dir, "pl.jsonl");
        const out = join(dir, "pl_en.sqlite");
        const line = (entry: object) =>
          JSON.stringify({ lang: "Polish", lang_code: "pl", ...entry });
        yield* Effect.promise(() =>
          writeFile(
            input,
            [
              line({
                word: "kobieta",
                pos: "noun",
                tags: ["feminine"],
                senses: [{ glosses: ["woman"] }],
                forms: [
                  template("pl-decl-noun-f"),
                  cell("kobieta", "nominative", "singular"),
                  cell("kobiety", "nominative", "plural"),
                  cell("kobiety", "genitive", "singular"),
                  cell("kobietę", "accusative", "singular"),
                  cell("kobiety", "accusative", "plural"),
                  cell("kobieto", "singular", "vocative"),
                  cell("kobiety", "plural", "vocative"),
                  // Middle Polish: its rows are forms, but say nothing.
                  template("pl-mid-decl-noun"),
                  cell("kobieta", "nominative", "singular"),
                  cell("kobietę", "genitive", "singular"),
                ],
              }),
              line({
                word: "okno",
                pos: "noun",
                tags: ["neuter"],
                senses: [{ glosses: ["window"] }],
                forms: [
                  template("pl-decl-noun-n"),
                  cell("okno", "nominative", "singular"),
                  cell("okno", "accusative", "singular"),
                  cell("okno", "singular", "vocative"),
                  cell("oknie", "locative", "singular"),
                ],
              }),
            ].join("\n") + "\n",
          ),
        );
        yield* importWiktextract({
          grammar: [],
          constructions: [],
          lang: "pl",
          input,
          out,
        });
        const db = yield* openDictionary(out);
        const grammar = (form: string) =>
          db.$client
            .query<{ grammar: string | null }, [string]>(
              "SELECT grammar FROM forms WHERE form = ?",
            )
            .all(form)
            .map((row) => row.grammar);
        assert.deepStrictEqual(grammar("kobiety"), ["nom pl, gen sg, acc pl"]);
        assert.deepStrictEqual(grammar("kobieto"), ["voc sg"]);
        assert.deepStrictEqual(grammar("kobietę"), ["acc sg"]);
        assert.deepStrictEqual(grammar("okno"), ["nom sg, acc sg"]);
        assert.deepStrictEqual(grammar("oknie"), ["loc sg"]);
      }),
  );
});
