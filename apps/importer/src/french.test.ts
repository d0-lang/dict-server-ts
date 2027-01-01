import { assert, describe, it } from "@effect/vitest";
import { Database } from "bun:sqlite";
import { Effect } from "effect";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importWiktextract } from "./Importer.ts";

/** Trimmed French lines, as the dump writes them. */
const LINES = [
  {
    word: "hibou",
    pos: "noun",
    tags: ["masculine"],
    categories: ["French terms with aspirated h"],
    senses: [{ glosses: ["owl"] }],
  },
  {
    word: "hibou moyen-duc",
    pos: "noun",
    tags: ["masculine"],
    senses: [{ glosses: ["long-eared owl"] }],
  },
  {
    word: "héritier",
    pos: "noun",
    tags: ["masculine"],
    categories: ["French terms with mute h"],
    senses: [{ glosses: ["heir"] }],
  },
  {
    word: "héritier apparent",
    pos: "noun",
    tags: ["masculine"],
    senses: [{ glosses: ["heir apparent"] }],
  },
  {
    word: "héritière apparente",
    pos: "noun",
    tags: ["feminine"],
    senses: [
      {
        glosses: ["female equivalent of héritier apparent"],
        links: [["héritier apparent", "héritier apparent#French"]],
        form_of: [{ word: "héritier apparent" }],
        tags: ["feminine", "form-of"],
      },
    ],
  },
  // One etymology has the category, the other doesn't.
  {
    word: "herbier",
    pos: "noun",
    etymology_number: 1,
    tags: ["masculine"],
    categories: ["French terms with mute h"],
    senses: [{ glosses: ["herbarium"] }],
  },
  {
    word: "herbier",
    pos: "noun",
    etymology_number: 2,
    tags: ["masculine"],
    senses: [{ glosses: ["place where fresh plants are stored"] }],
  },
  // The extract puts some categories on a sense.
  {
    word: "homme",
    pos: "noun",
    tags: ["masculine"],
    senses: [
      { glosses: ["man"], categories: [{ name: "French terms with mute h" }] },
    ],
  },
  {
    word: "hacker",
    pos: "noun",
    tags: ["masculine"],
    senses: [{ glosses: ["hacker"] }],
  },
  {
    word: "prendre",
    pos: "verb",
    forms: [
      { form: "pris", tags: ["participle", "past"], source: "conjugation" },
    ],
    senses: [{ glosses: ["to take"] }],
  },
  {
    word: "pris",
    pos: "adj",
    forms: [{ form: "prise", tags: ["feminine"] }],
    senses: [{ glosses: ["taken"] }],
  },
  {
    word: "pris",
    pos: "verb",
    senses: [
      {
        glosses: ["past participle of prendre"],
        form_of: [{ word: "prendre" }],
        tags: ["form-of", "participle", "past"],
      },
    ],
  },
  {
    word: "prise",
    pos: "verb",
    senses: [
      {
        glosses: ["feminine singular of pris"],
        form_of: [{ word: "pris" }],
        tags: ["feminine", "form-of", "participle", "singular"],
      },
    ],
  },
  {
    word: "aller",
    pos: "verb",
    forms: [
      {
        form: "va",
        tags: ["present", "third-person", "singular"],
        source: "conjugation",
      },
    ],
    senses: [{ glosses: ["to go"] }],
  },
  {
    word: "vader",
    pos: "verb",
    forms: [
      {
        form: "va",
        tags: ["present", "third-person", "singular"],
        source: "conjugation",
      },
    ],
    senses: [{ glosses: ["to go (Louisiana)"] }],
  },
  {
    word: "être",
    pos: "verb",
    senses: [{ glosses: ["to be"] }],
    sounds: [{ ipa: "/ɛtʁ/" }],
  },
  // `est` "is" sounds unlike `est` "east": its form-of line has the sound.
  {
    word: "est",
    pos: "noun",
    senses: [{ glosses: ["east"] }],
    sounds: [{ ipa: "/ɛst/" }],
  },
  {
    word: "est",
    pos: "verb",
    senses: [
      {
        glosses: ["third-person singular present indicative of être"],
        form_of: [{ word: "être" }],
        tags: ["form-of"],
      },
    ],
    sounds: [
      { ipa: "/ɛ/" },
      {
        audio: "Fr-est.ogg",
        ogg_url: "https://upload.wikimedia.org/Fr-est.ogg",
      },
    ],
  },
  // Only a reflexive sense, and the noun is spelled alike.
  {
    word: "souvenir",
    pos: "noun",
    tags: ["masculine"],
    senses: [{ glosses: ["memory"] }],
  },
  {
    word: "souvenir",
    pos: "verb",
    senses: [
      { glosses: ["to remember"], raw_glosses: ["(reflexive) to remember"] },
    ],
  },
  {
    word: "souvenait",
    pos: "verb",
    senses: [
      {
        glosses: ["third-person singular imperfect indicative of souvenir"],
        form_of: [{ word: "souvenir" }],
        tags: ["form-of"],
      },
    ],
  },
  // The participle's page was copied from `parlée`.
  {
    word: "parler",
    pos: "verb",
    senses: [{ glosses: ["to speak"] }],
  },
  {
    word: "parlé",
    pos: "verb",
    senses: [
      {
        glosses: ["past participle of parler"],
        form_of: [{ word: "parler" }],
        tags: ["form-of", "participle", "past"],
      },
    ],
  },
  { word: "fatigué", pos: "adj", senses: [{ glosses: ["tired"] }] },
  ...(
    [
      ["parlée", "verb", "parlé", "feminine singular"],
      ["parlées", "verb", "parlé", "feminine plural"],
      ["fatiguée", "adj", "fatigué", "feminine singular"],
      ["fatiguées", "adj", "fatigué", "feminine plural"],
      ["fatiguée", "verb", "parlé", "feminine singular"],
    ] as const
  ).map(([word, pos, lemma, form]) => ({
    word,
    pos,
    senses: [
      {
        glosses: [`${form} of ${lemma}`],
        form_of: [{ word: lemma }],
        tags: [...form.split(" "), "form-of"],
      },
    ],
  })),
  // Made up: a page that says another word is its spelling is no mistake.
  {
    word: "fatiguées",
    pos: "verb",
    senses: [
      {
        glosses: ["alternative form of parlé"],
        alt_of: [{ word: "parlé" }],
        tags: ["alt-of", "alternative"],
      },
    ],
  },
].map((line) => JSON.stringify({ lang_code: "fr", ...line }));

