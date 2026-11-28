import { assert, describe, it } from "@effect/vitest";
import { Database } from "bun:sqlite";
import { Effect } from "effect";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importWiktextract } from "./Importer.ts";

const row = (form: string, ...tags: Array<string>) => ({
  form,
  tags,
  source: "conjugation",
});

/** A headword-line form, which has no `source`. */
const head = (form: string, ...tags: Array<string>) => ({ form, tags });
const feminine = (gloss: string) => ({
  glosses: [gloss],
  tags: ["feminine"],
});
const masculine = (gloss: string) => ({
  glosses: [gloss],
  tags: ["masculine"],
});

/** Trimmed Latvian lines, as the dump writes them. */
const LINES = [
  {
    word: "sākt",
    pos: "verb",
    forms: [
      row("es", "first-person", "indicative", "singular"),
      row("sāku", "first-person", "indicative", "present", "singular"),
      row("sāk", "indicative", "present", "singular", "third-person"),
      row("sāka", "indicative", "past", "singular", "third-person"),
      row("sāks", "future", "indicative", "singular", "third-person"),
      row("sākam", "first-person", "indicative", "plural", "present"),
      row("sācis", "active", "conditional", "participle", "past"),
    ],
    senses: [{ glosses: ["to begin, to start"] }],
  },
  {
    word: "beigt",
    pos: "verb",
    forms: [
      row("beidz", "indicative", "present", "singular", "third-person"),
      row("beidza", "indicative", "past", "singular", "third-person"),
    ],
    senses: [{ glosses: ["to finish"] }],
  },
  // `beidzas` is also a word of its own here, so it stays that word's.
  { word: "beidzas", pos: "noun", senses: [{ glosses: ["test noun"] }] },
  {
    word: "smiet",
    pos: "verb",
    forms: [row("smej", "indicative", "present", "singular", "third-person")],
    senses: [{ glosses: ["to mock"] }],
  },
  // The dump has this reflexive, so `smiet` makes none.
  {
    word: "smieties",
    pos: "verb",
    forms: [row("smejas", "indicative", "present", "singular", "third-person")],
    senses: [{ glosses: ["to laugh"] }],
  },
  { word: "es", pos: "pron", senses: [{ glosses: ["I"] }] },
  // Most verb pages have only the headword line's present and past.
  {
    word: "palikt",
    pos: "verb",
    forms: [
      head("palieku", "present"),
      head("paliec", "present"),
      head("paliek", "present"),
      head("paliku", "past"),
    ],
    senses: [{ glosses: ["to remain"] }],
  },
  {
    word: "ēst",
    pos: "verb",
    forms: [head("ēdu", "present"), head("ēdu", "past")],
    senses: [{ glosses: ["to eat"] }],
  },
  // A table's participle row wins over the spelled one (`esošs`, not `esmošs`).
  {
    word: "būt",
    pos: "verb",
    forms: [
      head("esmu", "present"),
      row("esošs", "error-unrecognized-form", "participle"),
    ],
    senses: [{ glosses: ["to be"] }],
  },
  {
    word: "runāt",
    pos: "verb",
    forms: [
      head("runāju", "present"),
      head("runā", "present"),
      head("runāju", "past"),
    ],
    senses: [{ glosses: ["to speak"] }],
  },
  // The dump's own verbal noun stays; nothing is spelled over it.
  { word: "runāšana", pos: "noun", senses: [{ glosses: ["speech"] }] },
  { word: "zupa", pos: "noun", senses: [feminine("soup")] },
  { word: "roka", pos: "noun", senses: [feminine("hand")] },
  { word: "galds", pos: "noun", senses: [masculine("table")] },
  { word: "brālis", pos: "noun", senses: [masculine("brother")] },
  // A headword line with the first person only gives no debitive.
  {
    word: "dzirdēt",
    pos: "verb",
    forms: [head("dzirdu", "present")],
    senses: [{ glosses: ["to hear"] }],
  },
  { word: "vienkāršs", pos: "adj", senses: [{ glosses: ["simple"] }] },
  { word: "liels", pos: "adj", senses: [{ glosses: ["big"] }] },
  // The dump's own comparative stays.
  {
    word: "lielāks",
    pos: "adj",
    senses: [{ glosses: ["bigger; comparative degree of liels"] }],
  },
  // Pages without a table, declined by their ending.
  { word: "arhitektūra", pos: "noun", senses: [feminine("architecture")] },
  { word: "patvērums", pos: "noun", senses: [masculine("asylum")] },
  { word: "sirds", pos: "noun", senses: [feminine("heart")] },
].map((line) => JSON.stringify({ lang_code: "lv", ...line }));

