import { assert, describe, it } from "@effect/vitest";
import { readLanguage } from "@dict/core/language";
import { importRules } from "./languages.ts";
import { transformEntry } from "./transform.ts";
import type {
  WiktextractEntry,
  WiktextractForm,
} from "../source/wiktextract.ts";

const fr = importRules(readLanguage("fr"));
const es = importRules(readLanguage("es"));
const it_ = importRules(readLanguage("it"));
const de = importRules(readLanguage("de"));

const row = (form: string, ...tags: Array<string>): WiktextractForm => ({
  form,
  tags,
  source: "conjugation",
});

const verb = (
  lang: string,
  word: string,
  senses: ReadonlyArray<readonly [string, string]>,
  forms: ReadonlyArray<WiktextractForm> = [],
  categories: ReadonlyArray<string> = [],
): WiktextractEntry => ({
  word,
  pos: "verb",
  lang_code: lang,
  forms: [...forms],
  categories: [...categories],
  senses: senses.map(([label, gloss]) => ({
    glosses: [gloss],
    raw_glosses: [label === "" ? gloss : `(${label}) ${gloss}`],
  })),
});

const reflexives = (result: ReturnType<typeof transformEntry>) =>
  result.reflexiveEntries?.map((e) => [
    e.lemma,
    e.senses.map((s) => s.glosses[0]),
  ]);

const LEVER = [
  row("lever", "infinitive"),
  row("levant", "gerund", "participle", "present"),
  row("levé", "participle", "past"),
  row("lève", "first-person", "indicative", "present", "singular"),
  row("lèves", "indicative", "present", "second-person", "singular"),
  row("lève", "indicative", "present", "singular", "third-person"),
  row("levons", "first-person", "indicative", "plural", "present"),
  row("levez", "indicative", "plural", "present", "second-person"),
  row("lèvent", "indicative", "plural", "present", "third-person"),
  row("lève", "imperative", "second-person", "singular"),
  row("levons", "first-person", "imperative", "plural"),
  row("avoir + past participle", "infinitive", "multiword-construction"),
];

