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
  phraseSpellings,
  tezaursDictionaryReader,
  tezaursLines,
} from "./tezaursDictionary.ts";
import { tezaursPageUrl } from "./tezaurs.ts";
import type { WiktextractEntry } from "./wiktextract.ts";

const props = (grams: Record<string, string>) =>
  Object.keys(grams).length === 0
    ? ""
    : `          <gramGrp>
            <gramGrp type="properties">
${Object.entries(grams)
  .map(([type, value]) => `              <gram type="${type}">${value}</gram>`)
  .join("\n")}
            </gramGrp>
          </gramGrp>`;

type Sense = {
  readonly def: string;
  readonly grams?: Record<string, string>;
  readonly rare?: boolean;
  readonly examples?: ReadonlyArray<string>;
  readonly hidden?: ReadonlyArray<string>;
  readonly senses?: ReadonlyArray<Sense>;
};

const sense = (
  s: Sense,
  n: number,
): string => `        <sense xml:id="x__sense_${n}" n="${n}">
${props(s.grams ?? {})}
${
  s.rare
    ? `          <gramGrp>
            <gramGrp type="Vispārīgais_lietojuma_biežums" subtype="Reti">
            </gramGrp>
          </gramGrp>`
    : ""
}
          ${s.def === "" ? "<def/>" : `<def>${s.def}</def>`}
${(s.examples ?? [])
  .map(
    (text) => `          <cit type="example">
            <quote>${text}</quote>
            <bibl>Avots, 2020</bibl>
          </cit>`,
  )
  .join("\n")}
${(s.hidden ?? [])
  .map(
    (text) => `          <cit type="example" rend="hidden">
            <quote>${text}</quote>
          </cit>`,
  )
  .join("\n")}
${(s.senses ?? []).map((child, i) => sense(child, i + 1)).join("\n")}
        </sense>`;

const entry = (
  id: string,
  lemma: string,
  grams: Record<string, string>,
  senses: ReadonlyArray<Sense>,
  {
    type = "main",
    hidden = false,
    forms = [],
  }: {
    readonly type?: string;
    readonly hidden?: boolean;
    // a form's kind, spelling, and whether it is marked rare
    readonly forms?: ReadonlyArray<readonly [string, string, "rare"?]>;
  } = {},
) => `      <entry xml:id="tezaurs_2026_3__${id}" sortKey="${lemma}" n="${id.split("__").at(-1)}" type="${type}"${hidden ? ' rend="hidden"' : ""}>
        <form xml:id="tezaurs_2026_3__${id}__lexeme_1" type="lemma">
          <orth type="lemma">${lemma}</orth>
${props(grams)}
        </form>
${forms
  .map(
    ([
      kind,
      orth,
      rare,
    ]) => `        <form xml:id="tezaurs_2026_3__${id}__lexeme_2" type="${kind}">
          <orth type="lemma">${orth}</orth>${
            rare === undefined
              ? ""
              : `
          <gramGrp>
            <gramGrp type="Vispārīgais_lietojuma_biežums" subtype="Reti">
            </gramGrp>
          </gramGrp>`
          }
        </form>`,
  )
  .join("\n")}
${senses.map((s, i) => sense(s, i + 1)).join("\n")}
        <listBibl>
          <bibl corresp="#LLVV"/>
        </listBibl>
      </entry>`;

const VERB = { Vārdšķira: "Darbības vārds" };
const NOUN_F = { Vārdšķira: "Lietvārds", Dzimte: "Sieviešu" };
const NOUN_M = { Vārdšķira: "Lietvārds", Dzimte: "Vīriešu" };

