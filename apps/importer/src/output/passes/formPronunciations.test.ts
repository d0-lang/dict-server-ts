import { assert, describe, it } from "@effect/vitest";
import { Database } from "bun:sqlite";
import { Effect } from "effect";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importWiktextract } from "../../Importer.ts";

const verb = (
  word: string,
  gloss: string,
  ipa: string,
  forms: string[] = [],
) => ({
  word,
  pos: "verb",
  senses: [{ glosses: [gloss] }],
  forms: forms.map((form) => ({ form, tags: ["present"] })),
  sounds: [{ ipa }],
});

const formOf = (
  word: string,
  pos: string,
  target: string,
  ipa: ReadonlyArray<string>,
  extra: object = {},
) => ({
  word,
  pos,
  senses: [
    {
      glosses: [`inflection of ${target}`],
      tags: ["form-of"],
      form_of: [{ word: target }],
    },
  ],
  sounds: ipa.map((one) => ({ ipa: one })),
  ...extra,
});

/** `form of lemma (marks): IPA, recordings` of every row imported from `lines`. */
const soundsOf = (lang: string, lines: ReadonlyArray<object>) =>
  Effect.gen(function* () {
    const dir = yield* Effect.acquireRelease(
      Effect.promise(() => mkdtemp(join(tmpdir(), "dict-import-"))),
      (path) =>
        Effect.promise(() => rm(path, { recursive: true, force: true })),
    );
    const input = join(dir, `${lang}.jsonl`);
    const out = join(dir, `${lang}_en.sqlite`);
    const text = lines.map((line) =>
      JSON.stringify({ lang_code: lang, ...line }),
    );
    yield* Effect.promise(() => writeFile(input, `${text.join("\n")}\n`));
    yield* importWiktextract({ constructions: [], lang, input, out });
    const db = new Database(out, { readonly: true });
    const rows = db
      .query<
        {
          form: string;
          lemma: string;
          marks: string;
          ipa: string | null;
          audio: string | null;
        },
        []
      >(
        `SELECT p.form, e.lemma, p.marks, p.ipa, p.audio FROM form_pronunciations p
         JOIN entries e ON e.id = p.entry_id ORDER BY p.form, e.id, p.marks`,
      )
      .all();
    db.close();
    return rows.map(
      ({ form, lemma, marks, ipa, audio }) =>
        `${form} of ${lemma}${marks === "" ? "" : ` (${marks})`}: ${[
          ...(JSON.parse(ipa ?? "[]") as string[]),
          ...(JSON.parse(audio ?? "[]") as string[]),
        ].join(" ")}`,
    );
  });

