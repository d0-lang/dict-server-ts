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
  source: "conjugation",
});

/** `forms.grammar` of each of `forms`, after importing `entry` as `lang`. */
const grammarOf = (lang: string, entry: object, forms: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    const dir = yield* tempDir;
    const input = join(dir, `${lang}.jsonl`);
    const out = join(dir, `${lang}_en.sqlite`);
    yield* Effect.promise(() =>
      writeFile(input, JSON.stringify({ lang_code: lang, ...entry }) + "\n"),
    );
    yield* importWiktextract({
      grammar: [],
      constructions: [],
      lang,
      input,
      out,
    });
    const db = yield* openDictionary(out);
    return forms.map((form) =>
      db.$client
        .query<{ grammar: string | null }, [string]>(
          "SELECT grammar FROM forms WHERE form = ?",
        )
        .all(form)
        .map((row) => row.grammar),
    );
  });

describe("importWiktextract", () => {
  it.effect(
    "labels an Italian verb's unmarked spellings, not a form that is a subjunctive too",
    () =>
      Effect.gen(function* () {
        const [dicevo, direi, direbbe, diceste] = yield* grammarOf(
          "it",
          {
            lang: "Italian",
            word: "dire",
            pos: "verb",
            senses: [{ glosses: ["to say"] }],
            forms: [
              cell("it-conj", "inflection-template"),
              cell("dire", "infinitive"),
              cell("dìco", "first-person", "indicative", "present", "singular"),
              cell(
                "dicévo",
                "first-person",
                "imperfect",
                "indicative",
                "singular",
              ),
              cell("dirèi", "conditional", "first-person", "singular"),
              cell("dirèbbe", "conditional", "singular", "third-person"),
              cell("dirébbe", "conditional", "singular", "third-person"),
              cell(
                "dicéste",
                "historic",
                "indicative",
                "past",
                "plural",
                "second-person",
              ),
              cell(
                "dicéste",
                "imperfect",
                "plural",
                "second-person",
                "subjunctive",
              ),
            ],
          },
          ["dicevo", "direi", "direbbe", "diceste"],
        );
        assert.deepStrictEqual(dicevo, ["=past"]);
        assert.deepStrictEqual(direi, ["=conditional"]);
        // Two marks, one spelling.
        assert.deepStrictEqual(direbbe, ["=conditional"]);
        // Past historic and imperfect subjunctive alike.
        assert.deepStrictEqual(diceste, [null]);
      }),
  );
});
