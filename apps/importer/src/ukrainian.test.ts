import { assert, describe, it } from "@effect/vitest";
import { Database } from "bun:sqlite";
import { Effect } from "effect";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseGrammarFile } from "./grammar.ts";
import { importWiktextract } from "./Importer.ts";

const row = (form: string, ...tags: Array<string>) => ({
  form,
  tags,
  source: "conjugation",
});
const head = (form: string, ...tags: Array<string>) => ({ form, tags });

/** Trimmed Ukrainian lines, as the dump writes them. */
const LINES = [
  // Two verbs spelled alike, told apart by a form.
  {
    word: "пасти",
    pos: "verb",
    forms: [
      head("па́сти", "canonical", "imperfective"),
      row("пас", "masculine", "past", "singular"),
    ],
    senses: [{ glosses: ["to graze"], tags: ["imperfective"] }],
  },
  {
    word: "пасти",
    pos: "verb",
    etymology_number: 2,
    forms: [
      head("па́сти", "canonical", "perfective"),
      row("пав", "masculine", "past", "singular"),
    ],
    senses: [{ glosses: ["to fall"], tags: ["perfective"] }],
  },
  {
    word: "падати",
    pos: "verb",
    forms: [
      head("па́дати", "canonical", "imperfective"),
      row("пада́є", "present", "singular", "third-person"),
      row("па́датиме", "future", "singular", "third-person"),
      row("па́дав", "masculine", "past", "singular"),
    ],
    senses: [{ glosses: ["to fall"], tags: ["imperfective", "intransitive"] }],
  },
  {
    word: "лаяти",
    pos: "verb",
    forms: [
      head("ла́яти", "canonical", "imperfective"),
      row("ла́є", "present", "singular", "third-person"),
      row("ла́яв", "masculine", "past", "singular"),
    ],
    senses: [
      {
        glosses: ["to scold, to berate"],
        tags: ["imperfective", "transitive"],
      },
    ],
  },
  {
    word: "мити",
    pos: "verb",
    forms: [
      head("ми́ти", "canonical", "imperfective"),
      row("ми́є", "present", "singular", "third-person"),
    ],
    senses: [{ glosses: ["to wash"], tags: ["imperfective", "transitive"] }],
  },
  {
    word: "померти",
    pos: "verb",
    forms: [
      head("поме́рти", "canonical", "perfective"),
      row("поме́рло", "neuter", "past", "singular"),
    ],
    senses: [{ glosses: ["to die"], tags: ["perfective", "intransitive"] }],
  },
  {
    word: "померлий",
    pos: "adj",
    forms: [head("поме́рлий", "canonical")],
    senses: [{ glosses: ["dead"] }],
  },
  {
    word: "вбити",
    pos: "verb",
    forms: [
      head("вби́ти", "canonical", "perfective"),
      row("вби́тий", "participle", "passive", "past"),
    ],
    senses: [{ glosses: ["to hammer in"], tags: ["perfective"] }],
  },
  {
    word: "убити",
    pos: "verb",
    forms: [
      head("уби́ти", "canonical", "perfective"),
      row("уби́тий", "participle", "passive", "past"),
    ],
    senses: [{ glosses: ["to kill"], tags: ["perfective"] }],
  },
  // Both aspects in one: its present is its future too.
  {
    word: "рекомендувати",
    pos: "verb",
    forms: [
      head("рекомендува́ти", "canonical", "imperfective", "perfective"),
      row("рекоменду́є", "future", "singular", "third-person"),
    ],
    senses: [{ glosses: ["to recommend"], tags: ["transitive"] }],
  },
  {
    word: "гучний",
    pos: "adj",
    forms: [head("гучни́й", "canonical")],
    senses: [{ glosses: ["loud, noisy"] }],
  },
].map((line) =>
  JSON.stringify({ lang: "Ukrainian", lang_code: "uk", ...line }),
);

const GRAMMAR = parseGrammarFile(
  ["лаятися\tVERB+\tto swear, to curse"].join("\n"),
  "t.tsv",
);

const imported = Effect.acquireRelease(
  Effect.promise(() => mkdtemp(join(tmpdir(), "dict-uk-"))),
  (dir) => Effect.promise(() => rm(dir, { recursive: true, force: true })),
).pipe(
  Effect.flatMap((dir) =>
    Effect.gen(function* () {
      const input = join(dir, "uk.jsonl");
      const out = join(dir, "uk.sqlite");
      yield* Effect.promise(() => writeFile(input, LINES.join("\n") + "\n"));
      yield* importWiktextract({
        lang: "uk",
        input,
        out,
        grammar: GRAMMAR,
      });
      return new Database(out, { readonly: true });
    }),
  ),
);

/** What `form` is: the lemma, the form's labels and the first meanings. */
const read = (db: Database, form: string) =>
  db
    .query<
      { lemma: string; grammar: string | null; glosses: string },
      [string]
    >(
      `SELECT e.lemma, f.grammar, s.glosses
       FROM forms f JOIN entries e ON e.id = f.entry_id
       JOIN senses s ON s.entry_id = e.id AND s.idx = 0
       WHERE f.form = ? ORDER BY e.id`,
    )
    .all(form)
    .map(({ lemma, grammar, glosses }) => ({
      lemma,
      grammar,
      gloss: (JSON.parse(glosses) as ReadonlyArray<string>)[0],
    }));

describe("Ukrainian words Wiktionary has no page for", () => {
  it.effect("adds a + line to a verb with -ся made by rule", () =>
    Effect.gen(function* () {
      const db = yield* imported;
      assert.deepStrictEqual(read(db, "лаявся"), [
        {
          lemma: "ла́ятися",
          grammar: "=past",
          gloss: "to swear, to curse",
        },
      ]);
    }),
  );

  it.effect("says what a verb with -ся made by rule means", () =>
    Effect.gen(function* () {
      const db = yield* imported;
      assert.strictEqual(read(db, "миється")[0]?.gloss, "to wash");
      assert.strictEqual(read(db, "падається")[0]?.gloss, "to fall");
      assert.strictEqual(read(db, "гучно")[0]?.gloss, "loudly, noisily");
      assert.strictEqual(read(db, "гучніший")[0]?.gloss, "louder, noisier");
    }),
  );

  it.effect("calls no form of a verb of both aspects a future", () =>
    Effect.gen(function* () {
      const db = yield* imported;
      assert.strictEqual(read(db, "рекомендує")[0]?.grammar, "=3rd person");
    }),
  );

  it.effect("makes no adverb spelled as what someone did", () =>
    Effect.gen(function* () {
      const db = yield* imported;
      assert.deepStrictEqual(
        read(db, "померло").map(({ gloss }) => gloss),
        ["to die"],
      );
    }),
  );

  it.effect("makes no participles of вбити, which read as killed", () =>
    Effect.gen(function* () {
      const db = yield* imported;
      assert.deepStrictEqual(read(db, "вбито"), []);
      assert.deepStrictEqual(read(db, "вбита"), []);
      assert.strictEqual(read(db, "убито")[0]?.gloss, "was killed");
      assert.strictEqual(read(db, "убита")[0]?.gloss, "killed");
    }),
  );
});