const imported = Effect.acquireRelease(
  Effect.promise(() => mkdtemp(join(tmpdir(), "dict-lv-"))),
  (dir) => Effect.promise(() => rm(dir, { recursive: true, force: true })),
).pipe(
  Effect.flatMap((dir) =>
    Effect.gen(function* () {
      const input = join(dir, "lv.jsonl");
      const out = join(dir, "lv.sqlite");
      yield* Effect.promise(() => writeFile(input, LINES.join("\n") + "\n"));
      yield* importWiktextract({ lang: "lv", input, out, grammar: [] });
      return new Database(out, { readonly: true });
    }),
  ),
);

const entriesOf = (db: Database, form: string) =>
  db
    .query<{ lemma: string; pos: string }, [string]>(
      `SELECT e.lemma, e.pos FROM forms f JOIN entries e ON e.id = f.entry_id
       WHERE f.form = ? ORDER BY e.id`,
    )
    .all(form)
    .map((r) => `${r.lemma} ${r.pos}`);

const glossesOf = (db: Database, lemma: string) =>
  db
    .query<{ glosses: string }, [string]>(
      `SELECT s.glosses FROM senses s JOIN entries e ON e.id = s.entry_id
       WHERE e.lemma = ? ORDER BY s.idx`,
    )
    .all(lemma)
    .flatMap((r) => JSON.parse(r.glosses) as Array<string>);

const featuresOf = (db: Database, lemma: string) =>
  db
    .query<{ features: string | null }, [string]>(
      "SELECT features FROM entries WHERE lemma = ?",
    )
    .get(lemma)?.features;

