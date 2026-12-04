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
    "labels a Polish verb's past forms, not its present, future or conditional",
    () =>
      Effect.gen(function* () {
        const [byłam, byli, jestem, będę, byłbym, będący] = yield* grammarOf(
          "pl",
          {
            lang: "Polish",
            word: "być",
            pos: "verb",
            senses: [{ glosses: ["to be"] }],
            forms: [
              cell("l", "inflection-template"),
              cell("być", "infinitive"),
              cell("jestem", "first-person", "present", "singular"),
              cell("byłam", "feminine", "first-person", "past", "singular"),
              cell("byli", "past", "plural", "third-person", "virile"),
              cell("będę", "first-person", "future", "singular"),
              cell(
                "byłbym",
                "conditional",
                "first-person",
                "masculine",
                "singular",
              ),
              cell("będący", "active", "adjectival", "masculine", "participle"),
            ],
          },
          ["byłam", "byli", "jestem", "będę", "byłbym", "będący"],
        );
        assert.deepStrictEqual(byłam, ["=past"]);
        assert.deepStrictEqual(byli, ["=past"]);
        assert.deepStrictEqual(jestem, [null]);
        assert.deepStrictEqual(będę, [null]);
        assert.deepStrictEqual(byłbym, [null]);
        assert.deepStrictEqual(będący, [null]);
      }),
  );

  it.effect(
    "labels a Russian verb's past forms, not its participles, tagged past too",
    () =>
      Effect.gen(function* () {
        const [сделал, сделанный, сделав] = yield* grammarOf(
          "ru",
          {
            lang: "Russian",
            word: "сде́лать",
            pos: "verb",
            senses: [{ glosses: ["to do"] }],
            forms: [
              cell("ru-conj", "inflection-template"),
              cell("сде́лать", "infinitive"),
              cell("сде́лал", "masculine", "past", "singular"),
              cell("сде́ланный", "participle", "passive", "past"),
              cell("сде́лав", "adverbial", "participle", "past"),
            ],
          },
          ["сделал", "сделанный", "сделав"],
        );
        assert.deepStrictEqual(сделал, ["=past"]);
        assert.deepStrictEqual(сделанный, [null]);
        assert.deepStrictEqual(сделав, [null]);
      }),
  );
});
