import { assert, describe, it } from "@effect/vitest";
import { Database } from "bun:sqlite";
import { Effect } from "effect";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importWiktextract } from "./Importer.ts";

const canonical = (form: string) => ({ form, tags: ["canonical"] });
const row = (form: string, ...tags: Array<string>) => ({
  form,
  tags,
  source: "declension",
});
const verbalNounOf = (word: string, extra: string) => ({
  glosses: [`verbal noun of ${word} ${extra}`],
  form_of: [{ word, extra }],
  tags: ["form-of", "noun-from-verb"],
});

/** Trimmed Arabic lines, as the dump writes them. */
const LINES = [
  {
    word: "علم",
    pos: "verb",
    forms: [canonical("عَلِمَ")],
    senses: [{ glosses: ["to know"] }],
  },
  {
    word: "علم",
    pos: "verb",
    forms: [canonical("عَلَّمَ")],
    senses: [{ glosses: ["to teach"] }],
  },
  {
    word: "علم",
    pos: "noun",
    forms: [canonical("عِلْم"), row("عُلُوم", "plural", "nominative")],
    senses: [
      verbalNounOf("عَلِمَ", "(ʕalima) (form I)"),
      { glosses: ["knowledge"] },
    ],
  },
  {
    word: "تعليم",
    pos: "noun",
    forms: [canonical("تَعْلِيم")],
    senses: [verbalNounOf("عَلَّمَ", "(ʕallama) (form II)")],
  },
  {
    word: "اشترى",
    pos: "verb",
    forms: [
      canonical("اِشْتَرَى"),
      row("اِشْتَرَى", "past", "masculine", "singular", "third-person"),
      row("يَشْتَرِي", "present", "masculine", "singular", "third-person"),
      row("اِشْتَرِي", "imperative", "feminine", "singular", "second-person"),
    ],
    senses: [{ glosses: ["to buy"] }],
  },
].map((line) => JSON.stringify({ lang_code: "ar", ...line }));

const imported = Effect.acquireRelease(
  Effect.promise(() => mkdtemp(join(tmpdir(), "dict-ar-"))),
  (dir) => Effect.promise(() => rm(dir, { recursive: true, force: true })),
).pipe(
  Effect.flatMap((dir) =>
    Effect.gen(function* () {
      const input = join(dir, "ar.jsonl");
      const out = join(dir, "ar.sqlite");
      yield* Effect.promise(() => writeFile(input, LINES.join("\n") + "\n"));
      yield* importWiktextract({ lang: "ar", input, out, grammar: [] });
      const db = new Database(out, { readonly: true });
      yield* Effect.addFinalizer(() => Effect.sync(() => db.close()));
      return {
        glosses: (lemma: string) =>
          db
            .query<{ gloss: string }, [string]>(
              `SELECT s.glosses ->> 0 AS gloss FROM senses s
               JOIN entries e ON e.id = s.entry_id
               WHERE e.lemma = ? ORDER BY s.idx`,
            )
            .all(lemma)
            .map(({ gloss }) => gloss),
        forms: (lemma: string) =>
          db
            .query<{ form: string; grammar: string | null }, [string]>(
              `SELECT f.form, f.grammar FROM forms f
               JOIN entries e ON e.id = f.entry_id
               WHERE e.lemma = ? ORDER BY f.form`,
            )
            .all(lemma),
      };
    }),
  ),
);

describe("Arabic import", () => {
  it.effect("shows the vowels, finds words without, labels a plural", () =>
    Effect.gen(function* () {
      const { forms } = yield* imported;
      assert.deepStrictEqual(forms("عِلْم"), [
        { form: "علم", grammar: null },
        { form: "علوم", grammar: "=plural" },
      ]);
    }),
  );

  it.effect("puts what a word means before the verb it is the noun of", () =>
    Effect.gen(function* () {
      const { glosses } = yield* imported;
      const [first, second] = glosses("عِلْم");
      assert.strictEqual(first, "knowledge");
      assert.match(second!, /^verbal noun of عَلِمَ .*: to know$/);
    }),
  );

  it.effect(
    "gives a noun of a verb the meaning of the verb with its vowels",
    () =>
      Effect.gen(function* () {
        const { glosses } = yield* imported;
        assert.match(
          glosses("تَعْلِيم")[0]!,
          /^verbal noun of عَلَّمَ .*: to teach$/,
        );
      }),
  );

  it.effect(
    "says who does a verb, of its headword too, and of its own row",
    () =>
      Effect.gen(function* () {
        const { forms } = yield* imported;
        const labels = new Map(
          forms("اِشْتَرَى").map(({ form, grammar }) => [form, grammar]),
        );
        // Its command is spelled اشتري, which texts may write اشترى.
        assert.strictEqual(labels.get("اشترى"), "=past, =3rd person m");
        assert.strictEqual(labels.get("يشتري"), "=3rd person m");
        assert.strictEqual(labels.get("اشتري"), "=command");
      }).pipe(Effect.scoped),
  );
});
