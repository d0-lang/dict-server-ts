import { assert, describe, it } from "@effect/vitest";
import type { DictionaryDb } from "@dict/core/DictionaryDb";
import { lookupKey } from "@dict/core/lookupKey";
import type { LookupEntry } from "./common/entries.ts";
import { pairLabels } from "./labels.ts";
import { lookupWord } from "./lookup.ts";
import { dictionary, languageOf, type Word } from "./testing/dictionary.ts";

const ids = (db: DictionaryDb, lemma: string) =>
  db.$client
    .query<{ id: number }, [string]>("SELECT id FROM entries WHERE lemma = ?")
    .all(lemma)
    .map(({ id }) => id);

/** What `form_pronunciations` holds of a form, by its marks. */
const sounds = (
  db: DictionaryDb,
  lemma: string,
  form: string,
  ipa: Readonly<Record<string, string>>,
) => {
  for (const id of ids(db, lemma)) {
    for (const [marks, value] of Object.entries(ipa)) {
      db.$client.run(
        "INSERT INTO form_pronunciations VALUES (?, ?, ?, ?, NULL)",
        [lookupKey(form), id, marks, JSON.stringify([value])],
      );
    }
  }
};

const marked = (
  db: DictionaryDb,
  lemma: string,
  form: string,
  marks: string,
) => {
  for (const id of ids(db, lemma)) {
    db.$client.run(
      "UPDATE forms SET marks = ? WHERE form = ? AND entry_id = ?",
      [marks, lookupKey(form), id],
    );
  }
};

/** A grammar-file line that says what a form of `see` is, sense by sense. */
const line = (
  db: DictionaryDb,
  lemma: string,
  senses: ReadonlyArray<readonly [gloss: string, see: string]>,
) => {
  for (const id of ids(db, lemma)) {
    senses.forEach(([gloss, see], idx) =>
      db.$client.run(
        "UPDATE senses SET form_gloss = ?, see = ? WHERE entry_id = ? AND idx = ?",
        [gloss, JSON.stringify([see]), id, idx],
      ),
    );
  }
};

const shown = ({ lemma, labels, forms }: LookupEntry) => ({
  lemma,
  ...(labels === undefined ? {} : { labels }),
  ...(forms === undefined ? {} : { forms }),
});

const lookup = (
  db: DictionaryDb,
  pair: string,
  word: string,
  context?: string,
) => lookupWord(db, languageOf(pair), word, context).entries.map(shown);

const ruka = (): DictionaryDb => {
  const words: ReadonlyArray<Word> = [
    [
      "рука́",
      "NOUN",
      ["руки"],
      ["hand"],
      undefined,
      "Gender=Fem|Animacy=Inan",
      undefined,
      { руки: "gen sg, nom pl, acc pl" },
    ],
    [
      "без",
      "ADP",
      [],
      ["without"],
      "grammar",
      undefined,
      undefined,
      { без: "+gen" },
    ],
  ];
  const db = dictionary(words);
  marked(db, "рука́", "руки", "4́ gen sg; 2́ nom pl, acc pl");
  sounds(db, "рука́", "руки", { "4́": "[rʊˈkʲi]", "2́": "[ˈrukʲɪ]" });
  return db;
};

