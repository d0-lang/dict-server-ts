import { assert, describe, it } from "@effect/vitest";
import { Database } from "bun:sqlite";
import { Effect } from "effect";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readLanguage } from "@dict/core/language";
import { importWiktextract } from "./Importer.ts";
import { importRules } from "./transform/languages.ts";
import { transformEntry } from "./transform/transform.ts";

const noun = (
  word: string,
  tags: ReadonlyArray<string>,
  categories: ReadonlyArray<string>,
  pos = "noun",
) => ({ word, pos, senses: [{ glosses: [word], tags, categories }] });

/** Trimmed Polish lines, as the dump writes them. */
const LINES = [
  noun("kolega", ["masculine", "person"], ["Polish personal nouns"]),
  noun("siostra", ["feminine"], ["pl:Female family members"]),
  noun("Anna", ["feminine"], ["Polish female given names"], "name"),
  noun("głowa", ["feminine"], ["pl:People"]),
  noun("drzwi", ["plural"], []),
  // One page, two words: the boy, and a part of a spinning wheel.
  {
    ...noun("chłopiec", ["masculine", "person"], ["pl:Male children"]),
    etymology_number: 1,
  },
  {
    ...noun("chłopiec", ["inanimate", "masculine"], ["pl:Children"]),
    etymology_number: 2,
  },
];

describe("people in a Polish dictionary (`import.people`)", () => {
  it.effect("are the nouns tagged so, and women and names by category", () =>
    Effect.gen(function* () {
      const dir = yield* Effect.promise(() =>
        mkdtemp(join(tmpdir(), "polish-")),
      );
      const input = join(dir, "pl.jsonl");
      const out = join(dir, "pl_en.sqlite");
      yield* Effect.promise(() =>
        writeFile(
          input,
          LINES.map((line) =>
            JSON.stringify({ lang_code: "pl", lang: "Polish", ...line }),
          ).join("\n"),
        ),
      );
      yield* importWiktextract({ lang: "pl", input, out });
      const db = new Database(out, { readonly: true });
      const rows = db
        .query<{ row: string }, []>(
          "SELECT lemma || ' ' || COALESCE(features, '-') AS row FROM entries ORDER BY lemma, features",
        )
        .all()
        .map(({ row }) => row);
      db.close();
      yield* Effect.promise(() => rm(dir, { recursive: true }));
      assert.deepStrictEqual(
        rows
          .filter((row) => row.includes("Referent=Person"))
          .map((row) => row.split(" ")[0]),
        ["Anna", "chłopiec", "kolega", "siostra"],
      );
      assert.isTrue(rows.includes("chłopiec Animacy=Inan|Gender=Masc"));
    }),
  );
});

describe("the forms of a Polish verb's table", () => {
  const rules = importRules(readLanguage("pl"));
  const formsOf = (word: string, forms: ReadonlyArray<ReadonlyArray<string>>) =>
    transformEntry(rules, {
      lang_code: "pl",
      word,
      pos: "verb",
      senses: [{ glosses: [word] }],
      forms: forms.map(([form, ...tags]) => ({
        form: form!,
        tags,
        source: "conjugation",
      })),
    }).entry;

  it("say let's of the plural, a command of zrozum too", () => {
    const labels = formsOf("zrozumieć", [
      ["zrozum", "imperative", "singular"],
      ["zrozummy", "imperative", "plural"],
    ])?.formReadings;
    const labelsOf = (word: string) =>
      (labels ?? []).flatMap(({ form, reading }) =>
        form === word ? [reading] : [],
      );
    assert.include(labelsOf("zrozum"), "=command");
    assert.notInclude(labelsOf("zrozum"), "=let's");
    assert.include(labelsOf("zrozummy"), "=let's");
  });

  it("have no declined verbal noun of a historical stage", () => {
    const declined = (...tags: ReadonlyArray<string>) =>
      formsOf("pisać", [["pisanie", "noun-from-verb", ...tags]])
        ?.participleForms;
    assert.deepStrictEqual(declined(), ["pisania", "pisaniu", "pisaniem"]);
    assert.isUndefined(declined("Middle", "Polish"));
  });
});