/** Lines for two irregular forms, each pointing at its verb, and `est`. */
const GRAMMAR = [
  {
    lemma: "pris",
    pos: "VERB",
    senses: ["taken (past participle of prendre)"],
    see: [["prendre"]],
  },
  {
    lemma: "va",
    pos: "VERB",
    senses: ["goes (il va; aller)"],
    see: [["aller"]],
  },
  { lemma: "est", pos: "AUX", senses: ["is (il est; être)"], see: [["être"]] },
] as const;

const imported = Effect.acquireRelease(
  Effect.promise(() => mkdtemp(join(tmpdir(), "dict-fr-"))),
  (dir) => Effect.promise(() => rm(dir, { recursive: true, force: true })),
).pipe(
  Effect.flatMap((dir) =>
    Effect.gen(function* () {
      const input = join(dir, "fr.jsonl");
      const out = join(dir, "fr.sqlite");
      yield* Effect.promise(() => writeFile(input, LINES.join("\n") + "\n"));
      yield* importWiktextract({ lang: "fr", input, out, grammar: GRAMMAR });
      return new Database(out, { readonly: true });
    }),
  ),
);

const entriesOf = (db: Database, form: string) =>
  db
    .query<{ lemma: string; pos: string; grammar: number }, [string]>(
      `SELECT e.lemma, e.pos, e.source_pos = 'grammar' AS grammar FROM forms f
       JOIN entries e ON e.id = f.entry_id WHERE f.form = ? ORDER BY e.id`,
    )
    .all(form)
    .map((row) => `${row.lemma} ${row.pos}${row.grammar ? " (line)" : ""}`);