describe("forms of an entry", () => {
  it("lists each way of saying the form, with what it is then", () => {
    assert.deepStrictEqual(lookup(ruka(), "ru_en", "руки"), [
      {
        lemma: "рука́",
        labels: ["f", "inan", "gen sg", "nom/acc pl"],
        forms: [
          {
            text: "руки́",
            labels: ["gen sg"],
            pron: { ipa: ["[rʊˈkʲi]"] },
          },
          {
            text: "ру́ки",
            labels: ["nom/acc pl"],
            pron: { ipa: ["[ˈrukʲɪ]"] },
          },
        ],
      },
    ]);
  });

  it("has only the way the sentence leaves", () => {
    const [first] = lookup(ruka(), "ru_en", "руки", "Он вернулся без руки.");
    assert.deepStrictEqual(first, {
      lemma: "рука́",
      labels: ["f", "inan", "gen sg"],
      forms: [
        { text: "руки́", labels: ["gen sg"], pron: { ipa: ["[rʊˈkʲi]"] } },
      ],
    });
  });

  it("has only the way the text writes", () => {
    const [first] = lookup(ruka(), "ru_en", "ру́ки");
    assert.deepStrictEqual(
      first!.forms!.map(({ text }) => text),
      ["ру́ки"],
    );
  });

  it("orders the forms as their labels are, whatever order the table has", () => {
    const db = ruka();
    marked(db, "рука́", "руки", "2́ nom pl, acc pl; 4́ gen sg");
    const [first] = lookup(db, "ru_en", "руки");
    assert.deepStrictEqual(
      first!.forms!.map(({ text }) => text),
      ["руки́", "ру́ки"],
    );
  });

  it("gives each form all labels when the dictionary doesn't say which has which", () => {
    const db = ruka();
    marked(db, "рука́", "руки", "4́; 2́");
    const [first] = lookup(db, "ru_en", "руки");
    assert.deepStrictEqual(
      first!.forms!.map(({ text, labels }) => [text, labels]),
      [
        ["руки́", ["gen sg", "nom/acc pl"]],
        ["ру́ки", ["gen sg", "nom/acc pl"]],
      ],
    );
    assert.deepStrictEqual(first!.labels, [
      "f",
      "inan",
      "gen sg",
      "nom/acc pl",
    ]);
  });

  it("explains every label of a form", () => {
    const db = ruka();
    const explained = pairLabels(db, languageOf("ru_en"));
    for (const { labels = [] } of lookup(db, "ru_en", "руки")[0]!.forms!) {
      for (const label of labels) assert.property(explained, label);
    }
  });

  it("has none for the headword, or a form nothing is known of", () => {
    assert.deepStrictEqual(lookup(ruka(), "ru_en", "рука"), [
      { lemma: "рука́", labels: ["f", "inan"] },
    ]);
    const db = dictionary([["iet", "VERB", ["iesim"], ["to go"]]]);
    assert.deepStrictEqual(lookup(db, "lv_en", "iesim"), [{ lemma: "iet" }]);
  });

  it("has its own stress, not the one the text writes", () => {
    const db = dictionary([
      ["стоя́ть", "VERB", ["стоит"], ["to stand"]],
      ["сто́ить", "VERB", ["стоит"], ["to cost"]],
    ]);
    marked(db, "стоя́ть", "стоит", "4́");
    marked(db, "сто́ить", "стоит", "3́");
    assert.deepStrictEqual(
      lookup(db, "ru_en", "стоит").map(({ forms }) => forms![0]!.text),
      ["стои́т", "сто́ит"],
    );
    // The page has the first already.
    assert.deepStrictEqual(
      lookup(db, "ru_en", "стои́т").map(({ forms }) => forms?.[0]?.text),
      [undefined, "сто́ит"],
    );
  });

  it("is written with the headword's capitals, not the sentence's", () => {
    const db = dictionary([["Mutter", "NOUN", ["Mütter"], ["mother"]]]);
    sounds(db, "Mutter", "Mütter", { "": "/ˈmʏtɐ/" });
    for (const word of ["Mütter", "mütter", "MÜTTER"]) {
      assert.deepStrictEqual(
        lookup(db, "de_en", word)[0]!.forms![0]!.text,
        "Mütter",
      );
    }
    const verb = dictionary([["gehen", "VERB", ["ging"], ["to go"]]]);
    sounds(verb, "gehen", "ging", { "": "/ɡɪŋ/" });
    assert.strictEqual(
      lookup(verb, "de_en", "Ging")[0]!.forms![0]!.text,
      "ging",
    );
  });
});

describe("a grammar-file line that only says what a form is", () => {
  const ging: Word = ["ging", "VERB", [], ["past of gehen: went"], "grammar"];
  const gehen: Word = [
    "gehen",
    "VERB",
    ["ging"],
    ["to go"],
    undefined,
    undefined,
    undefined,
    { ging: "=past" },
  ];

  it("gives its gloss to its word, in its place", () => {
    const db = dictionary([ging, ["Ging", "NOUN", [], ["gong"]], gehen]);
    line(db, "ging", [["went", "gehen"]]);
    assert.deepStrictEqual(lookup(db, "de_en", "ging"), [
      {
        lemma: "gehen",
        labels: ["past"],
        forms: [{ text: "ging", labels: ["past"], gloss: "went" }],
      },
      { lemma: "Ging" },
    ]);
  });

  it("stays where its word isn't found", () => {
    const db = dictionary([ging, ["gehen", "VERB", [], ["to go"]]]);
    line(db, "ging", [["went", "gehen"]]);
    assert.deepStrictEqual(lookup(db, "de_en", "ging"), [{ lemma: "ging" }]);
  });

  it("stays when one of its senses says more", () => {
    const db = dictionary([
      [
        "ging",
        "VERB",
        [],
        ["past of gehen: went", "es ging um: it was about"],
        "grammar",
      ],
      gehen,
    ]);
    line(db, "ging", [["went", "gehen"]]);
    assert.deepStrictEqual(
      lookup(db, "de_en", "ging").map(({ lemma }) => lemma),
      ["ging", "gehen"],
    );
  });

  it("gives its word every gloss it has of it, if they fit", () => {
    const costs = (should: string) => {
      const db = dictionary([
        ["стоит", "VERB", [], ["costs; a form of сто́ить", should], "grammar"],
        ["сто́ить", "VERB", ["стоит"], ["to cost"]],
      ]);
      line(db, "стоит", [
        ["costs", "сто́ить"],
        [should, "сто́ить"],
      ]);
      return lookup(db, "ru_en", "стоит");
    };
    assert.deepStrictEqual(costs("should"), [
      {
        lemma: "сто́ить",
        forms: [{ text: "стоит", gloss: "costs; should" }],
      },
    ]);
    assert.deepStrictEqual(
      costs("s".repeat(60)).map(({ lemma }) => lemma),
      ["стоит", "сто́ить"],
    );
  });

  it("gives each of its words its own gloss", () => {
    const db = dictionary([
      ["ve", "VERB", [], ["form of ver: sees", "form of ir: go!"], "grammar"],
      ["ir", "VERB", ["ve"], ["to go"]],
      ["ver", "VERB", ["ve"], ["to see"]],
    ]);
    line(db, "ve", [
      ["sees", "ver"],
      ["go!", "ir"],
    ]);
    assert.deepStrictEqual(lookup(db, "es_en", "ve"), [
      { lemma: "ver", forms: [{ text: "ve", gloss: "sees" }] },
      { lemma: "ir", forms: [{ text: "ve", gloss: "go!" }] },
    ]);
  });
});
