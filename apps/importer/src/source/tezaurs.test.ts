import { FormSource } from "@dict/core/schema";
import { assert, describe, it } from "@effect/vitest";
import { Database } from "bun:sqlite";
import { Effect } from "effect";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importWiktextract } from "../Importer.ts";
import { makeZip } from "./krdictFixture.ts";
import {
  formTags,
  classTags,
  readTezaurs,
  type Tezaurs,
  tezaursPageUrl,
  tezaursReader,
  withTezaursClass,
  withTezaursForms,
} from "./tezaurs.ts";
import type { WiktextractEntry } from "./wiktextract.ts";

const grams = (values: Record<string, string>) =>
  Object.entries(values)
    .map(([type, value]) => `      <gram type="${type}">${value}</gram>`)
    .join("\n");

const form = (
  orth: string,
  values: Record<string, string>,
  type = "inflection",
) => `    <form type="${type}">
     <orth>${orth}</orth>
     <gramGrp type="properties">
${grams(values)}
     </gramGrp>
    </form>`;

const entry = (
  lemma: string,
  own: Record<string, string>,
  forms: ReadonlyArray<string>,
  id = `${lemma}__1`,
) => `  <entry type="supplemental">
   <form>
    <ref>
     <ptr target="tezaurs_2026_3__${id}__lexeme_1"/>
    </ref>
    <orth type="lemma">${lemma}</orth>
    <gramGrp type="properties">
${grams(own)}
    </gramGrp>
${forms.join("\n")}
   </form>
  </entry>`;

const VERB = { Vārdšķira: "Darbības vārds", Noliegums: "Nē" };
const participle = (extra: Record<string, string>) => ({
  Izteiksme: "Divdabis",
  Dzimte: "Vīriešu",
  Locījums: "Nominatīvs",
  Skaitlis: "Vienskaitlis",
  Noteiktība: "Nenoteiktā",
  Pakāpe: "Pamata",
  Noliegums: "Nē",
  ...extra,
});

