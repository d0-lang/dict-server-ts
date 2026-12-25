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
    "labels who does a Spanish verb's forms, and its past, future, conditional and past participle",
    () =>
      Effect.gen(function* () {
        const [hablé, hablaba, hablaré, hablaría, hablado, hablamos, hablara] =
          yield* grammarOf(
            "es",
            {
              lang: "Spanish",
              word: "hablar",
              pos: "verb",
              senses: [{ glosses: ["to speak"] }],
              forms: [
                cell("es-conj", "inflection-template"),
                cell("hablar", "infinitive"),
                cell(
                  "hablo",
                  "first-person",
                  "indicative",
                  "present",
                  "singular",
                ),
                cell(
                  "hablamos",
                  "first-person",
                  "indicative",
                  "plural",
                  "present",
                ),
                cell(
                  "hablé",
                  "first-person",
                  "indicative",
                  "preterite",
                  "singular",
                ),
                cell(
                  "hablamos",
                  "first-person",
                  "indicative",
                  "plural",
                  "preterite",
                ),
                cell(
                  "hablaba",
                  "first-person",
                  "imperfect",
                  "indicative",
                  "singular",
                ),
                cell(
                  "hablara",
                  "first-person",
                  "imperfect",
                  "singular",
                  "subjunctive",
                ),
                cell(
                  "hablaré",
                  "first-person",
                  "future",
                  "indicative",
                  "singular",
                ),
                cell(
                  "hablaría",
                  "conditional",
                  "first-person",
                  "indicative",
                  "singular",
                ),
                cell("hablado", "participle", "past"),
              ],
            },
            [
              "hablé",
              "hablaba",
              "hablaré",
              "hablaría",
              "hablado",
              "hablamos",
              "hablara",
            ],
          );
        assert.deepStrictEqual(hablé, ["=1st person, =past"]);
        assert.deepStrictEqual(hablaba, ["=1st person, =past"]);
        assert.deepStrictEqual(hablaré, ["=1st person, =future"]);
        assert.deepStrictEqual(hablaría, ["=1st person, =conditional"]);
        assert.deepStrictEqual(hablado, ["=past participle"]);
        // Present and preterite alike.
        assert.deepStrictEqual(hablamos, ["=1st person plural"]);
        // The subjunctive's tenses aren't labelled.
        assert.deepStrictEqual(hablara, ["=1st person"]);
      }),
  );
});
