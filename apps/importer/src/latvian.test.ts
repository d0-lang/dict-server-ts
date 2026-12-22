import { FormSource } from "@dict/core/schema";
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
  // Old lines of words the importer spells itself don't stand in for them,
  // nor take a form of theirs.
  {
    word: "sākas",
    pos: "noun",
    senses: [
      {
        glosses: ["origin"],
        raw_glosses: ["(archaic) origin"],
        tags: ["archaic"],
      },
    ],
  },
  {
    word: "sākties",
    pos: "verb",
    senses: [
      {
        glosses: ["to take after"],
        raw_glosses: ["(archaic) to take after"],
        tags: ["archaic"],
      },
    ],
  },
  {
    word: "zupiņa",
    pos: "noun",
    senses: [
      {
        glosses: ["broth"],
        raw_glosses: ["(obsolete) broth"],
        tags: ["obsolete"],
      },
    ],
  },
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
      row("sāktu", "conditional", "present"),
      row("sākts", "participle", "passive", "past"),
      row("sākdams", "error-unrecognized-form", "participle"),
    ],
    senses: [{ glosses: ["to begin, to start"] }],
  },
  // A verb split over two dump lines, each with its own rows.
  {
    word: "mazgāt",
    pos: "verb",
    forms: [row("mazgā", "indicative", "present", "second-person", "singular")],
    senses: [{ glosses: ["to wash"] }],
  },
  {
    word: "mazgāt",
    pos: "verb",
    etymology_number: 2,
    forms: [row("mazgāja", "indicative", "past", "singular", "third-person")],
    senses: [{ glosses: ["to wash"] }],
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
    forms: [
      row("smejas", "indicative", "present", "singular", "third-person"),
      row("smējos", "first-person", "indicative", "past", "singular"),
    ],
    senses: [{ glosses: ["to laugh"] }],
  },
  { word: "es", pos: "pron", senses: [{ glosses: ["I"] }] },
  {
    word: "sākdams",
    pos: "verb",
    senses: [
      { glosses: ["beginning; adverbial present active participle of sākt"] },
    ],
  },
  // A dump page for a participle with a meaning of its own, and no forms.
  {
    word: "palikdams",
    pos: "verb",
    senses: [
      { glosses: ["remaining; adverbial present active participle of palikt"] },
      { glosses: ["left over"] },
    ],
  },
  // Without a table, `-st` doesn't tell whether -dams follows an s or a z.
  { word: "grūst", pos: "verb", senses: [{ glosses: ["to push"] }] },
  // `ceļot` "to travel" is a verb of its own, and also `celt`'s -ot form.
  {
    word: "celt",
    pos: "verb",
    forms: [row("ceļot", "error-unrecognized-form", "participle")],
    senses: [{ glosses: ["to lift"] }],
  },
  {
    word: "ceļot",
    pos: "verb",
    forms: [head("ceļoju", "present"), head("ceļoju", "past")],
    senses: [{ glosses: ["to travel"] }],
  },
  {
    word: "ceļot",
    pos: "verb",
    senses: [
      { glosses: ["lifting; adverbial present active participle of celt"] },
    ],
  },
  // An -ot page of the dump: other words are spelled from it too, but it
  // conjugates nothing of its own.
  {
    word: "paliekot",
    pos: "verb",
    senses: [
      { glosses: ["remaining; adverbial present active participle of palikt"] },
    ],
  },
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
  // A dump page for a participle's declined form links it to the verb.
  {
    word: "palikušais",
    pos: "verb",
    senses: [
      {
        glosses: ["definite past active participle of palikt"],
        tags: ["form-of"],
        form_of: [{ word: "palikt" }],
      },
    ],
  },
  // A verb without a table: its conditional's page links it, though `-tu`
  // is a case of the participle `palikts` too.
  {
    word: "paliktu",
    pos: "verb",
    senses: [
      {
        glosses: ["conditional of palikt"],
        tags: ["form-of"],
        form_of: [{ word: "palikt" }],
      },
    ],
  },
  // A declined form of `palikts` another word has (made up): found as that
  // word, so never by its ending, and the verb's link stays.
  {
    word: "paliktis",
    pos: "noun",
    forms: [row("palikti", "nominative", "plural")],
    senses: [masculine("[a made-up noun]")],
  },
  {
    word: "palikti",
    pos: "verb",
    senses: [
      {
        glosses: ["plural of past passive participle of palikt"],
        tags: ["form-of"],
        form_of: [{ word: "palikt" }],
      },
    ],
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
  // A name spelled as a diminutive keeps no word from it.
  { word: "Zupiņa", pos: "name", senses: [{ glosses: ["a lake"] }] },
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
  // An adverb's own comparative; `ļoti` has no degrees.
  { word: "labi", pos: "adv", senses: [{ glosses: ["well"] }] },
  { word: "labs", pos: "adj", senses: [{ glosses: ["good"] }] },
  { word: "klusu", pos: "adv", senses: [{ glosses: ["quietly"] }] },
  { word: "maz", pos: "adv", senses: [{ glosses: ["few, little"] }] },
  { word: "daudz", pos: "adv", senses: [{ glosses: ["many, much"] }] },
  {
    word: "ļoti",
    pos: "adv",
    tags: ["not-comparable"],
    senses: [{ glosses: ["very"] }],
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
       WHERE f.form = ? AND f.source <> ${FormSource.Spelled} ORDER BY e.id`,
    )
    .all(form)
    .map((r) => `${r.lemma} ${r.pos}`);

const glossesOf = (db: Database, lemma: string) =>
  db
    .query<{ glosses: string }, [string]>(
      `SELECT s.glosses FROM senses s JOIN entries e ON e.id = s.entry_id
       WHERE e.lemma = ? AND coalesce(e.features, '') NOT LIKE '%Mood=%'
       ORDER BY s.idx`,
    )
    .all(lemma)
    .flatMap((r) => JSON.parse(r.glosses) as Array<string>);

const featuresOf = (db: Database, lemma: string) =>
  db
    .query<{ features: string | null }, [string]>(
      "SELECT features FROM entries WHERE lemma = ?",
    )
    .get(lemma)?.features;

/** What a lookup of `form` shows of each entry's grammar. */
const featuresByForm = (db: Database, form: string) =>
  db
    .query<{ features: string | null }, [string]>(
      `SELECT e.features FROM forms f JOIN entries e ON e.id = f.entry_id
       WHERE f.form = ? AND f.source <> ${FormSource.Spelled} ORDER BY e.id`,
    )
    .all(form)
    .map((r) => r.features);

const spelledRows = (db: Database, form: string) =>
  db
    .query<{ n: number }, [string]>(
      `SELECT count(*) AS n FROM forms
       WHERE form = ? AND source = ${FormSource.Spelled}`,
    )
    .get(form)!.n;

const seeOf = (db: Database, lemma: string) =>
  db
    .query<{ see: string }, [string]>(
      `SELECT s.see FROM senses s JOIN entries e ON e.id = s.entry_id
       WHERE e.lemma = ? AND s.see IS NOT NULL ORDER BY s.idx`,
    )
    .all(lemma)
    .flatMap((r) => JSON.parse(r.see) as Array<string>);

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

  it.effect("spells a reflexive from every line of its verb", () =>
    Effect.gen(function* () {
      const db = yield* imported;
      // -jies after a vowel (not `mazgāies`)
      assert.deepStrictEqual(entriesOf(db, "mazgājies"), ["mazgāties VERB"]);
      assert.deepStrictEqual(entriesOf(db, "mazgāies"), []);
      // from the second line
      assert.deepStrictEqual(entriesOf(db, "mazgājās"), ["mazgāties VERB"]);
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
        "Gender=Fem|NounClass=Decl4|VerbForm=Vnoun",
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
        assert.deepStrictEqual(entriesOf(db, "palicis"), ["palicis ADJ"]);
        assert.deepStrictEqual(glossesOf(db, "palicis"), [
          "-is form of palikt: to remain",
        ]);
        assert.strictEqual(featuresOf(db, "palicis"), "Participle=PastAct");
        assert.deepStrictEqual(seeOf(db, "palicis"), ["palikt"]);
        assert.deepStrictEqual(entriesOf(db, "paliekošs"), ["paliekošs ADJ"]);
        assert.deepStrictEqual(entriesOf(db, "palikts"), ["palikts ADJ"]);
        assert.deepStrictEqual(entriesOf(db, "palikdams"), ["palikdams VERB"]);
        assert.deepStrictEqual(entriesOf(db, "paliekot"), ["paliekot VERB"]);
        assert.deepStrictEqual(entriesOf(db, "ēdis"), ["ēdis ADJ"]);
        // a reflexive's, on the past's stem with -ies
        assert.deepStrictEqual(entriesOf(db, "smējies"), ["smējies ADJ"]);
        assert.deepStrictEqual(glossesOf(db, "smējies"), [
          "-is form of smieties: to laugh",
        ]);
        // their declined forms aren't stored: lookups find them from the
        // lemma (`declinedEndings`)
        for (const form of ["palikuša", "palikusi", "paliekoša", "paliktā"]) {
          assert.deepStrictEqual(entriesOf(db, form), [], form);
        }
        // a table's row wins: no `esmošs`
        assert.deepStrictEqual(entriesOf(db, "esošs"), ["esošs ADJ"]);
        assert.deepStrictEqual(entriesOf(db, "esmošs"), []);
      }).pipe(Effect.scoped),
  );

  it.effect("spells agent nouns and diminutives by gender", () =>
    Effect.gen(function* () {
      const db = yield* imported;
      assert.deepStrictEqual(entriesOf(db, "runātāja"), ["runātājs NOUN"]);
      assert.deepStrictEqual(entriesOf(db, "zupiņu"), ["zupiņa NOUN"]);
      assert.deepStrictEqual(entriesOf(db, "zupiņa"), [
        "Zupiņa PROPN",
        "zupiņa NOUN",
      ]);
      assert.deepStrictEqual(glossesOf(db, "zupiņa"), [
        "diminutive of zupa: soup",
      ]);
      assert.strictEqual(
        featuresOf(db, "zupiņa"),
        "Degree=Dim|Gender=Fem|NounClass=Decl4",
      );
      assert.deepStrictEqual(entriesOf(db, "rociņa"), ["rociņa NOUN"]);
      assert.deepStrictEqual(entriesOf(db, "galdiņā"), ["galdiņš NOUN"]);
      // -is takes -ītis, not the -s rule's -iņš
      assert.deepStrictEqual(entriesOf(db, "brālītim"), ["brālītis NOUN"]);
      assert.deepStrictEqual(entriesOf(db, "brāliņš"), []);
    }).pipe(Effect.scoped),
  );

  it.effect("shows the verb for its debitive, labelled", () =>
    Effect.gen(function* () {
      const db = yield* imported;
      // from the present's third person, not the first (`jādzirdu`)
      assert.deepStrictEqual(entriesOf(db, "jāpaliek"), ["palikt VERB"]);
      assert.deepStrictEqual(featuresByForm(db, "jāpaliek"), ["Mood=Nec"]);
      assert.deepStrictEqual(entriesOf(db, "jārunā"), ["runāt VERB"]);
      assert.deepStrictEqual(entriesOf(db, "jādzirdu"), []);
      // the verb itself doesn't get the label
      assert.deepStrictEqual(featuresByForm(db, "palikt"), [null]);
    }).pipe(Effect.scoped),
  );

  it.effect("shows a spelled word in place of its verb", () =>
    Effect.gen(function* () {
      const db = yield* imported;
      // the verb's table lists `sākts`; the row stays for phrase matching
      assert.deepStrictEqual(entriesOf(db, "sākts"), ["sākts ADJ"]);
      assert.strictEqual(spelledRows(db, "sākts"), 1);
      // `sāktu` is the verb's conditional as well, so the verb stays
      assert.deepStrictEqual(entriesOf(db, "sāktu"), [
        "sākt VERB",
        "sākts ADJ",
      ]);
    }).pipe(Effect.scoped),
  );

  it.effect(
    "labels the dump's own participle entry, with the short sense",
    () =>
      Effect.gen(function* () {
        const db = yield* imported;
        assert.deepStrictEqual(entriesOf(db, "sākdams"), ["sākdams VERB"]);
        assert.deepStrictEqual(glossesOf(db, "sākdams"), [
          "-dams form of sākt: to begin, to start",
        ]);
        assert.strictEqual(featuresOf(db, "sākdams"), "Participle=Semi");
      }).pipe(Effect.scoped),
  );

  it.effect("keeps the other senses of a dump participle", () =>
    Effect.gen(function* () {
      const db = yield* imported;
      assert.deepStrictEqual(glossesOf(db, "palikdams"), [
        "-dams form of palikt: to remain",
        "left over",
      ]);
    }).pipe(Effect.scoped),
  );

  it.effect("takes a participle's declined form from the verb, unstored", () =>
    Effect.gen(function* () {
      const db = yield* imported;
      // the dump links `palikušais` to `palikt`; lookups skip that row, and
      // find `palicis` by its ending
      assert.deepStrictEqual(entriesOf(db, "palikušais"), []);
      assert.strictEqual(spelledRows(db, "palikušais"), 1);
    }).pipe(Effect.scoped),
  );

  it.effect("leaves a verb the declined forms that are its own first", () =>
    Effect.gen(function* () {
      const db = yield* imported;
      // `paliktu` "would stay", though also a case of `palikts`
      assert.deepStrictEqual(entriesOf(db, "paliktu"), ["palikt VERB"]);
      // another word has `palikti`: the ending rule never runs for it
      assert.deepStrictEqual(entriesOf(db, "palikti"), [
        "palikt VERB",
        "paliktis NOUN",
      ]);
    }).pipe(Effect.scoped),
  );

  it.effect(
    "gives a reflexive its conditional, before the participle spelled alike",
    () =>
      Effect.gen(function* () {
        const db = yield* imported;
        // `sāktos` "would begin", and a case of `sākts` "begun"
        assert.deepStrictEqual(entriesOf(db, "sāktos"), [
          "sākties VERB",
          "sākts ADJ",
        ]);
      }).pipe(Effect.scoped),
  );

  it.effect("spells no -dams for a verb in -st without a table", () =>
    Effect.gen(function* () {
      const db = yield* imported;
      assert.deepStrictEqual(entriesOf(db, "grūsdams"), []);
      // its other spelled words stay
      assert.deepStrictEqual(entriesOf(db, "grūšana"), ["grūšana NOUN"]);
    }).pipe(Effect.scoped),
  );

  it.effect("doesn't label a verb of its own as a participle", () =>
    Effect.gen(function* () {
      const db = yield* imported;
      assert.include(glossesOf(db, "ceļot"), "to travel");
      // a participle's own page is still labelled
      assert.strictEqual(featuresOf(db, "paliekot"), "Participle=Conv");
      assert.deepStrictEqual(
        featuresByForm(db, "ceļot").filter((features) => features !== null),
        [],
      );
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

  it.effect("spells an adverb's comparative from the adverb", () =>
    Effect.gen(function* () {
      const db = yield* imported;
      // not `labāks` "better", the adjective's, which has its other forms
      assert.deepStrictEqual(entriesOf(db, "labāk"), ["labāk ADV"]);
      assert.deepStrictEqual(entriesOf(db, "labākā"), ["labāks ADJ"]);
      assert.deepStrictEqual(glossesOf(db, "labāk"), [
        "comparative of labi: well",
      ]);
      assert.deepStrictEqual(seeOf(db, "labāk"), ["labi"]);
      assert.deepStrictEqual(glossesOf(db, "vislabāk"), [
        "superlative of labi: well",
      ]);
      assert.deepStrictEqual(entriesOf(db, "klusāk"), ["klusāk ADV"]);
      assert.deepStrictEqual(entriesOf(db, "mazāk"), ["mazāk ADV"]);
      assert.deepStrictEqual(entriesOf(db, "daudzāk"), []);
      assert.deepStrictEqual(entriesOf(db, "ļotāk"), []);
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