/** A trimmed word forms file, as Tēzaurs writes it. */
const FILE = `<?xml version="1.0" encoding="UTF-8"?>
<TEI xmlns="http://www.tei-c.org/ns/1.0">
 <teiHeader>
  <fileDesc>
   <titleStmt>
    <title>Dictionary and Thesaurus of Latvian</title>
   </titleStmt>
   <editionStmt>
    <edition>
     <title>Summer 2026</title>
    </edition>
   </editionStmt>
  </fileDesc>
 </teiHeader>
 <standOff>
${entry("runāt", { ...VERB, Konjugācija: "2" }, [
  form("runāt", {
    Izteiksme: "Nenoteiksme",
    Persona: "Nepiemīt",
    Noliegums: "Nē",
  }),
  form("runāju", {
    Izteiksme: "Īstenības",
    Kārta: "Darāmā",
    Laiks: "Tagadne",
    Persona: "1",
    Skaitlis: "Vienskaitlis",
    Noliegums: "Nē",
  }),
  form("nerunāju", {
    Izteiksme: "Īstenības",
    Laiks: "Tagadne",
    Persona: "1",
    Skaitlis: "Vienskaitlis",
    Noliegums: "Jā",
  }),
  form("runātu", { Izteiksme: "Vēlējuma", Laiks: "Nepiemīt", Noliegums: "Nē" }),
  form("runāts", participle({ Kārta: "Ciešamā", Laiks: "Pagātne" })),
  form(
    "runātā",
    participle({ Kārta: "Ciešamā", Laiks: "Pagātne", Locījums: "Lokatīvs" }),
  ),
  form(
    "runātākais",
    participle({ Kārta: "Ciešamā", Laiks: "Pagātne", Pakāpe: "Pārākā" }),
  ),
  form(
    "runādams",
    participle({
      Kārta: "Nepiemīt",
      Laiks: "Nepiemīt",
      Noteiktība: "Nepiemīt",
      Pakāpe: "Nepiemīt",
    }),
  ),
  form(
    "runātāji",
    { Vārdšķira: "Lietvārds", Dzimte: "Sieviešu" },
    "derivative",
  ),
])}
${entry("būt", { ...VERB, Konjugācija: "Nekārtns" }, [
  form("esmu", {
    Izteiksme: "Īstenības",
    Laiks: "Tagadne",
    Persona: "1",
    Skaitlis: "Vienskaitlis",
    Noliegums: "Nē",
  }),
  form("biju", {
    Izteiksme: "Īstenības",
    Laiks: "Pagātne",
    Persona: "1",
    Skaitlis: "Vienskaitlis",
    Noliegums: "Nē",
  }),
  form("neesmu", {
    Izteiksme: "Īstenības",
    Laiks: "Tagadne",
    Persona: "1",
    Skaitlis: "Vienskaitlis",
    Noliegums: "Jā",
  }),
  form("ir", {
    Izteiksme: "Īstenības",
    Laiks: "Tagadne",
    Persona: "3",
    Noliegums: "Nē",
  }),
  form("nav", {
    Izteiksme: "Īstenības",
    Laiks: "Tagadne",
    Persona: "3",
    Noliegums: "Jā",
  }),
  form("bija", {
    Izteiksme: "Īstenības",
    Laiks: "Pagātne",
    Persona: "3",
    Noliegums: "Nē",
  }),
  form("bij", {
    Izteiksme: "Īstenības",
    Laiks: "Pagātne",
    Persona: "3",
    Noliegums: "Nē",
  }),
])}
${entry("nekas", { Vārdšķira: "Vietniekvārds", Noliegums: "Nē" }, [
  form("neko", { Locījums: "Akuzatīvs", Noliegums: "Jā" }),
])}
${entry(
  "galds",
  { Vārdšķira: "Lietvārds", Dzimte: "Vīriešu", Deklinācija: "1" },
  [
    form("galds", {
      Locījums: "Nominatīvs",
      Skaitlis: "Vienskaitlis",
      Dzimte: "Vīriešu",
    }),
    form("galda", {
      Locījums: "Ģenitīvs",
      Skaitlis: "Vienskaitlis",
      Dzimte: "Vīriešu",
    }),
    form("galdi", {
      Locījums: "Nominatīvs",
      Skaitlis: "Daudzskaitlis",
      Dzimte: "Vīriešu",
    }),
  ],
)}
${entry(
  "Juta",
  { Vārdšķira: "Lietvārds", Lietvārda_tips: "Īpašvārds", Dzimte: "Sieviešu" },
  [
    form("Juta", { Locījums: "Nominatīvs", Skaitlis: "Vienskaitlis" }),
    form("Jutas", { Locījums: "Ģenitīvs", Skaitlis: "Vienskaitlis" }),
    form("Jutās", { Locījums: "Lokatīvs", Skaitlis: "Daudzskaitlis" }),
  ],
)}
${entry("R&amp;D", { Vārdšķira: "Saīsinājums" }, [form("R&amp;D", {})])}
 </standOff>
</TEI>
`;

const read = (): Tezaurs => {
  const reader = tezaursReader();
  for (const line of FILE.split("\n")) reader.line(line);
  return reader.result();
};

const rows = (tezaurs: Tezaurs, lemma: string) =>
  (tezaurs.words.get(lemma) ?? []).flatMap((word) =>
    word.forms.map((row) => `${row.form} ${(row.tags ?? []).join(" ")}`),
  );