const FILE = `<?xml version="1.0" encoding="UTF-8"?>
<TEI xmlns="http://www.tei-c.org/ns/1.0">
  <teiHeader>
    <fileDesc>
      <editionStmt>
        <edition>
          <title>Summer 2026</title>
        </edition>
      </editionStmt>
    </fileDesc>
  </teiHeader>
  <text>
    <body>
${[
  entry("runāt__1", "runāt", { ...VERB, Konjugācija: "2" }, [
    {
      def: "Paust ar valodas skaniskajiem līdzekļiem",
      examples: ["Bērns sāk <anchor/>runāt.", "Viņš <anchor/>runā ( skaļi )."],
      hidden: ["Slēpts korpusa citāts."],
      senses: [
        { def: "" },
        {
          def: "Reproducēt pārraidīto runu (par radiouztvērēju)",
          grams: { Stils: "Pārnestā nozīmē" },
          examples: ["Radio <anchor/>runā.", "Otrs.", "Trešais.", "Ceturtais."],
        },
        { def: "būt tādam, kas ir apguvis runu (3)", rare: true },
      ],
    },
    { def: "koķetēt", grams: { Stils: "Sarunvaloda" } },
    {
      def: "Vecā nozīme",
      grams: { Lietojums: "Novecojis" },
      senses: [{ def: "Vecās nozīmes paveids" }],
    },
  ]),
  entry("māja__1", "māja", { ...NOUN_F, Deklinācija: "4" }, [
    { def: "Ēka, celtne" },
    { def: "Dzīvesvieta" },
  ]),
  entry(
    "mājiņa__1",
    "mājiņa",
    NOUN_F,
    [{ def: "dem. → māja", examples: ["Balta <anchor/>mājiņa."] }],
    {
      forms: [["variant", "mājele"]],
    },
  ),
  entry(
    "dzejnieks__1",
    "dzejnieks",
    NOUN_M,
    // the second, another form of the word itself, as a genus is ("Agaves")
    [{ def: "Dzejas autors" }, { def: "Dzejnieces" }],
    { forms: [["derivative", "dzejniece"]] },
  ),
  // a definition that is another form of a word ("Dzejnieces", a plural)
  entry("poētes__1", "poētes", NOUN_F, [{ def: "Dzejnieces" }]),
  entry("pareizs__1", "pareizs", { Vārdšķira: "Īpašības vārds" }, [
    { def: "tāds, kurā nav kļūdu" },
  ]),
  entry("pareizi__1", "pareizi", { Vārdšķira: "Apstākļa vārds" }, [
    { def: "Pareizs" },
    { def: "Deklamēt" },
  ]),
  entry(
    "tas__1",
    "tas",
    { Vārdšķira: "Vietniekvārds", Dzimte: "Vīriešu" },
    [{ def: "Norāda uz minēto" }],
    {
      forms: [
        ["simple", "tā"],
        ["simple", "tais", "rare"],
      ],
    },
  ),
  entry("ābēle__1", "ābēle", { Lietojums: "Apvidvārds" }, [{ def: "Ābele" }]),
  entry("Dēla__1", "Dēla", { Lietojums: "Vēsturisks" }, [
    { def: "sena pilsēta" },
  ]),
  entry("asteja__1", "asteja", { Joma: "Mitoloģija" }, [
    { def: 'Ezoterismā - "trešā atturēšanās"' },
  ]),
  // a Latin homonym whose definition only names the word itself, numbered
  entry("ara__1", "ara", {}, [{ def: "Papagaiļu ģints putns" }]),
  entry("ara__2", "ara", { Vārdšķira: "Reziduālis" }, [{ def: "ara¹" }], {
    type: "foreign",
  }),
  entry("vīlēšana__1", "vīlēšana", NOUN_F, [
    { def: "Apstrāde ar vīli¹, 100 m² platībā" },
    { def: "Piedalīšanās bandas¹(1) darbībā" },
    { def: "Apvīlēt²" },
    { def: "dem. → māja 1" },
    { def: "Skaitlis, cipars 8; arī rīki 2" },
  ]),
  // the old conjugation is the lemma's lexeme, the living one another
  entry(
    "gulēt__1",
    "gulēt",
    { ...VERB, Lietojums: "Novecojis" },
    [{ def: "būt aizmigušam" }],
    { forms: [["simple", "gulēt"]] },
  ),
  entry("Abēlanēva__1", "Abēlanēva", { Lietvārda_tips: "Īpašvārds" }, [
    { def: "apdzīvota vieta Beļģijā" },
  ]),
  entry("slēpts__1", "slēpts", VERB, [{ def: "Nerādīts" }], { hidden: true }),
  entry(
    "ne-__1",
    "ne-",
    { "Kategorija_(vārda_daļai)": "Priedēklis" },
    [{ def: "savienojumā ar verbu norāda uz noliegumu" }],
    { type: "affix" },
  ),
  entry(
    "-fobija__1",
    "-fobija",
    { "Kategorija_(vārda_daļai)": "Salikteņu daļa" },
    [{ def: "salikteņu daļa ar nozīmi 'bailes'" }],
    { type: "affix" },
  ),
  entry(
    "mwe__5417",
    "(aiz)iet kāda pēdās",
    {},
    [{ def: "sekot kāda paraugam" }],
    { type: "mwe" },
  ),
].join("\n")}
    </body>
  </text>
</TEI>
`;

