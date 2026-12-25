import { assert, describe, it } from "@effect/vitest";
import { Effect } from "effect";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDictionary } from "@dict/core/DictionaryDb";
import { findEntriesByForm } from "../common/entries.ts";
import { importWiktextract } from "@dict/importer/Importer";

const tempDir = Effect.acquireRelease(
  Effect.promise(() => mkdtemp(join(tmpdir(), "dict-import-"))),
  (dir) => Effect.promise(() => rm(dir, { recursive: true, force: true })),
);

const lemmas = (db: Parameters<typeof findEntriesByForm>[0], word: string) =>
  findEntriesByForm(db, word).map((e) => `${e.lemma}/${e.pos}`);

/** A cell of a verb's conjugation table. */
const conjugated = (form: string, ...tags: ReadonlyArray<string>) => ({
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
    "indexes Russian forms without stress, with е for ё, abbreviations without spaces, and without misparsed tables",
    () =>
      Effect.gen(function* () {
        const dir = yield* tempDir;
        const input = join(dir, "ru.jsonl");
        const out = join(dir, "ru_en.sqlite");
        const line = (entry: object) =>
          JSON.stringify({ lang: "Russian", lang_code: "ru", ...entry });
        yield* Effect.promise(() =>
          writeFile(
            input,
            [
              line({
                word: "собака",
                pos: "noun",
                senses: [{ glosses: ["dog"] }],
                forms: [
                  {
                    form: "соба́ки",
                    tags: ["genitive", "singular"],
                    source: "declension",
                  },
                ],
              }),
              line({
                word: "ёлка",
                pos: "noun",
                senses: [{ glosses: ["fir tree"] }],
                forms: [
                  {
                    form: "ёлки",
                    tags: ["genitive", "singular"],
                    source: "declension",
                  },
                ],
              }),
              line({
                word: "ж. д.",
                pos: "noun",
                senses: [{ glosses: ["railway"] }],
              }),
              line({
                word: "азбука Брайля",
                pos: "name",
                senses: [{ glosses: ["Braille"] }],
                forms: [
                  {
                    form: "В",
                    tags: ["error-unrecognized-form"],
                    source: "declension",
                  },
                ],
              }),
            ].join("\n") + "\n",
          ),
        );
        const stats = yield* importWiktextract({
          grammar: [],
          constructions: [],
          lang: "ru",
          input,
          out,
        });
        assert.strictEqual(stats.letterVariants, 2); // елка, елки
        assert.strictEqual(stats.unspacedAbbreviations, 1); // ж.д.

        const db = yield* openDictionary(out);
        assert.deepStrictEqual(lemmas(db, "собаки"), ["собака/NOUN"]);
        assert.deepStrictEqual(lemmas(db, "елки"), ["ёлка/NOUN"]);
        assert.deepStrictEqual(lemmas(db, "ёлки"), ["ёлка/NOUN"]);
        assert.deepStrictEqual(lemmas(db, "в"), []);
        // Unspaced, as texts write it, and without its period, as tokenizers send it.
        assert.deepStrictEqual(lemmas(db, "ж.д."), ["ж. д./NOUN"]);
        assert.deepStrictEqual(lemmas(db, "ж.д"), ["ж. д./NOUN"]);
      }),
  );

  it.effect(
    "stores the case and number of a noun's table forms, and what the grammar file says a word is",
    () =>
      Effect.gen(function* () {
        const dir = yield* tempDir;
        const input = join(dir, "ru.jsonl");
        const out = join(dir, "ru_en.sqlite");
        const line = (entry: object) =>
          JSON.stringify({ lang: "Russian", lang_code: "ru", ...entry });
        const cell = (form: string, ...tags: ReadonlyArray<string>) => ({
          form,
          tags,
          source: "declension",
        });
        yield* Effect.promise(() =>
          writeFile(
            input,
            [
              line({
                word: "мама",
                pos: "noun",
                tags: ["animate", "feminine"],
                senses: [{ glosses: ["mom"] }],
                forms: [
                  // The headword line's case, without a number.
                  { form: "ма́мы", tags: ["genitive"] },
                  cell("ма́ма", "nominative", "singular"),
                  cell("ма́мы", "genitive", "singular"),
                  cell("ма́мы", "nominative", "plural"),
                  cell("ма́ме", "dative", "singular"),
                  cell("ма́ме", "prepositional", "singular"),
                  cell("ма́м", "accusative", "animate", "plural"),
                  cell("ма́мы", "accusative", "inanimate", "plural"),
                ],
              }),
              line({
                word: "ёлка",
                pos: "noun",
                senses: [{ glosses: ["fir tree"] }],
                forms: [cell("ёлке", "dative", "singular")],
              }),
              line({
                word: "жена",
                pos: "noun",
                tags: ["animate", "feminine"],
                senses: [{ glosses: ["wife"] }],
                forms: [
                  cell("жены́", "genitive", "singular"),
                  cell("жёны", "nominative", "plural"),
                  // A row Wiktionary couldn't read gives no grammar.
                  cell(
                    "жене́",
                    "instrumental",
                    "plural",
                    "error-unrecognized-form",
                  ),
                  cell("жене́", "dative", "singular"),
                  // Two ё spellings (made up) with the plain spelling `жене`.
                  cell("жёне", "locative", "singular"),
                  cell("женё", "prepositional", "singular"),
                ],
              }),
              line({
                word: "робот",
                pos: "noun",
                tags: ["animate", "inanimate", "masculine"],
                senses: [{ glosses: ["robot"] }],
                forms: [
                  cell("робо́та", "accusative", "animate", "singular"),
                  cell("робо́т", "accusative", "inanimate", "singular"),
                ],
              }),
              // A form-of line that already gives `нее` a row.
              line({
                word: "нее",
                pos: "pron",
                senses: [
                  {
                    glosses: ["alternative spelling of неё"],
                    alt_of: [{ word: "неё" }],
                    tags: ["alt-of"],
                  },
                ],
              }),
              line({
                word: "читать",
                pos: "verb",
                senses: [{ glosses: ["to read"] }],
                forms: [cell("чита́ю", "first-person", "singular", "present")],
              }),
            ].join("\n") + "\n",
          ),
        );
        yield* importWiktextract({
          grammar: [
            {
              lemma: "него́",
              pos: "PRON",
              senses: ["him"],
              readings: [
                { of: "он", case: "gen", tags: ["after-prep"] },
                { of: "он", case: "acc", tags: ["after-prep"] },
              ],
            },
            {
              lemma: "неё",
              pos: "PRON",
              senses: ["her"],
              readings: [
                { of: "она", case: "gen", tags: ["after-prep"] },
                { of: "она", case: "acc", tags: ["after-prep"] },
              ],
            },
          ],
          lang: "ru",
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
        assert.deepStrictEqual(grammar("мама"), ["nom sg"]);
        // Animate: its accusative plural is `мам`, not `мамы`.
        assert.deepStrictEqual(grammar("мамы"), ["gen sg, nom plural"]);
        assert.deepStrictEqual(grammar("мам"), ["acc plural"]);
        assert.deepStrictEqual(grammar("маме"), ["dat sg, prep sg"]);
        // The е spelling of a form keeps its grammar.
        assert.deepStrictEqual(grammar("ёлке"), ["dat sg"]);
        assert.deepStrictEqual(grammar("елке"), ["dat sg"]);
        // Written without ё, `жены` is both.
        assert.deepStrictEqual(grammar("жены"), ["gen sg, nom plural"]);
        // Both ё spellings' readings join its own.
        assert.deepStrictEqual(
          grammar("жене").map((g) => g?.split(", ").sort()),
          [["dat sg", "loc sg", "prep sg"]],
        );
        // Animate and inanimate: both accusatives.
        assert.deepStrictEqual(grammar("робота"), ["acc sg"]);
        assert.deepStrictEqual(grammar("робот"), ["acc sg"]);
        assert.deepStrictEqual(grammar("читаю"), ["=1st person"]);
        assert.deepStrictEqual(grammar("нее"), [
          "она:gen after-prep, она:acc after-prep",
        ]);
        assert.deepStrictEqual(grammar("него"), [
          "он:gen after-prep, он:acc after-prep",
        ]);
      }),
  );
  it.effect(
    "labels a Russian verb's past forms, and its participles, tagged past too, as such",
    () =>
      Effect.gen(function* () {
        const [сделать, сделал, сделанный, сделав] = yield* grammarOf(
          "ru",
          {
            lang: "Russian",
            word: "сде́лать",
            pos: "verb",
            senses: [{ glosses: ["to do"] }],
            forms: [
              conjugated("ru-conj", "inflection-template"),
              conjugated("сде́лать", "infinitive"),
              conjugated("сде́лал", "masculine", "past", "singular"),
              conjugated("сде́ланный", "participle", "passive", "past"),
              conjugated("сде́лав", "adverbial", "participle", "past"),
            ],
          },
          ["сделать", "сделал", "сделанный", "сделав"],
        );
        // The set's `lemma`.
        assert.deepStrictEqual(сделать, ["=infinitive"]);
        assert.deepStrictEqual(сделал, ["=past"]);
        assert.deepStrictEqual(сделанный, ["=passive participle"]);
        assert.deepStrictEqual(сделав, ["=gerund"]);
      }),
  );
  it.effect(
    "labels the forms of a page that is only another verb's passive with both what they are",
    () =>
      Effect.gen(function* () {
        const dir = yield* tempDir;
        const input = join(dir, "ru.jsonl");
        const out = join(dir, "ru_en.sqlite");
        const line = (entry: object) =>
          JSON.stringify({ lang_code: "ru", lang: "Russian", ...entry });
        yield* Effect.promise(() =>
          writeFile(
            input,
            [
              line({
                word: "предлагать",
                pos: "verb",
                senses: [{ glosses: ["to offer"] }],
                forms: [conjugated("предлага́ть", "infinitive")],
              }),
              line({
                word: "предлагаться",
                pos: "verb",
                senses: [
                  {
                    glosses: ["passive of предлага́ть (predlagátʹ)"],
                    tags: ["form-of", "passive"],
                    form_of: [{ word: "предлага́ть" }],
                  },
                ],
                forms: [
                  conjugated("предлага́ться", "infinitive"),
                  conjugated(
                    "предлага́ется",
                    "present",
                    "singular",
                    "third-person",
                  ),
                ],
              }),
            ].join("\n") + "\n",
          ),
        );
        yield* importWiktextract({
          grammar: [],
          constructions: [],
          lang: "ru",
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
        assert.deepStrictEqual(grammar("предлагается"), [
          "=3rd person, =passive",
        ]);
        assert.deepStrictEqual(grammar("предлагаться"), [
          "=infinitive, =passive",
        ]);
      }),
  );
});
