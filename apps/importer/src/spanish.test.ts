import { assert, describe, it } from "@effect/vitest";
import { Database } from "bun:sqlite";
import { Effect } from "effect";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importWiktextract } from "./Importer.ts";

const combined = (form: string, ...tags: Array<string>) => ({
  form,
  tags: ["accusative", "combined-form", ...tags],
  source: "conjugation",
});

/** Trimmed Spanish lines, as the dump writes them. */
const LINES = [
  {
    word: "levantar",
    pos: "verb",
    forms: [
      {
        form: "levanto",
        tags: ["first-person", "indicative", "present", "singular"],
        source: "conjugation",
      },
      combined(
        "levántate",
        "imperative",
        "object-second-person",
        "object-singular",
        "second-person",
        "singular",
      ),
      combined(
        "levántame",
        "imperative",
        "object-first-person",
        "object-singular",
        "second-person",
        "singular",
      ),
    ],
    senses: [
      { glosses: ["to lift"] },
      {
        glosses: ["to get up"],
        raw_glosses: ["(reflexive) to get up"],
        tags: ["reflexive"],
      },
    ],
  },
  // Wiktionary's own pages for the forms with a pronoun, which only link.
  {
    word: "levántate",
    pos: "verb",
    senses: [
      {
        glosses: [
          "second-person singular imperative of levantar combined with te",
        ],
        form_of: [{ word: "levantar" }],
        tags: ["form-of", "imperative", "second-person", "singular"],
      },
    ],
  },
  {
    word: "levántame",
    pos: "verb",
    senses: [
      {
        glosses: [
          "second-person singular imperative of levantar combined with me",
        ],
        form_of: [{ word: "levantar" }],
        tags: ["form-of", "imperative", "second-person", "singular"],
      },
    ],
  },
].map((line) => JSON.stringify({ lang_code: "es", ...line }));

const importLines = (lines: ReadonlyArray<string>) =>
  Effect.acquireRelease(
    Effect.promise(() => mkdtemp(join(tmpdir(), "dict-es-"))),
    (dir) => Effect.promise(() => rm(dir, { recursive: true, force: true })),
  ).pipe(
    Effect.flatMap((dir) =>
      Effect.gen(function* () {
        const input = join(dir, "es.jsonl");
        const out = join(dir, "es.sqlite");
        yield* Effect.promise(() => writeFile(input, lines.join("\n") + "\n"));
        yield* importWiktextract({ lang: "es", input, out });
        return new Database(out, { readonly: true });
      }),
    ),
  );

const imported = importLines(LINES);

/** What a learner can read of a sense's examples: short, translated, not from a book. */
const EXAMPLES = [
  {
    word: "huelga",
    pos: "noun",
    senses: [
      {
        glosses: ["strike"],
        examples: [
          { text: "La huelga sigue.", type: "example" },
          {
            text: "Una huelga de novela.",
            translation: "A strike in a novel.",
            type: "quotation",
          },
          { text: `Hay huelga ${"hoy ".repeat(30)}`, translation: "Too long." },
          {
            text: "Mañana hay huelga.",
            english: "There is a strike tomorrow.",
            translation: "There is a strike tomorrow.",
            type: "example",
          },
          { text: "Otra huelga.", translation: "Another strike." },
        ],
      },
      { glosses: ["rest"], examples: [{ text: "Sin traducción." }] },
    ],
  },
].map((line) => JSON.stringify({ lang_code: "es", ...line }));

describe("a sense's examples", () => {
  it.live("are one short one with its translation", () =>
    Effect.gen(function* () {
      const db = yield* importLines(EXAMPLES);
      assert.deepStrictEqual(
        db
          .query<{ examples: string | null }, []>(
            `SELECT s.examples FROM senses s JOIN entries e ON e.id = s.entry_id
             WHERE e.lemma = 'huelga' ORDER BY s.idx`,
          )
          .all()
          .map(({ examples }) => JSON.parse(examples ?? "null")),
        [
          [
            {
              text: "Mañana hay huelga.",
              translation: "There is a strike tomorrow.",
            },
          ],
          null,
        ],
      );
    }).pipe(Effect.scoped),
  );
});