const read = (text: string) => {
  const reader = tezaursDictionaryReader();
  for (const line of text.split("\n")) reader.line(line);
  return reader.result();
};

const lines = () => tezaursLines(read(FILE).entries);
const line = (word: string): WiktextractEntry => {
  const found = lines().find((l) => l.word === word);
  assert.isDefined(found, word);
  return found!;
};

describe("Tēzaurs' dictionary", () => {
  it("reads the edition", () => {
    assert.strictEqual(read(FILE).edition, "Summer 2026");
  });

  it("links an entry's page on tezaurs.lv", () => {
    assert.strictEqual(
      tezaursPageUrl("tezaurs_2026_3__runāt__1"),
      "https://tezaurs.lv/run%C4%81t:1",
    );
    assert.strictEqual(
      tezaursPageUrl("tezaurs_2026_3__mwe__34136"),
      "https://tezaurs.lv/mwe:34136",
    );
    assert.strictEqual(
      line("runāt").page_url,
      "https://tezaurs.lv/run%C4%81t:1",
    );
  });

  it("tags a word's gender and class", () => {
    assert.deepStrictEqual(line("māja").tags, ["feminine", "declension-4"]);
    assert.deepStrictEqual(line("runāt").tags, ["conjugation-2"]);
    assert.deepStrictEqual(line("dzejnieks").tags, ["masculine"]);
  });

  it("keeps words with a part of speech, terms, regional words, names and prefixes, not old names, hidden entries or other affixes", () => {
    assert.deepStrictEqual(
      lines().map((l) => [l.word, l.pos]),
      [
        ["runāt", "verb"],
        ["māja", "noun"],
        ["mājiņa", "noun"],
        ["dzejnieks", "noun"],
        ["poētes", "noun"],
        ["pareizs", "adj"],
        ["pareizi", "adv"],
        ["tas", "pron"],
        ["ābēle", "unknown"],
        ["asteja", "unknown"],
        ["ara", "unknown"],
        ["vīlēšana", "noun"],
        ["gulēt", "verb"],
        ["Abēlanēva", "untyped-name"],
        ["ne-", "prefix"],
        ["aiziet kāda pēdās", "phrase"],
      ],
    );
  });

  it("writes each subsense as a sense of its own, with its parents' labels, and no empty one", () => {
    assert.deepStrictEqual(
      line("runāt").senses!.map((s) => s.glosses),
      [
        ["Paust ar valodas skaniskajiem līdzekļiem"],
        ["(pārnestā nozīmē) Reproducēt pārraidīto runu (par radiouztvērēju)"],
        ["(reti) būt tādam, kas ir apguvis runu"],
        ["(sarunvaloda) koķetēt"],
        ["(novecojis) Vecā nozīme"],
        ["(novecojis) Vecās nozīmes paveids"],
      ],
    );
    assert.deepStrictEqual(line("runāt").senses![4]!.tags, ["obsolete"]);
    assert.deepStrictEqual(line("ābēle").senses![0]!.tags, ["obsolete"]);
    // a subsense of an old sense is old too
    assert.deepStrictEqual(line("runāt").senses![5]!.tags, ["obsolete"]);
    assert.deepStrictEqual(line("asteja").senses![0]!.glosses, [
      '(mitoloģija) Ezoterismā - "trešā atturēšanās"',
    ]);
  });

  it("keeps shown examples, at most three, without the anchor or citation", () => {
    const senses = line("runāt").senses!;
    assert.deepStrictEqual(senses[0]!.examples, [
      { text: "Bērns sāk runāt." },
      { text: "Viņš runā (skaļi)." },
    ]);
    assert.deepStrictEqual(senses[1]!.examples, [
      { text: "Radio runā." },
      { text: "Otrs." },
      { text: "Trešais." },
    ]);
  });

  it("leaves a word living whose old usage is one lexeme's", () => {
    assert.deepStrictEqual(line("gulēt").senses, [
      { glosses: ["būt aizmigušam"] },
    ]);
  });

  it("drops homonym numbers, and a definition that is only the word itself", () => {
    assert.deepStrictEqual(
      line("vīlēšana").senses!.map((s) => s.glosses),
      [
        ["Apstrāde ar vīli, 100 m² platībā"],
        ["Piedalīšanās bandas darbībā"],
        ["Apvīlēt"],
        ["pamazinājums → māja: Ēka, celtne; Dzīvesvieta"],
        ["Skaitlis, cipars 8; arī rīki"],
      ],
    );
    assert.deepStrictEqual(line("vīlēšana").senses![2]!.see, ["apvīlēt"]);
    assert.deepStrictEqual(
      lines()
        .filter((l) => l.word === "ara")
        .map((l) => l.senses!.map((s) => s.glosses)),
      [[["Papagaiļu ģints putns"]]],
    );
  });

  it("writes out a pointing definition with the meaning of its word", () => {
    assert.deepStrictEqual(line("mājiņa").senses![0]!.glosses, [
      "pamazinājums → māja: Ēka, celtne; Dzīvesvieta",
    ]);
    assert.deepStrictEqual(line("mājiņa").senses![0]!.see, ["māja"]);
  });

  it("writes out a definition that is only the word it comes from", () => {
    assert.deepStrictEqual(
      line("pareizi").senses!.map((s) => s.glosses),
      // a synonym of another stem stays as it is
      [["Pareizs: tāds, kurā nav kļūdu"], ["Deklamēt"]],
    );
    // a one-word definition links to its word
    assert.deepStrictEqual(
      line("pareizi").senses!.map((s) => s.see),
      [["pareizs"], ["deklamēt"]],
    );
  });

  it("gives other spellings and derived words as alternative forms", () => {
    assert.deepStrictEqual(line("mājiņa").forms, [
      { form: "mājele", tags: ["alternative"] },
    ]);
    assert.deepStrictEqual(line("dzejnieks").forms, [
      { form: "dzejniece", tags: ["alternative"] },
    ]);
    assert.deepStrictEqual(line("dzejnieks").tags, ["masculine"]);
    // other lexemes of the entry: the feminine of a pronoun, a rare spelling
    assert.deepStrictEqual(line("tas").forms, [
      { form: "tā", tags: ["alternative"] },
      { form: "tais", tags: ["alternative"] },
    ]);
    // a rare spelling doesn't make the word rare
    assert.deepStrictEqual(
      line("tas").senses?.map((sense) => sense.glosses),
      [["Norāda uz minēto"]],
    );
  });

  it("spells a phrase with and without its optional parts, notes left out", () => {
    assert.deepStrictEqual(phraseSpellings("(aiz)iet kāda pēdās"), [
      "aiziet kāda pēdās",
      "iet kāda pēdās",
    ]);
    assert.deepStrictEqual(
      phraseSpellings("(at)sitas kā zirņi pret sienu (retāk stiklu)"),
      ["atsitas kā zirņi pret sienu", "sitas kā zirņi pret sienu"],
    );
    assert.deepStrictEqual(phraseSpellings("(ak) tu piķis!"), [
      "ak tu piķis!",
      "tu piķis!",
    ]);
    assert.deepStrictEqual(phraseSpellings("(tas) nekas"), ["tas nekas"]);
    assert.deepStrictEqual(line("aiziet kāda pēdās").forms, [
      { form: "iet kāda pēdās", tags: ["alternative"] },
    ]);
  });
});

