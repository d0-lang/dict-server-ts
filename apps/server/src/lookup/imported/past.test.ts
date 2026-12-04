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
  it.effect("labels a Polish reflexive verb's past forms too", () =>
    Effect.gen(function* () {
      const [lubiła, lubię] = yield* grammarOf(
        "pl",
        {
          lang: "Polish",
          word: "lubić",
          pos: "verb",
          senses: [
            { glosses: ["to like"], raw_glosses: ["to like"] },
            {
              glosses: ["to like each other"],
              raw_glosses: ["(reflexive with się) to like each other"],
            },
          ],
          forms: [
            cell("l", "inflection-template"),
            cell("lubić", "infinitive"),
            cell("lubię", "first-person", "present", "singular"),
            cell("lubiła", "feminine", "past", "singular", "third-person"),
          ],
        },
        ["lubiła", "lubię"],
      );
      // `lubić` and `lubić się` alike.
      assert.deepStrictEqual(lubiła, ["=past", "=past"]);
      assert.deepStrictEqual(lubię, [null, null]);
    }),
  );
  it.effect(
    "labels a Spanish verb's past, future, conditional and past participle, not a form that is present too",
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
        assert.deepStrictEqual(hablé, ["=past"]);
        assert.deepStrictEqual(hablaba, ["=past"]);
        assert.deepStrictEqual(hablaré, ["=future"]);
        assert.deepStrictEqual(hablaría, ["=conditional"]);
        assert.deepStrictEqual(hablado, ["=past participle"]);
        // Present and preterite alike.
        assert.deepStrictEqual(hablamos, [null]);
        // The subjunctive's tenses aren't labelled.
        assert.deepStrictEqual(hablara, [null]);
      }),
  );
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