describe("Latvian import", () => {
  it.effect("spells a verb's reflexive from its table, with its meaning", () =>
    Effect.gen(function* () {
      const db = yield* imported;
      for (const form of [
        "sākties",
        "sākos",
        "sākas",
        "sākās",
        "sāksies",
        "sākamies",
        "sācies",
      ]) {
        assert.deepStrictEqual(entriesOf(db, form), ["sākties VERB"], form);
      }
      assert.deepStrictEqual(glossesOf(db, "sākties"), [
        "reflexive of sākt: to begin, to start",
      ]);
      // the verb keeps its own forms
      assert.deepStrictEqual(entriesOf(db, "sāka"), ["sākt VERB"]);
    }).pipe(Effect.scoped),
  );

  it.effect(
    "leaves a form another word has, and a reflexive the dump has",
    () =>
      Effect.gen(function* () {
        const db = yield* imported;
        assert.deepStrictEqual(entriesOf(db, "beidzās"), ["beigties VERB"]);
        assert.deepStrictEqual(entriesOf(db, "beidzas"), ["beidzas NOUN"]);
        assert.deepStrictEqual(entriesOf(db, "smejas"), ["smieties VERB"]);
        assert.deepStrictEqual(glossesOf(db, "smieties"), ["to laugh"]);
      }).pipe(Effect.scoped),
  );

  it.effect("spells verbal nouns, labelled, with the verb's meaning", () =>
    Effect.gen(function* () {
      const db = yield* imported;
      assert.deepStrictEqual(entriesOf(db, "palikšanas"), ["palikšana NOUN"]);
      assert.deepStrictEqual(glossesOf(db, "palikšana"), [
        "verbal noun of palikt: to remain",
      ]);
      assert.strictEqual(
        featuresOf(db, "palikšana"),
        "Gender=Fem|VerbForm=Vnoun",
      );
      // the stem's s goes into the š; a reflexive takes -šanās
      assert.deepStrictEqual(entriesOf(db, "ēšanu"), ["ēšana NOUN"]);
      assert.deepStrictEqual(entriesOf(db, "sākšanos"), ["sākšanās NOUN"]);
      assert.deepStrictEqual(glossesOf(db, "sākšanās"), [
        "verbal noun of sākties: to begin, to start",
      ]);
      // the dump's own verbal noun stays as it is
      assert.deepStrictEqual(glossesOf(db, "runāšana"), ["speech"]);
    }).pipe(Effect.scoped),
  );

  it.effect(
    "spells participles from the headword line's present and past",
    () =>
      Effect.gen(function* () {
        const db = yield* imported;
        // past active: k turns c in the lemma only
        for (const form of ["palicis", "palikuša", "palikušas", "palikusi"]) {
          assert.deepStrictEqual(entriesOf(db, form), ["palicis ADJ"], form);
        }
        assert.deepStrictEqual(glossesOf(db, "palicis"), [
          "past active participle (having done) of palikt: to remain",
        ]);
        assert.strictEqual(featuresOf(db, "palicis"), "VerbForm=Part");
        assert.deepStrictEqual(entriesOf(db, "paliekoša"), ["paliekošs ADJ"]);
        assert.deepStrictEqual(entriesOf(db, "paliktā"), ["palikts ADJ"]);
        assert.deepStrictEqual(entriesOf(db, "palikdama"), ["palikdams VERB"]);
        assert.deepStrictEqual(entriesOf(db, "paliekot"), ["paliekot VERB"]);
        assert.deepStrictEqual(entriesOf(db, "ēdusi"), ["ēdis ADJ"]);
        // a table's row wins: no `esmošs`
        assert.deepStrictEqual(entriesOf(db, "esošā"), ["esošs ADJ"]);
        assert.deepStrictEqual(entriesOf(db, "esmošs"), []);
      }).pipe(Effect.scoped),
  );

  it.effect("spells agent nouns and diminutives by gender", () =>
    Effect.gen(function* () {
      const db = yield* imported;
      assert.deepStrictEqual(entriesOf(db, "runātāja"), ["runātājs NOUN"]);
      assert.deepStrictEqual(entriesOf(db, "zupiņu"), ["zupiņa NOUN"]);
      assert.deepStrictEqual(glossesOf(db, "zupiņa"), [
        "diminutive (small or dear) of zupa: soup",
      ]);
      assert.strictEqual(featuresOf(db, "zupiņa"), "Degree=Dim|Gender=Fem");
      assert.deepStrictEqual(entriesOf(db, "rociņa"), ["rociņa NOUN"]);
      assert.deepStrictEqual(entriesOf(db, "galdiņā"), ["galdiņš NOUN"]);
      // -is takes -ītis, not the -s rule's -iņš
      assert.deepStrictEqual(entriesOf(db, "brālītim"), ["brālītis NOUN"]);
      assert.deepStrictEqual(entriesOf(db, "brāliņš"), []);
    }).pipe(Effect.scoped),
  );

  it.effect("spells the debitive from the present's third person", () =>
    Effect.gen(function* () {
      const db = yield* imported;
      assert.deepStrictEqual(entriesOf(db, "jāpaliek"), ["jāpaliek VERB"]);
      assert.deepStrictEqual(glossesOf(db, "jāpaliek"), [
        "must, has to (debitive) of palikt: to remain",
      ]);
      assert.strictEqual(featuresOf(db, "jāpaliek"), "Mood=Nec");
      assert.deepStrictEqual(entriesOf(db, "jārunā"), ["jārunā VERB"]);
      // not from a first person (`jādzirdu`)
      assert.deepStrictEqual(entriesOf(db, "jādzirdu"), []);
    }).pipe(Effect.scoped),
  );

  it.effect("spells comparatives an adjective's page lacks", () =>
    Effect.gen(function* () {
      const db = yield* imported;
      assert.deepStrictEqual(entriesOf(db, "vienkāršāk"), ["vienkāršāks ADJ"]);
      assert.deepStrictEqual(glossesOf(db, "vienkāršāks"), [
        "comparative of vienkāršs: simple",
      ]);
      assert.deepStrictEqual(entriesOf(db, "visvienkāršākā"), [
        "visvienkāršākais ADJ",
      ]);
      // the dump's own comparative stays
      assert.deepStrictEqual(glossesOf(db, "lielāks"), [
        "bigger; comparative degree of liels",
      ]);
    }).pipe(Effect.scoped),
  );

  it.effect("declines a noun whose page has no table", () =>
    Effect.gen(function* () {
      const db = yield* imported;
      assert.deepStrictEqual(entriesOf(db, "arhitektūras"), [
        "arhitektūra NOUN",
      ]);
      assert.deepStrictEqual(entriesOf(db, "patvēruma"), ["patvērums NOUN"]);
      // a feminine -s isn't declined as a masculine one
      assert.deepStrictEqual(entriesOf(db, "sirda"), []);
    }).pipe(Effect.scoped),
  );

  it.effect("doesn't make a verb of the pronoun heading its table's row", () =>
    Effect.gen(function* () {
      const db = yield* imported;
      assert.deepStrictEqual(entriesOf(db, "es"), ["es PRON"]);
    }).pipe(Effect.scoped),
  );
});