const LEVANTAR_FORMS = [
  {
    form: "levanto",
    tags: ["first-person", "indicative", "present", "singular"],
    source: "conjugation",
  },
  combined(
    "levántate",
    "imperative",
    "object-second-person",
    "object-singular",
    "second-person",
    "singular",
  ),
  combined(
    "levantarte",
    "infinitive",
    "object-second-person",
    "object-singular",
  ),
];

/** One verb's senses on two lines, the reflexive's on one: both list `levántate`. */
const SPLIT = [
  {
    word: "levantar",
    pos: "verb",
    forms: LEVANTAR_FORMS,
    senses: [{ glosses: ["to lift"] }],
  },
  {
    word: "levantar",
    pos: "verb",
    forms: LEVANTAR_FORMS,
    senses: [
      { glosses: ["to raise"] },
      {
        glosses: ["to get up"],
        raw_glosses: ["(reflexive) to get up"],
        tags: ["reflexive"],
      },
    ],
  },
].map((line) => JSON.stringify({ lang_code: "es", ...line }));

/** The reflexive's verb, and a verb spelled alike of another etymology. */
const HOMOGRAPHS = [
  { ...JSON.parse(SPLIT[1]!), etymology_number: 1 },
  {
    word: "levantar",
    pos: "verb",
    etymology_number: 2,
    forms: LEVANTAR_FORMS,
    senses: [{ glosses: ["to lift (another word)"] }],
  },
].map((line) => JSON.stringify({ lang_code: "es", ...line }));

/** The same, the other verb with no table: `levántate` reaches it by its page's link. */
const HOMOGRAPH_LINKED = [
  { ...JSON.parse(SPLIT[1]!), etymology_number: 1 },
  {
    word: "levantar",
    pos: "verb",
    etymology_number: 2,
    senses: [{ glosses: ["to lift (another word)"] }],
  },
  JSON.parse(LINES[1]!),
].map((line) => JSON.stringify({ lang_code: "es", ...line }));

/** The etymology of each entry `form` reaches, by lemma. */
const etymologiesOf = (db: Database, form: string) =>
  db
    .query<{ lemma: string; etymology: number }, [string]>(
      `SELECT e.lemma, e.etymology FROM forms f JOIN entries e ON e.id = f.entry_id
       WHERE f.form = ? ORDER BY e.lemma, e.etymology`,
    )
    .all(form)
    .map((row) => `${row.lemma} ${row.etymology}`);

const lemmasOf = (db: Database, form: string) =>
  db
    .query<{ lemma: string }, [string]>(
      `SELECT e.lemma FROM forms f JOIN entries e ON e.id = f.entry_id
       WHERE f.form = ? ORDER BY e.id`,
    )
    .all(form)
    .map((row) => row.lemma);