/** Tēzaurs' word forms file with `runāt`'s past passive participle row, and `dzejniece`'s genitive. */
const FORMS = `<?xml version="1.0" encoding="UTF-8"?>
<TEI xmlns="http://www.tei-c.org/ns/1.0">
 <teiHeader><fileDesc><editionStmt><edition>
  <title>Summer 2026</title>
 </edition></editionStmt></fileDesc></teiHeader>
 <text><body>
  <entry type="supplemental">
   <form>
    <orth type="lemma">runāt</orth>
    <gramGrp type="properties">
      <gram type="Vārdšķira">Darbības vārds</gram>
    </gramGrp>
    <form type="inflection">
     <orth>runāju</orth>
     <gramGrp type="properties">
      <gram type="Izteiksme">Īstenības</gram>
      <gram type="Laiks">Tagadne</gram>
      <gram type="Persona">1</gram>
      <gram type="Skaitlis">Vienskaitlis</gram>
     </gramGrp>
    </form>
    <form type="inflection">
     <orth>runāts</orth>
     <gramGrp type="properties">
      <gram type="Izteiksme">Divdabis</gram>
      <gram type="Kārta">Ciešamā</gram>
      <gram type="Laiks">Pagātne</gram>
      <gram type="Dzimte">Vīriešu</gram>
      <gram type="Locījums">Nominatīvs</gram>
      <gram type="Skaitlis">Vienskaitlis</gram>
      <gram type="Noteiktība">Nenoteiktā</gram>
     </gramGrp>
    </form>
   </form>
  </entry>
  <entry type="supplemental">
   <form>
    <orth type="lemma">dzejniece</orth>
    <gramGrp type="properties">
      <gram type="Vārdšķira">Lietvārds</gram>
      <gram type="Dzimte">Sieviešu</gram>
    </gramGrp>
    <form type="inflection">
     <orth>dzejnieces</orth>
     <gramGrp type="properties">
      <gram type="Locījums">Ģenitīvs</gram>
      <gram type="Skaitlis">Vienskaitlis</gram>
     </gramGrp>
    </form>
   </form>
  </entry>
 </body></text>
</TEI>
`;