describe("reflexive senses labelled only `reflexive`", () => {
  it("become their own entry in French, with the particle before", () => {
    const lever = transformEntry(
      fr,
      verb(
        "fr",
        "lever",
        [
          ["transitive", "to raise, lift"],
          ["reflexive", "to rise, stand up"],
          ["reflexive, of celestial bodies", "to rise, come up"],
          // a valency too: the plain verb means it as well
          ["transitive, reflexive", "to dress"],
          // only often reflexive: the plain verb's
          ["often reflexive", "to tire"],
        ],
        LEVER,
      ),
    );
    assert.deepStrictEqual(
      lever.entry?.senses.map((s) => s.glosses[0]),
      ["to raise, lift", "to dress", "to tire"],
    );
    assert.deepStrictEqual(reflexives(lever), [
      ["se lever", ["to rise, stand up", "to rise, come up"]],
    ]);
  });

  it("stay with a word that is no verb, which only says what it goes with", () => {
    const bei = transformEntry(de, {
      ...verb("de", "bei", [
        ["locative", "by, near"],
        ["formal, reflexive", "with, on"],
      ]),
      pos: "prep",
    });
    assert.deepStrictEqual(
      bei.entry?.senses.map((s) => s.glosses[0]),
      ["by, near", "with, on"],
    );
    assert.isUndefined(bei.reflexiveEntries);
  });

  it("spell the French pronoun with the person, elided before a vowel", () => {
    const lever = transformEntry(
      fr,
      verb("fr", "lever", [["reflexive", "to get up"]], LEVER),
    );
    const own = lever.reflexiveEntries?.[0]?.reflexiveForms ?? [];
    for (const form of [
      "me lève",
      "te lèves",
      "se lève",
      "nous nous levons",
      "vous vous levez",
      "se lèvent",
      "te lève",
      "lève-toi",
      "levons-nous",
      "se lever",
      "se levant",
      "me suis levé",
      "s'est levée",
      "t'es levé",
      "nous nous sommes levés",
      "m'étais levée",
      "s'être levé",
    ]) {
      assert.include(own, form);
    }
    // the plain verb's subject, and the construction rows, are no form
    assert.notInclude(own, "nous levons");
    assert.notInclude(own, "nous lever");
    // "serve me" in va me servir
    assert.notInclude(own, "me lever");
    assert.isFalse(own.some((form) => form.includes("+")));
    // found by the verb's forms too, which the plain verb keeps
    assert.include(lever.reflexiveEntries?.[0]?.forms ?? [], "lève");
    assert.isUndefined(lever.entry);
  });

  it("elide the French particle before a vowel or mute h, not an aspirated h", () => {
    const lemma = (word: string, categories: ReadonlyArray<string> = []) =>
      transformEntry(
        fr,
        verb(
          "fr",
          word,
          [["reflexive", "to do"]],
          [row(`${word.slice(0, -2)}e`, "first-person", "present", "singular")],
          categories,
        ),
      ).reflexiveEntries?.[0];
    assert.strictEqual(lemma("habiller")?.lemma, "s'habiller");
    assert.include(lemma("habiller")?.reflexiveForms ?? [], "m'habille");
    assert.include(lemma("habiller")?.reflexiveForms ?? [], "je m'habille");
    assert.include(lemma("habiller")?.reflexiveForms ?? [], "je ne m'habille");
    assert.strictEqual(lemma("amuser")?.lemma, "s'amuser");
    const hater = lemma("hâter", ["French terms with aspirated h"]);
    assert.strictEqual(hater?.lemma, "se hâter");
    assert.include(hater?.reflexiveForms ?? [], "me hâte");
  });

  it("give a French reflexive page its compound tenses, without the construction rows", () => {
    const souvenir = transformEntry(
      fr,
      verb(
        "fr",
        "se souvenir",
        [["", "to remember"]],
        [
          row("se souvenant", "gerund", "participle", "present", "reflexive"),
          row("souvenu", "participle", "past", "reflexive"),
          row("me souviens", "first-person", "present", "singular"),
          row(
            "present indicative of s'être + past participle",
            "multiword-construction",
          ),
        ],
      ),
    );
    assert.include(souvenir.entry?.forms ?? [], "me souviens");
    assert.include(souvenir.entry?.reflexiveForms ?? [], "s'est souvenu");
    assert.notInclude(
      souvenir.entry?.forms ?? [],
      "present indicative of s'être + past participle",
    );
  });

  it("are written onto the Spanish verb, with the forms that agree with the person", () => {
    const levantar = transformEntry(
      es,
      verb(
        "es",
        "levantar",
        [
          ["", "to lift"],
          ["reflexive", "to get up; to get out of bed"],
        ],
        [
          row("levantar", "infinitive"),
          row("levanto", "first-person", "indicative", "present", "singular"),
          row("levanta", "indicative", "present", "singular", "third-person"),
          row("levantamos", "first-person", "indicative", "plural", "present"),
          row("levantas", "indicative", "present", "second-person", "singular"),
          row("levanta", "imperative", "informal", "second-person", "singular"),
          row("levantado", "masculine", "participle", "past", "singular"),
          row("levantada", "feminine", "participle", "past", "singular"),
          row(
            "levantarse",
            "accusative",
            "combined-form",
            "infinitive",
            "object-singular",
            "object-third-person",
          ),
          row(
            "levantarme",
            "accusative",
            "combined-form",
            "infinitive",
            "object-first-person",
            "object-singular",
          ),
          row(
            "levantarlo",
            "accusative",
            "combined-form",
            "infinitive",
            "object-singular",
            "object-third-person",
          ),
          row(
            "levántate",
            "accusative",
            "combined-form",
            "imperative",
            "object-second-person",
            "object-singular",
            "second-person",
            "singular",
          ),
          row(
            "levántame",
            "accusative",
            "combined-form",
            "imperative",
            "object-first-person",
            "object-singular",
            "second-person",
            "singular",
          ),
          row(
            "levántese",
            "accusative",
            "combined-form",
            "formal",
            "imperative",
            "object-singular",
            "object-third-person",
            "second-person",
            "singular",
          ),
        ],
      ),
    );
    assert.deepStrictEqual(reflexives(levantar), [
      ["levantarse", ["to get up; to get out of bed"]],
    ]);
    const own = levantar.reflexiveEntries?.[0]?.reflexiveForms ?? [];
    for (const form of [
      "me levanto",
      "te levantas",
      "se levanta",
      "nos levantamos",
      "levantarse",
      "levántate",
      "levántese",
      "se ha levantado",
      "me he levantado",
    ]) {
      assert.include(own, form);
    }
    for (const form of [
      // "to lift me" as well as "to get up" (para levantarme)
      "levantarme",
      "levántame",
      "levantarlo",
      "te levanta",
      "se ha levantada",
    ]) {
      assert.notInclude(own, form);
    }
    // the reflexive's forms are its own: the plain verb keeps `levántame`
    assert.notInclude(levantar.entry?.forms ?? [], "levántate");
    assert.include(levantar.entry?.forms ?? [], "levántame");
  });

  it("keep an Italian reflexive page's rows with the pronoun, and spell its compound tenses", () => {
    const alzarsi = transformEntry(
      it_,
      verb(
        "it",
        "alzarsi",
        [["", "to get up"]],
        [
          row("alzàrsi", "infinitive"),
          row("alzàtosi", "participle", "past"),
          row("mi àlzo", "first-person", "indicative", "present", "singular"),
          row("si àlza", "indicative", "present", "singular", "third-person"),
          row("àlzati", "imperative", "second-person", "singular"),
          row("èssere", "auxiliary"),
        ],
      ),
    );
    const own = alzarsi.entry?.reflexiveForms ?? [];
    for (const form of [
      "mi àlzo",
      "mi alzo",
      "si alza",
      "mi sono alzato",
      "si è alzata",
      "ci siamo alzati",
      "mi sono alzàto",
    ]) {
      assert.include(own, form);
    }
    assert.include(alzarsi.entry?.forms ?? [], "àlzati");
  });

  it("spell an Italian lemma by its ending", () => {
    const lemma = (word: string) =>
      transformEntry(it_, verb("it", word, [["reflexive", "to do"]]))
        .reflexiveEntries?.[0]?.lemma;
    assert.strictEqual(lemma("alzare"), "alzarsi");
    assert.strictEqual(lemma("porre"), "porsi");
  });

  it("stay on a page that already has the particle", () => {
    for (const [rules, lang, word] of [
      [es, "es", "carcajearse"],
      [it_, "it", "alzarsi"],
      [it_, "it", "farsi carico"],
      [fr, "fr", "se relaxer"],
      [fr, "fr", "s'enfuir"],
      [de, "de", "sich aus den Fingern saugen"],
    ] as const) {
      const page = transformEntry(
        rules,
        verb(lang, word, [["reflexive", "to do"]]),
      );
      assert.isUndefined(page.reflexiveEntries, word);
      assert.deepStrictEqual(
        page.entry?.senses.map((s) => s.glosses[0]),
        ["to do"],
        word,
      );
    }
  });

  it("take a Spanish sense labelled intransitive too, which has no object", () => {
    const quedar = verb("es", "quedar", [
      ["intransitive", "to be left"],
      ["reflexive, intransitive", "to stay"],
      ["reflexive, ambitransitive", "to keep"],
    ]);
    assert.deepStrictEqual(reflexives(transformEntry(es, quedar)), [
      ["quedarse", ["to stay"]],
    ]);
    // French doesn't label so.
    const refroidir = verb("fr", "refroidir", [
      ["intransitive, reflexive", "to become cooler"],
    ]);
    assert.isUndefined(reflexives(transformEntry(fr, refroidir)));
  });

  it("leave the verb its only sense where that is labelled intransitive too", () => {
    const aparecer = transformEntry(
      es,
      verb("es", "aparecer", [["intransitive, reflexive", "to appear"]]),
    );
    assert.strictEqual(aparecer.entry?.lemma, "aparecer");
    assert.isUndefined(reflexives(aparecer));
    // Not one that names no valency.
    const adueñar = verb("es", "adueñar", [["pronominal", "to take over"]]);
    assert.deepStrictEqual(reflexives(transformEntry(es, adueñar)), [
      ["adueñarse", ["to take over"]],
    ]);
  });

  it("take a sense labelled pronominal, which says the same", () => {
    const labelled = (lang: string, word: string) =>
      verb(lang, word, [
        ["transitive", "to call"],
        ["pronominal", "to be called"],
        ["transitive, pronominal", "to name"],
      ]);
    assert.deepStrictEqual(
      reflexives(transformEntry(es, labelled("es", "llamar"))),
      [["llamarse", ["to be called"]]],
    );
    assert.deepStrictEqual(
      reflexives(transformEntry(fr, labelled("fr", "appeler"))),
      [["s'appeler", ["to be called"]]],
    );
  });

  it("write the Spanish particle onto a phrase's verb", () => {
    const manga = transformEntry(
      es,
      verb("es", "sacar de la manga", [["reflexive", "to make up"]]),
    );
    assert.strictEqual(
      manga.reflexiveEntries?.[0]?.lemma,
      "sacarse de la manga",
    );
  });

  it("spell no form with the pronoun from a row the language distrusts", () => {
    const levantar = transformEntry(
      es,
      verb(
        "es",
        "levantar",
        [
          ["", "to lift"],
          ["reflexive", "to get up"],
        ],
        [
          row("levantar", "infinitive"),
          row("levanta", "indicative", "present", "singular", "third-person"),
          row(
            "levanto",
            "error-unrecognized-form",
            "first-person",
            "present",
            "singular",
          ),
        ],
      ),
    );
    const own = levantar.reflexiveEntries?.[0]?.reflexiveForms ?? [];
    assert.include(own, "se levanta");
    assert.notInclude(own, "me levanto");
  });

  it("follow their parent sense's label, else their own, for a particle the page has", () => {
    const anziehen = transformEntry(de, {
      ...verb("de", "anziehen", []),
      senses: [
        { glosses: ["to put on"], raw_glosses: ["(transitive) to put on"] },
        // labelled under an unlabelled parent
        {
          glosses: ["to put on", "to get dressed"],
          raw_glosses: ["to put on", "(reflexive) to get dressed"],
        },
        // a reflexive parent with a child saying nothing of either
        {
          glosses: ["to dress", "to dress up"],
          raw_glosses: ["(reflexive) to dress", "(figurative) to dress up"],
        },
        // a child going against its parent stays with it
        {
          glosses: ["to clothe oneself", "to dress someone"],
          raw_glosses: [
            "(reflexive) to clothe oneself",
            "(transitive) to dress someone",
          ],
        },
        {
          glosses: ["to attract", "to attract oneself"],
          raw_glosses: [
            "(transitive) to attract",
            "(reflexive) to attract oneself",
          ],
        },
      ],
    });
    assert.deepStrictEqual(
      anziehen.entry?.senses.map((s) => s.glosses.at(-1)),
      ["to put on", "to attract oneself"],
    );
    assert.deepStrictEqual(
      anziehen.reflexiveEntries?.map((e) => [
        e.lemma,
        e.senses.map((s) => s.glosses.at(-1)),
      ]),
      [
        [
          "sich anziehen",
          ["to get dressed", "to dress up", "to dress someone"],
        ],
      ],
    );
    // No parent sense is reflexive: a child alone makes no entry.
    const venir = transformEntry(es, {
      ...verb("es", "venir", []),
      senses: [
        { glosses: ["to come"], raw_glosses: ["(intransitive) to come"] },
        {
          glosses: ["Figurative senses.", "to orgasm"],
          raw_glosses: [
            "Figurative senses.",
            "(reflexive, colloquial) to orgasm",
          ],
        },
      ],
    });
    assert.isUndefined(venir.reflexiveEntries);
  });

  it("become `sich` entries in German, with the verb's forms", () => {
    const freuen = transformEntry(
      de,
      verb(
        "de",
        "freuen",
        [
          ["transitive, often impersonal", "to gladden"],
          ["reflexive", "to be glad"],
          ["dative reflexive", "to treat oneself"],
        ],
        [row("freue", "first-person", "present", "singular")],
      ),
    );
    assert.deepStrictEqual(reflexives(freuen), [
      ["sich freuen", ["to be glad", "to treat oneself"]],
    ]);
    assert.deepStrictEqual(freuen.reflexiveEntries?.[0]?.forms, [
      "freuen",
      "freue",
    ]);
    assert.isUndefined(freuen.reflexiveEntries?.[0]?.reflexiveForms);
  });

  it("take a German sense with a dative pronoun, which stays on the verb too", () => {
    const result = transformEntry(
      de,
      verb("de", "vorstellen", [
        ["transitive", "to introduce"],
        ["transitive, dative reflexive", "to imagine"],
      ]),
    );
    assert.deepStrictEqual(reflexives(result), [
      ["sich vorstellen", ["to imagine"]],
    ]);
    assert.deepStrictEqual(
      result.entry?.senses.map((s) => s.glosses[0]),
      ["to introduce", "to imagine"],
    );
  });
});