describe("Tēzaurs", () => {
  it("reads the edition and each word with its part of speech and gender", () => {
    const tezaurs = read();
    assert.strictEqual(tezaurs.edition, "Summer 2026");
    assert.deepStrictEqual(
      [...tezaurs.words.values()].flat().map(({ lemma, pos, gender }) => ({
        lemma,
        pos,
        gender,
      })),
      [
        // a derivative's gender is not the verb's
        { lemma: "runāt", pos: "VERB", gender: undefined },
        { lemma: "būt", pos: "VERB", gender: undefined },
        { lemma: "nekas", pos: "PRON", gender: undefined },
        { lemma: "galds", pos: "NOUN", gender: "masculine" },
        { lemma: "Juta", pos: "PROPN", gender: "feminine" },
      ],
    );
  });

  it("gives a line of its own dictionary the forms of its entry", () => {
    const present = (stem: string) => [
      form(stem, {
        Izteiksme: "Īstenības",
        Laiks: "Tagadne",
        Persona: "3",
        Noliegums: "Nē",
      }),
    ];
    const reader = tezaursReader();
    for (const text of [
      entry("patikt", VERB, present("patiek"), "patikt__2"),
      entry("patikt", VERB, present("patīk"), "patikt__1"),
      // an entry whose headword is another form (`aknas` of `akna`)
      entry("tīkt", VERB, present("tīk"), "tīkties__1"),
      entry("tīkt", VERB, present("tīkst"), "tīkt__1"),
    ]) {
      text.split("\n").forEach(reader.line);
    }
    const formsOf = (word: string, page?: string) =>
      withTezaursForms(
        reader.result(),
        line(
          word,
          "verb",
          page === undefined
            ? {}
            : { page_url: tezaursPageUrl(`tezaurs_2026_3__${page}`) },
        ),
      ).forms?.map(({ form }) => form);
    assert.deepStrictEqual(formsOf("patikt", "patikt__1"), ["patīk"]);
    assert.deepStrictEqual(formsOf("patikt", "patikt__2"), ["patiek"]);
    assert.deepStrictEqual(formsOf("tīkt", "tīkties__1"), ["tīk"]);
    // an entry without forms, and a line of Wiktionary's
    assert.deepStrictEqual(formsOf("patikt", "patikt__3"), ["patiek", "patīk"]);
    assert.deepStrictEqual(formsOf("patikt"), ["patiek", "patīk"]);
  });

  it("keeps a negated form only when it is not ne and another form", () => {
    assert.deepStrictEqual(rows(read(), "būt"), [
      "esmu indicative present first-person singular",
      "biju indicative past first-person singular",
      "ir indicative present third-person",
      "bija indicative past third-person",
      "bij indicative past third-person",
      "nav indicative present third-person",
    ]);
    assert.deepStrictEqual(rows(read(), "nekas"), ["neko accusative"]);
  });

  it("keeps a table's forms, not negated ones, declined participles or comparatives", () => {
    assert.deepStrictEqual(rows(read(), "runāt"), [
      "runāt infinitive",
      "runāju indicative present first-person singular",
      "runātu conditional present",
      "runāts participle passive past",
      "runādams participle",
    ]);
    assert.deepStrictEqual(rows(read(), "galds"), [
      "galds nominative singular masculine",
      "galda genitive singular masculine",
      "galdi nominative plural masculine",
    ]);
  });

  it("tags each kind of participle as a table row does", () => {
    const tags = (Kārta: string, Laiks: string) =>
      formTags(participle({ Kārta, Laiks }))?.join(" ");
    assert.strictEqual(tags("Darāmā", "Tagadne"), "participle active present");
    assert.strictEqual(
      tags("Ciešamā", "Tagadne"),
      "participle passive present",
    );
    assert.strictEqual(tags("Darāmā", "Pagātne"), "participle active past");
    assert.strictEqual(
      formTags({ Izteiksme: "Vajadzības", Noliegums: "Nē" })?.join(" "),
      "debitive indicative",
    );
  });

  it("reads the file from its zip, zip64 too", async () => {
    const dir = await mkdtemp(join(tmpdir(), "dict-tezaurs-"));
    // Comments that hold an end record of an empty archive, within them and
    // at their end.
    const comments = [4, 8].map((at) => {
      const comment = new Uint8Array(30);
      new DataView(comment.buffer).setUint32(at, 0x06054b50, true);
      return comment;
    });
    try {
      for (const [zip64, comment] of [false, true].flatMap((zip64) =>
        comments.map((comment) => [zip64, comment] as const),
      )) {
        const path = join(dir, `forms-${zip64}.zip`);
        await writeFile(
          path,
          makeZip(
            [
              { name: "readme.txt", text: "not this one" },
              { name: "tezaurs_2026_3_wordforms_tei.xml", text: FILE },
            ],
            { zip64, comment },
          ),
        );
        const tezaurs = await readTezaurs(path);
        assert.strictEqual(tezaurs.edition, "Summer 2026");
        assert.deepStrictEqual(rows(tezaurs, "galds").length, 3);
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

const line = (
  word: string,
  pos: string,
  extra: Partial<WiktextractEntry> = {},
): WiktextractEntry => ({
  word,
  pos,
  lang_code: "lv",
  senses: [{ glosses: ["[a meaning]"] }],
  ...extra,
});

const forms = (raw: WiktextractEntry) =>
  (raw.forms ?? []).map((row) => row.form);

describe("Tēzaurs' forms on Wiktionary lines", () => {
  it("gives a line without a table the word's forms", () => {
    const raw = line("runāt", "verb", {
      forms: [{ form: "runāju", tags: ["present"] }],
    });
    assert.deepStrictEqual(forms(withTezaursForms(read(), raw)), [
      "runāju",
      "runāt",
      "runāju",
      "runātu",
      "runāts",
      "runādams",
    ]);
  });

  it("leaves a line with a table as it is but for other spellings of its forms", () => {
    const raw = line("galds", "noun", {
      forms: [
        { form: "galdi", tags: ["nominative", "plural"], source: "declension" },
      ],
    });
    assert.strictEqual(withTezaursForms(read(), raw), raw);
    // `bij` is tagged as `bija`, with less; `nav` is negated
    const verb = line("būt", "verb", {
      forms: [
        {
          form: "bija",
          tags: ["indicative", "past", "singular", "third-person"],
          source: "conjugation",
        },
        {
          form: "ir",
          tags: ["indicative", "present", "third-person"],
          source: "conjugation",
        },
      ],
    });
    assert.deepStrictEqual(forms(withTezaursForms(read(), verb)), [
      "bija",
      "ir",
      "bij",
    ]);
  });

  it("gives none to a form's line, or another part of speech or gender", () => {
    const tezaurs = read();
    const formOf = line("runāt", "verb", {
      senses: [{ glosses: ["form of x"], form_of: [{ word: "x" }] }],
    });
    assert.strictEqual(withTezaursForms(tezaurs, formOf), formOf);
    const adjective = line("galds", "adj");
    assert.strictEqual(withTezaursForms(tezaurs, adjective), adjective);
    const feminine = line("galds", "noun", {
      senses: [{ glosses: ["[a meaning]"], tags: ["feminine"] }],
    });
    assert.strictEqual(withTezaursForms(tezaurs, feminine), feminine);
  });

  it("gives none to an untagged form's line, or a grammar file's word", () => {
    const tezaurs = read();
    const untagged = line("galds", "noun", {
      senses: [{ glosses: ["table; genitive singular masculine of galdi"] }],
    });
    assert.strictEqual(withTezaursForms(tezaurs, untagged), untagged);
    const listed = line("galds", "noun");
    assert.strictEqual(
      withTezaursForms(tezaurs, listed, new Set(["galds"])),
      listed,
    );
    assert.notStrictEqual(
      withTezaursForms(tezaurs, listed, new Set(["galdi"])),
      listed,
    );
  });

  it("gives a name its singular forms only", () => {
    assert.deepStrictEqual(
      forms(withTezaursForms(read(), line("Juta", "name"))),
      ["Juta", "Jutas"],
    );
    // and beside its own table no plural it leaves out
    const table = line("Juta", "name", {
      forms: [
        {
          form: "Juta",
          tags: ["nominative", "singular"],
          source: "declension",
        },
        { form: "Jutos", tags: ["locative", "plural"], source: "declension" },
      ],
    });
    assert.deepStrictEqual(forms(withTezaursForms(read(), table)), [
      "Juta",
      "Jutos",
    ]);
  });

  it("gives a name none of the forms a common word has", () => {
    const row = (form: string) => ({ form, tags: ["singular"] });
    const tezaurs: Tezaurs = {
      edition: "",
      words: new Map([
        ["maijs", [{ lemma: "maijs", pos: "NOUN", forms: [row("maijā")] }]],
        [
          "Maija",
          [
            {
              lemma: "Maija",
              pos: "PROPN",
              forms: [row("Maija"), row("Maijas"), row("Maijā")],
            },
          ],
        ],
      ]),
    };
    assert.deepStrictEqual(
      forms(withTezaursForms(tezaurs, line("Maija", "name"))),
      ["Maija", "Maijas"],
    );
  });
});

describe("Tēzaurs' classes", () => {
  it("tags a noun's declension and a verb's conjugation, and Tēzaurs' other classes", () => {
    const noun = { Vārdšķira: "Lietvārds" };
    assert.deepStrictEqual(
      classTags({
        ...noun,
        Deklinācija: "6",
        Leksēmas_pamatformas_īpatnības: "Daudzskaitlis",
      }),
      ["declension-6", "plural-only"],
    );
    assert.deepStrictEqual(classTags({ ...noun, Deklinācija: "Ģenitīvenis" }), [
      "genitive-only",
    ]);
    assert.deepStrictEqual(
      classTags({ ...noun, Deklinācija: "Atgriezenisks" }),
      ["reflexive-declension"],
    );
    assert.deepStrictEqual(classTags({ ...noun, Deklinācija: "Nepiemīt" }), [
      "indeclinable-noun",
    ]);
    assert.deepStrictEqual(classTags({ ...VERB, Konjugācija: "3" }), [
      "conjugation-3",
    ]);
    assert.deepStrictEqual(classTags({ ...VERB, Konjugācija: "Nekārtns" }), [
      "irregular-conjugation",
    ]);
    assert.deepStrictEqual(
      classTags({ Vārdšķira: "Apstākļa vārds", Pakāpe: "Nepiemīt" }),
      ["not-comparable"],
    );
    // an adjective's declension isn't a class
    assert.deepStrictEqual(
      classTags({ Vārdšķira: "Īpašības vārds", Deklinācija: "Nepiemīt" }),
      [],
    );
  });

  it("gives a Wiktionary line its word's class, where the line says none", () => {
    const tags = (raw: WiktextractEntry) => withTezaursClass(read(), raw).tags;
    assert.deepStrictEqual(tags(line("galds", "noun")), ["declension-1"]);
    assert.deepStrictEqual(tags(line("būt", "verb")), [
      "irregular-conjugation",
    ]);
    // Wiktionary's own declension stays
    const tagged = line("galds", "noun", {
      senses: [{ glosses: ["table"], tags: ["declension-1"] }],
    });
    assert.strictEqual(withTezaursClass(read(), tagged), tagged);
    // and a plural lemma is added to it
    const plural: Tezaurs = {
      edition: "",
      words: new Map([
        [
          "durvis",
          [
            {
              lemma: "durvis",
              pos: "NOUN",
              tags: ["declension-6", "plural-only"],
              forms: [],
            },
          ],
        ],
      ]),
    };
    assert.deepStrictEqual(
      withTezaursClass(
        plural,
        line("durvis", "noun", {
          senses: [{ glosses: ["door"], tags: ["declension-5"] }],
        }),
      ).tags,
      ["plural-only"],
    );
    // and so does a form's line
    const formLine = line("galds", "noun", {
      senses: [
        { glosses: ["genitive singular of galdiņš"], tags: ["form-of"] },
      ],
    });
    assert.strictEqual(withTezaursClass(read(), formLine), formLine);
    // not a word's line with a form's sense too (`zināt`, also "you know")
    const both = line("galds", "noun", {
      senses: [
        { glosses: ["genitive singular of galdiņš"], tags: ["form-of"] },
        { glosses: ["table"] },
      ],
    });
    assert.deepStrictEqual(withTezaursClass(read(), both).tags, [
      "declension-1",
    ]);
  });
});

describe("an import with Tēzaurs", () => {
  it.effect("finds a verb by Tēzaurs' forms, and spells its participles", () =>
    Effect.acquireRelease(
      Effect.promise(() => mkdtemp(join(tmpdir(), "dict-lv-tezaurs-"))),
      (dir) => Effect.promise(() => rm(dir, { recursive: true, force: true })),
    ).pipe(
      Effect.flatMap((dir) =>
        Effect.gen(function* () {
          const input = join(dir, "lv.jsonl");
          const tezaurs = join(dir, "tezaurs.zip");
          const out = join(dir, "lv.sqlite");
          yield* Effect.promise(() =>
            Promise.all([
              writeFile(
                input,
                [
                  line("runāt", "verb", {
                    senses: [{ glosses: ["to speak"] }],
                  }),
                  line("būt", "verb", { senses: [{ glosses: ["to be"] }] }),
                  line("galds", "noun", {
                    senses: [{ glosses: ["table"] }],
                  }),
                ]
                  .map((raw) => JSON.stringify(raw) + "\n")
                  .join(""),
              ),
              writeFile(
                tezaurs,
                makeZip([
                  { name: "tezaurs_2026_3_wordforms_tei.xml", text: FILE },
                ]),
              ),
            ]),
          );
          yield* importWiktextract({
            lang: "lv",
            input,
            out,
            grammar: [],
            tezaurs,
          });
          const db = new Database(out, { readonly: true });
          const entries = (form: string) =>
            db
              .query<{ lemma: string; pos: string }, [string]>(
                `SELECT e.lemma, e.pos FROM forms f JOIN entries e ON e.id = f.entry_id
                 WHERE f.form = ? AND f.source <> ${FormSource.Spelled} ORDER BY e.id`,
              )
              .all(form)
              .map((r) => `${r.lemma} ${r.pos}`);
          assert.deepStrictEqual(entries("runāju"), ["runāt VERB"]);
          assert.deepStrictEqual(entries("runāts"), ["runāts ADJ"]);
          assert.deepStrictEqual(entries("runādams"), ["runādams VERB"]);
          // a negated form is the negation and the word, at lookup
          assert.deepStrictEqual(entries("nerunāju"), []);
          // each word's class, and an irregular verb's present and past
          const head = (lemma: string) =>
            db
              .query<
                { features: string | null; parts: string | null },
                [string]
              >(
                "SELECT features, principal_parts AS parts FROM entries WHERE lemma = ?",
              )
              .get(lemma);
          assert.deepStrictEqual(head("runāt"), {
            features: "VerbClass=Conj2",
            parts: null,
          });
          assert.deepStrictEqual(head("būt"), {
            features: "VerbClass=Irreg",
            parts: JSON.stringify(["ir", "bija"]),
          });
          assert.deepStrictEqual(head("galds"), {
            features: "NounClass=Decl1",
            parts: null,
          });
          assert.strictEqual(
            db
              .query<{ value: string }, []>(
                "SELECT value FROM meta WHERE key = 'tezaurs'",
              )
              .get()?.value,
            "Summer 2026",
          );
          db.close();
        }),
      ),
      Effect.scoped,
    ),
  );
});
