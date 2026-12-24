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

/** `forms.grammar` of each of `forms`, after importing `entries` as `lang`. */
const grammarOf = (
  lang: string,
  entries: object | ReadonlyArray<object>,
  forms: ReadonlyArray<string>,
) =>
  Effect.gen(function* () {
    const dir = yield* tempDir;
    const input = join(dir, `${lang}.jsonl`);
    const out = join(dir, `${lang}_en.sqlite`);
    yield* Effect.promise(() =>
      writeFile(
        input,
        [entries]
          .flat()
          .map((entry) => JSON.stringify({ lang_code: lang, ...entry }) + "\n")
          .join(""),
      ),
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
        assert.deepStrictEqual(dicevo, ["=1st person, =past"]);
        assert.deepStrictEqual(direi, ["=1st person, =conditional"]);
        // Two marks, one spelling.
        assert.deepStrictEqual(direbbe, ["=3rd person, =conditional"]);
        // Past historic and imperfect subjunctive alike: no tense.
        assert.deepStrictEqual(diceste, ["=2nd person plural"]);
      }),
  );

  it.effect(
    "counts an Italian subjunctive only for a form that is nothing else",
    () =>
      Effect.gen(function* () {
        const [parli, parlino, guarda] = yield* grammarOf(
          "it",
          {
            lang: "Italian",
            word: "parlare",
            pos: "verb",
            senses: [{ glosses: ["to speak"] }],
            forms: [
              cell("it-conj", "inflection-template"),
              cell(
                "pàrli",
                "indicative",
                "present",
                "second-person",
                "singular",
              ),
              cell(
                "pàrli",
                "first-person",
                "present",
                "singular",
                "subjunctive",
              ),
              cell("pàrli", "formal", "imperative", "singular", "third-person"),
              cell(
                "pàrlino",
                "plural",
                "present",
                "subjunctive",
                "third-person",
              ),
              cell(
                "guàrda",
                "indicative",
                "present",
                "singular",
                "third-person",
              ),
              cell("guàrda", "imperative", "second-person", "singular"),
            ],
          },
          ["parli", "parlino", "guarda"],
        );
        assert.deepStrictEqual(parli, ["=2nd person"]);
        assert.deepStrictEqual(parlino, ["=3rd person plural"]);
        assert.deepStrictEqual(guarda, ["=3rd person, =or command"]);
      }),
  );

  it.effect("labels an Italian noun's plural from its headword line", () =>
    Effect.gen(function* () {
      const [vicoletti] = yield* grammarOf(
        "it",
        {
          lang: "Italian",
          word: "vicoletto",
          pos: "noun",
          senses: [{ glosses: ["alley"] }],
          forms: [{ form: "vicoletti", tags: ["plural"] }],
        },
        ["vicoletti"],
      );
      assert.deepStrictEqual(vicoletti, ["=plural"]);
    }),
  );

  it.effect(
    "makes an Italian verb with a pronoun written on a form of the verb",
    () =>
      Effect.gen(function* () {
        const page = (word: string, gloss: string) => ({
          lang: "Italian",
          word,
          pos: "verb",
          senses: [{ glosses: [gloss] }],
        });
        const [usarlo, usandolo, dimmi] = yield* grammarOf(
          "it",
          [
            page("usare", "to use"),
            page("dire", "to say"),
            page("usarlo", "compound of the infinitive usare with lo"),
            page(
              "usandolo",
              "compound of usando, the gerund of usare, with lo",
            ),
            page(
              "dimmi",
              "compound of di', the second-person singular imperative form of dire, with mi",
            ),
          ],
          ["usarlo", "usandolo", "dimmi"],
        );
        assert.deepStrictEqual(usarlo, [null]);
        assert.deepStrictEqual(usandolo, ["=-ing"]);
        assert.deepStrictEqual(dimmi, ["=command"]);
      }),
  );
});