describe("how a form sounds", () => {
  it.effect("is what its own page says of the word it is a form of", () =>
    Effect.gen(function* () {
      assert.deepStrictEqual(
        yield* soundsOf("fr", [
          verb("convenir", "to suit", "/kɔ̃v.niʁ/", ["convient"]),
          verb("convier", "to invite", "/kɔ̃.vje/", ["convient"]),
          formOf("convient", "verb", "convenir", ["/kɔ̃.vjɛ̃/"]),
          formOf("convient", "verb", "convier", ["/kɔ̃.vi/"]),
        ]),
        ["convient of convenir: /kɔ̃.vjɛ̃/", "convient of convier: /kɔ̃.vi/"],
      );
    }),
  );

  it.effect("isn't that of another part of speech", () =>
    Effect.gen(function* () {
      assert.deepStrictEqual(
        yield* soundsOf("fr", [
          verb("couver", "to brood", "/ku.ve/", ["couvent"]),
          { ...verb("couvent", "convent", "/ku.vɑ̃/"), pos: "noun" },
          formOf("couvent", "noun", "couvre", ["/x/"]),
        ]),
        [],
      );
    }),
  );

  it.effect("isn't kept in a language that doesn't inflect", () =>
    Effect.gen(function* () {
      assert.deepStrictEqual(
        yield* soundsOf("en", [
          verb("go", "to move", "/ɡəʊ/", ["goes"]),
          formOf("goes", "verb", "go", ["/ɡəʊz/"]),
        ]),
        [],
      );
    }),
  );

  it.effect("is none where words spelled alike say it in two ways", () =>
    Effect.gen(function* () {
      const band = (gloss: string) => ({
        word: "Band",
        pos: "noun",
        senses: [{ glosses: [gloss] }],
        forms: [{ form: "Bands", tags: ["genitive"] }],
        sounds: [{ ipa: "/bant/" }],
      });
      const volume = { ...band("volume"), etymology_number: 1 };
      const group = { ...band("music group"), etymology_number: 2 };
      const page = (ipa: string) => formOf("Bands", "noun", "Band", [ipa]);
      assert.deepStrictEqual(
        yield* soundsOf("de", [
          volume,
          group,
          page("/bants/"),
          page("/bɛnts/"),
        ]),
        [],
      );
      assert.deepStrictEqual(
        yield* soundsOf("de", [volume, group, page("/bants/")]),
        ["bands of Band: /bants/", "bands of Band: /bants/"],
      );
    }),
  );

  it.effect("is not that of another word with the form", () =>
    Effect.gen(function* () {
      assert.deepStrictEqual(
        yield* soundsOf("it", [
          verb("capitare", "to happen", "/kapiˈtare/", ["capiti"]),
          verb("capire", "to understand", "/kaˈpire/", ["capiti"]),
          formOf("capiti", "verb", "capitare", ["/ˈkapiti/"]),
        ]),
        ["capiti of capitare: /ˈkapiti/"],
      );
      const withParticiple = (
        word: string,
        ipa: string,
        ...participle: ReadonlyArray<string>
      ) => ({
        ...verb(word, `[${word}]`, ipa),
        forms: participle.map((form) => ({
          form,
          tags: ["participle", "past"],
          source: "conjugation",
        })),
      });
      assert.deepStrictEqual(
        yield* soundsOf("it", [
          withParticiple("citare", "/t͡ʃiˈta.re/", "citati"),
          withParticiple("citarsi", "/t͡ʃiˈtar.si/", "citati"),
          formOf("citati", "verb", "citare", ["/t͡ʃiˈta.ti/"]),
        ]),
        ["citati of citare: /t͡ʃiˈta.ti/", "citati of citarsi: /t͡ʃiˈta.ti/"],
      );
      // `kosten` is spelled as a past of `kosen`, and is another verb.
      const conjugated = (form: string, ...tags: ReadonlyArray<string>) => ({
        form,
        tags: ["indicative", ...tags],
        source: "conjugation",
      });
      const kost = conjugated("kost", "present", "singular", "third-person");
      assert.deepStrictEqual(
        yield* soundsOf("de", [
          {
            ...verb("kosen", "to caress", "/ˈkoːzn̩/"),
            forms: [
              kost,
              conjugated("kosten", "first-person", "plural", "preterite"),
            ],
          },
          { ...verb("kosten", "to cost", "/ˈkɔstn̩/"), forms: [kost] },
          formOf("kost", "verb", "kosen", ["/koːst/"]),
        ]),
        ["kost of kosen: /koːst/"],
      );
      // `letto` is a form of `leggere` itself.
      assert.deepStrictEqual(
        yield* soundsOf("it", [
          withParticiple("leggere", "/ˈlɛd.d͡ʒe.re/", "letto", "letta"),
          formOf("letta", "verb", "letto", ["/ˈlɛt.ta/"]),
        ]),
        ["letta of leggere: /ˈlɛt.ta/"],
      );
      // The page of `vista` has a line for another verb too.
      assert.deepStrictEqual(
        yield* soundsOf("it", [
          withParticiple("vedere", "/veˈde.re/", "visto", "vista"),
          withParticiple("vistare", "/visˈta.re/", "vista"),
          formOf("vista", "verb", "visto", ["/ˈvis.ta/"]),
          formOf("vista", "verb", "vistare", ["/ˈvis.ta/"]),
        ]),
        ["vista of vedere: /ˈvis.ta/", "vista of vistare: /ˈvis.ta/"],
      );
    }),
  );

  const hand = {
    word: "рука",
    pos: "noun",
    head_templates: [],
    forms: [
      { form: "рука́", tags: ["canonical"] },
      { form: "руки́", tags: ["genitive", "singular"], source: "declension" },
      { form: "ру́ки", tags: ["nominative", "plural"], source: "declension" },
    ],
    senses: [{ glosses: ["hand"] }],
    sounds: [{ ipa: "[rʊˈka]" }],
  };
  const canonical = (form: string) => ({
    forms: [{ form, tags: ["canonical"] }],
  });

  it.effect("goes with the way it is said", () =>
    Effect.gen(function* () {
      const both = ["[rʊˈkʲi]", "[ˈrukʲɪ]"];
      const url = "https://upload.wikimedia.org/wikipedia/commons/a/ab/r.ogg";
      const sounds = [...both.map((ipa) => ({ ipa })), { ogg_url: url }];
      assert.deepStrictEqual(
        yield* soundsOf("ru", [
          hand,
          formOf("руки", "noun", "рука", both, {
            ...canonical("руки́"),
            sounds,
          }),
          // The page has one recording for both, which says only one of them.
          formOf("руки", "noun", "рука", both, {
            ...canonical("ру́ки"),
            sounds,
          }),
        ]),
        ["руки of рука́ (2́): [ˈrukʲɪ]", "руки of рука́ (4́): [rʊˈkʲi]"],
      );
    }),
  );

  it.effect("is left out when it is stressed elsewhere", () =>
    Effect.gen(function* () {
      assert.deepStrictEqual(
        yield* soundsOf("ru", [
          hand,
          formOf("руки", "noun", "рука", ["[ˈrukʲɪ]"], canonical("руки́")),
        ]),
        [],
      );
    }),
  );

  it.effect("is that of the form written without its dots too", () =>
    Effect.gen(function* () {
      const wife = {
        ...hand,
        word: "жена",
        forms: [
          { form: "жена́", tags: ["canonical"] },
          {
            form: "жёны",
            tags: ["nominative", "plural"],
            source: "declension",
          },
        ],
        senses: [{ glosses: ["wife"] }],
      };
      assert.deepStrictEqual(
        yield* soundsOf("ru", [
          wife,
          formOf("жёны", "noun", "жена", ["[ˈʐonɨ]"], canonical("жёны")),
        ]),
        ["жены of жена́ (2̈): [ˈʐonɨ]", "жёны of жена́ (0): [ˈʐonɨ]"],
      );
    }),
  );
});
