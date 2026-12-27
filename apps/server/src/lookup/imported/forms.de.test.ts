import { assert, describe, it } from "@effect/vitest";
import { Effect } from "effect";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDictionary } from "@dict/core/DictionaryDb";
import { readLanguage } from "@dict/core/language";
import { importWiktextract } from "@dict/importer/Importer";
import { formLabels } from "../headword.ts";

const tempDir = Effect.acquireRelease(
  Effect.promise(() => mkdtemp(join(tmpdir(), "dict-import-"))),
  (dir) => Effect.promise(() => rm(dir, { recursive: true, force: true })),
);

const cell = (form: string, ...tags: ReadonlyArray<string>) => ({
  form,
  tags,
  source: "declension",
});

describe("importWiktextract", () => {
  it.effect(
    "labels a German noun's plural forms, and one that is singular too as either",
    () =>
      Effect.gen(function* () {
        const dir = yield* tempDir;
        const input = join(dir, "de.jsonl");
        const out = join(dir, "de_en.sqlite");
        const line = (entry: object) =>
          JSON.stringify({ lang: "German", lang_code: "de", ...entry });
        yield* Effect.promise(() =>
          writeFile(
            input,
            [
              line({
                word: "Kind",
                pos: "noun",
                senses: [{ glosses: ["child"] }],
                forms: [
                  { form: "Kinder", tags: ["plural"] },
                  cell("de-ndecl", "inflection-template"),
                  cell("Kind", "nominative", "singular"),
                  cell("Kinder", "definite", "nominative", "plural"),
                  cell("Kindes", "genitive", "singular"),
                  cell("Kinder", "definite", "genitive", "plural"),
                  cell("Kind", "dative", "singular"),
                  cell("Kindern", "dative", "definite", "plural"),
                ],
              }),
              line({
                word: "Freund",
                pos: "noun",
                senses: [{ glosses: ["friend"] }],
                forms: [
                  cell("de-ndecl", "inflection-template"),
                  cell("Freund", "nominative", "singular"),
                  cell("Freunde", "definite", "nominative", "plural"),
                  // The old dative, beside Freund: Freunde is still plural.
                  cell("Freund", "dative", "singular"),
                  cell("Freunde", "dative", "singular"),
                  cell("Freunden", "dative", "definite", "plural"),
                ],
              }),
              line({
                word: "Mensch",
                pos: "noun",
                senses: [{ glosses: ["human"] }],
                forms: [
                  cell("de-ndecl", "inflection-template"),
                  cell("Mensch", "nominative", "singular"),
                  cell("Menschen", "definite", "nominative", "plural"),
                  cell("Menschen", "genitive", "singular"),
                ],
              }),
              line({
                word: "Lehrer",
                pos: "noun",
                senses: [{ glosses: ["teacher"] }],
                forms: [
                  cell("de-ndecl", "inflection-template"),
                  cell("Lehrer", "nominative", "singular"),
                  cell("Lehrer", "nominative", "plural"),
                  cell("Lehrers", "genitive", "singular"),
                  cell("Lehrern", "dative", "plural"),
                ],
              }),
              line({
                word: "erinnern",
                pos: "verb",
                senses: [{ glosses: ["to remind"] }],
                forms: [
                  cell("de-conj", "inflection-template"),
                  ...["erinnere", "erinnre"].flatMap((form) => [
                    cell(form, "first-person", "present", "singular"),
                    cell(form, "imperative", "second-person", "singular"),
                  ]),
                ],
              }),
              line({
                word: "kommen",
                pos: "verb",
                senses: [{ glosses: ["to come"] }],
                forms: [
                  cell("de-conj", "inflection-template"),
                  cell("komm", "imperative", "second-person", "singular"),
                ],
              }),
              line({
                word: "abholen",
                pos: "verb",
                senses: [{ glosses: ["to fetch"] }],
                forms: [
                  cell("de-conj", "inflection-template"),
                  cell("abzuholen", "infinitive", "infinitive-zu"),
                ],
              }),
              line({
                word: "wichtig",
                pos: "adj",
                senses: [{ glosses: ["important"] }],
                forms: [
                  cell("de-adecl", "inflection-template"),
                  cell("wichtigste", "feminine", "singular", "superlative"),
                ],
              }),
            ].join("\n") + "\n",
          ),
        );
        yield* importWiktextract({
          grammar: [],
          constructions: [],
          lang: "de",
          input,
          out,
        });
        const db = yield* openDictionary(out);
        const grammar = (form: string) =>
          db.$client
            .query<{ grammar: string | null }, [string]>(
              "SELECT grammar FROM forms WHERE form = ?",
            )
            .all(form.toLowerCase())
            .map((row) => row.grammar);
        assert.deepStrictEqual(grammar("Kinder"), ["=plural"]);
        assert.deepStrictEqual(grammar("Kindern"), ["=plural"]);
        assert.deepStrictEqual(grammar("Kindes"), [null]);
        assert.deepStrictEqual(grammar("Lehrern"), ["=plural"]);
        assert.deepStrictEqual(grammar("Freunde"), ["=plural"]);
        // The weak noun's singular too.
        assert.deepStrictEqual(grammar("Menschen"), ["=or plural"]);
        // `Lehrer` is the lemma, and singular too.
        assert.deepStrictEqual(grammar("Lehrer"), ["=or plural"]);
        // `erinnere` is "I remind" too, though its cells have two spellings.
        assert.deepStrictEqual(grammar("erinnere"), [null]);
        assert.deepStrictEqual(grammar("komm"), ["=command"]);
        assert.deepStrictEqual(grammar("abzuholen"), ["=to-infinitive"]);
        assert.deepStrictEqual(grammar("wichtigste"), ["=superlative"]);
        const german = readLanguage("de");
        assert.deepStrictEqual(formLabels(german, "=plural"), ["plural"]);
      }),
  );
});