describe("French nouns in h", () => {
  it.effect(
    "say whether l' stands before them, a phrase as its first word",
    () =>
      Effect.gen(function* () {
        const db = yield* imported;
        const features = db
          .query<{ lemma: string; features: string | null }, []>(
            "SELECT lemma, features FROM entries WHERE pos = 'NOUN' AND lemma GLOB 'h*' ORDER BY lemma",
          )
          .all()
          .map((row) => `${row.lemma} ${row.features}`);
        assert.deepStrictEqual(features, [
          "hacker Gender=Masc",
          "herbier Elision=Elides|Gender=Masc",
          "herbier Elision=Elides|Gender=Masc",
          "hibou Elision=NoElision|Gender=Masc",
          "hibou moyen-duc Elision=NoElision|Gender=Masc",
          "homme Elision=Elides|Gender=Masc",
          "héritier Elision=Elides|Gender=Masc",
          "héritier apparent Elision=Elides|Gender=Masc",
          "héritière apparente Gender=Fem",
        ]);
      }).pipe(Effect.scoped),
  );
});

describe("a form of a verb with only reflexive senses", () => {
  it.effect("is its reflexive's, not a noun's spelled like the verb", () =>
    Effect.gen(function* () {
      const db = yield* imported;
      assert.deepStrictEqual(entriesOf(db, "souvenait"), ["se souvenir VERB"]);
    }).pipe(Effect.scoped),
  );
});

describe("French definitions that name a noun", () => {
  it.effect("write its article, a phrase in h too", () =>
    Effect.gen(function* () {
      const db = yield* imported;
      const [sense] = db
        .query<{ glosses: string }, []>(
          "SELECT s.glosses FROM senses s JOIN entries e ON e.id = s.entry_id WHERE e.lemma = 'héritière apparente'",
        )
        .all();
      assert.deepStrictEqual(JSON.parse(sense!.glosses), [
        "female equivalent of l'héritier apparent: heir apparent",
      ]);
    }).pipe(Effect.scoped),
  );
});

describe("French import with lines for irregular verb forms", () => {
  it.effect(
    "keeps the verb a line points at and drops the word's other verbs",
    () =>
      Effect.gen(function* () {
        const db = yield* imported;
        assert.deepStrictEqual(entriesOf(db, "va"), [
          "va VERB (line)",
          "aller VERB",
        ]);
        assert.deepStrictEqual(entriesOf(db, "pris"), [
          "pris VERB (line)",
          "prendre VERB",
          "pris ADJ",
        ]);
      }).pipe(Effect.scoped),
  );

  it.effect("lets a declined participle go on to its verb past the line", () =>
    Effect.gen(function* () {
      const db = yield* imported;
      // `prise` is "feminine singular of pris": the line and the adjective
      // `pris`, and through the participle, `prendre`.
      assert.deepStrictEqual(entriesOf(db, "prise"), [
        "pris VERB (line)",
        "prendre VERB",
        "pris ADJ",
      ]);
    }).pipe(Effect.scoped),
  );

  it.effect(
    "gives a line the sounds of its verb form, not of a noun spelled alike",
    () =>
      Effect.gen(function* () {
        const db = yield* imported;
        const sounds = db
          .query<{ kind: string; value: string }, []>(
            `SELECT p.kind, p.value FROM entries e JOIN pronunciations p ON p.entry_id = e.id
             WHERE e.lemma = 'est' AND e.source_pos = 'grammar' ORDER BY p.idx`,
          )
          .all()
          .map((row) => `${row.kind} ${row.value}`);
        assert.deepStrictEqual(sounds, [
          "ipa /ɛ/",
          "audio https://upload.wikimedia.org/Fr-est.ogg",
        ]);
      }).pipe(Effect.scoped),
  );
});

describe("a form page copied from another word's", () => {
  it.effect("gives its word nothing of the other", () =>
    Effect.gen(function* () {
      const db = yield* imported;
      assert.deepStrictEqual(entriesOf(db, "fatiguée"), ["fatigué ADJ"]);
      assert.deepStrictEqual(entriesOf(db, "fatiguées"), [
        "parler VERB",
        "fatigué ADJ",
      ]);
      assert.deepStrictEqual(entriesOf(db, "parlée"), ["parler VERB"]);
    }).pipe(Effect.scoped),
  );
});