describe("Spanish import of a verb with reflexive senses", () => {
  it.effect(
    "gives the reflexive its forms with the pronoun, the page linking one to the verb aside",
    () =>
      Effect.gen(function* () {
        const db = yield* imported;
        assert.deepStrictEqual(lemmasOf(db, "levántate"), ["levantarse"]);
        assert.deepStrictEqual(lemmasOf(db, "me levanto"), ["levantarse"]);
        // the plain verb keeps its own: "lift me"
        assert.include(lemmasOf(db, "levántame"), "levantar");
        assert.deepStrictEqual(lemmasOf(db, "levanto"), [
          "levantar",
          "levantarse",
        ]);
      }).pipe(Effect.scoped),
  );

  for (const [order, lines] of [
    ["plain line first", SPLIT],
    ["reflexive line first", [...SPLIT].reverse()],
  ] as const) {
    it.effect(
      `keeps a reflexive's own form off its verb's other line (${order})`,
      () =>
        Effect.gen(function* () {
          const db = yield* importLines(lines);
          assert.deepStrictEqual(lemmasOf(db, "levántate"), ["levantarse"]);
          // Forms both readings have stay on both.
          assert.sameMembers(lemmasOf(db, "levanto"), [
            "levantar",
            "levantarse",
          ]);
          assert.sameMembers(lemmasOf(db, "levantarte"), [
            "levantar",
            "levantarse",
          ]);
        }).pipe(Effect.scoped),
    );
  }

  it.effect("leaves a verb of another etymology the forms its links give", () =>
    Effect.gen(function* () {
      const db = yield* importLines(HOMOGRAPH_LINKED);
      assert.deepStrictEqual(etymologiesOf(db, "levántate"), [
        "levantar 2",
        "levantarse 1",
      ]);
    }).pipe(Effect.scoped),
  );

  it.effect("leaves a verb of another etymology its own forms", () =>
    Effect.gen(function* () {
      const db = yield* importLines(HOMOGRAPHS);
      assert.sameMembers(lemmasOf(db, "levántate"), ["levantarse", "levantar"]);
    }).pipe(Effect.scoped),
  );

  it.effect(
    "labels a form by its page, on the page's part of speech only",
    () =>
      Effect.gen(function* () {
        const page = (word: string, lemma: string) => ({
          lang_code: "es",
          word,
          pos: "verb",
          senses: [
            {
              glosses: [`first-person singular present indicative of ${lemma}`],
              tags: [
                "first-person",
                "form-of",
                "indicative",
                "present",
                "singular",
              ],
              form_of: [{ word: lemma }],
            },
          ],
        });
        const entry = (word: string, pos: string) => ({
          lang_code: "es",
          word,
          pos,
          senses: [{ glosses: [`[${word}]`] }],
        });
        const db = yield* importLines(
          [
            entry("mover", "verb"),
            page("muevo", "mover"),
            // No verb has the entry, so the link goes to the noun.
            entry("mesa", "noun"),
            page("meso", "mesa"),
          ].map((line) => JSON.stringify(line)),
        );
        const grammarOf = (form: string) =>
          db
            .query<{ grammar: string | null }, [string]>(
              "SELECT grammar FROM forms WHERE form = ?",
            )
            .all(form)
            .map((row) => row.grammar);
        assert.deepStrictEqual(grammarOf("muevo"), ["=1st person"]);
        assert.deepStrictEqual(grammarOf("meso"), [null]);
      }).pipe(Effect.scoped),
  );
});

/** A noun of one sense. */
const noun = (word: string, gender: string, gloss: string, etymology = 1) => ({
  lang_code: "es",
  word,
  pos: "noun",
  etymology_number: etymology,
  forms: [{ form: `${word}s`, tags: ["plural"] }],
  senses: [{ glosses: [gloss], tags: [gender] }],
});
const diminutive = (word: string, of: string) => ({
  lang_code: "es",
  word,
  pos: "noun",
  forms: [{ form: `${word}s`, tags: ["plural"] }],
  senses: [
    {
      glosses: [`diminutive of ${of}`],
      form_of: [{ word: of }],
      tags: ["diminutive", "form-of", "feminine"],
    },
  ],
});

describe("Spanish import of a word made from a noun", () => {
  it.effect("names the noun with its article, unless its words differ", () =>
    Effect.gen(function* () {
      const db = yield* importLines(
        [
          noun("casa", "feminine", "house"),
          diminutive("casita", "casa"),
          noun("papa", "masculine", "pope"),
          noun("papa", "feminine", "potato", 2),
          diminutive("papita", "papa"),
        ].map((line) => JSON.stringify(line)),
      );
      const glossesOf = (lemma: string) =>
        db
          .query<{ glosses: string }, [string]>(
            `SELECT s.glosses FROM senses s JOIN entries e ON e.id = s.entry_id
             WHERE e.lemma = ? ORDER BY s.idx`,
          )
          .all(lemma)
          .flatMap((row) => JSON.parse(row.glosses) as Array<string>);
      assert.deepStrictEqual(glossesOf("casita"), [
        "diminutive of la casa: house",
      ]);
      assert.deepStrictEqual(glossesOf("papita"), [
        "diminutive of papa: pope; potato",
      ]);
    }).pipe(Effect.scoped),
  );
});