describe("lv_lv", () => {
  it.effect(
    "imports Tēzaurs' entries with their forms, examples and pages, and Latvian glosses for spelled words",
    () =>
      Effect.acquireRelease(
        Effect.promise(() => mkdtemp(join(tmpdir(), "dict-lv-lv-"))),
        (dir) =>
          Effect.promise(() => rm(dir, { recursive: true, force: true })),
      ).pipe(
        Effect.flatMap((dir) =>
          Effect.gen(function* () {
            const input = join(dir, "dictionary.zip");
            const tezaurs = join(dir, "forms.zip");
            const out = join(dir, "lv_lv.sqlite");
            yield* Effect.promise(() =>
              Promise.all([
                writeFile(
                  input,
                  makeZip([{ name: "tezaurs_2026_3_tei.xml", text: FILE }]),
                ),
                writeFile(
                  tezaurs,
                  makeZip([
                    { name: "tezaurs_2026_3_wordforms_tei.xml", text: FORMS },
                  ]),
                ),
              ]),
            );
            const stats = yield* importWiktextract({
              lang: "lv",
              target: "lv",
              input,
              out,
              tezaurs,
            });
            assert.strictEqual(stats.pair, "lv_lv");
            const db = new Database(out, { readonly: true });
            const lemmas = (form: string) =>
              db
                .query<{ lemma: string }, [string]>(
                  `SELECT DISTINCT e.lemma FROM forms f JOIN entries e ON e.id = f.entry_id
                 WHERE f.form = ? AND f.source <> ${FormSource.Spelled} ORDER BY e.id`,
                )
                .all(form)
                .map((row) => row.lemma);
            const senses = (lemma: string) =>
              db
                .query<{ glosses: string; examples: string | null }, [string]>(
                  `SELECT s.glosses, s.examples FROM senses s JOIN entries e ON e.id = s.entry_id
                 WHERE e.lemma = ? ORDER BY e.id, s.idx`,
                )
                .all(lemma);
            const see = (lemma: string) =>
              db
                .query<{ see: string | null }, [string]>(
                  `SELECT s.see FROM senses s JOIN entries e ON e.id = s.entry_id
                 WHERE e.lemma = ? ORDER BY e.id, s.idx`,
                )
                .all(lemma)
                .map((row) => (row.see === null ? null : JSON.parse(row.see)));
            const meta = (key: string) =>
              db
                .query<{ value: string }, [string]>(
                  "SELECT value FROM meta WHERE key = ?",
                )
                .get(key)?.value;
            assert.deepStrictEqual(lemmas("runāju"), ["runāt"]);
            assert.deepStrictEqual(lemmas("dzejnieces"), ["dzejnieks"]);
            // a regional word without a part of speech, declined as a noun
            assert.deepStrictEqual(lemmas("ābēles"), ["ābēle"]);
            assert.deepStrictEqual(JSON.parse(senses("runāt")[0]!.examples!), [
              { text: "Bērns sāk runāt." },
              { text: "Viņš runā (skaļi)." },
            ]);
            // the subsense keeps its own examples
            assert.deepStrictEqual(JSON.parse(senses("runāt")[1]!.examples!), [
              { text: "Radio runā." },
              { text: "Otrs." },
              { text: "Trešais." },
            ]);
            // a link goes to an entry, a form to its one lemma
            assert.deepStrictEqual(see("mājiņa"), [["māja"]]);
            assert.deepStrictEqual(see("pareizi"), [["pareizs"], null]);
            assert.deepStrictEqual(see("poētes"), [["dzejnieks"]]);
            // but not to the entry's own
            assert.deepStrictEqual(see("dzejnieks"), [null, null]);
            // a rewritten sense keeps its examples
            assert.deepStrictEqual(JSON.parse(senses("mājiņa")[0]!.examples!), [
              { text: "Balta mājiņa." },
            ]);
            // an old sense's subsense brings back no old parent
            assert.notInclude(
              senses("runāt")
                .map((row) => row.glosses)
                .join("\n"),
              "Vecā nozīme",
            );
            assert.match(
              JSON.parse(senses("runāts")[0]!.glosses)[0],
              /^divdabis \(-ts\) → runāt: /,
            );
            const pages = db
              .query<{ pages: string }, [string]>(
                "SELECT pages FROM entries WHERE lemma = ?",
              )
              .get("runāt")?.pages;
            assert.deepStrictEqual(JSON.parse(pages!), [
              "https://tezaurs.lv/run%C4%81t:1",
            ]);
            assert.strictEqual(meta("pair"), "lv_lv");
            assert.strictEqual(meta("source"), "Tēzaurs.lv Summer 2026");
            db.close();
          }),
        ),
        Effect.scoped,
      ),
  );
});
