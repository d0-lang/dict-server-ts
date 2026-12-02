import { assert, describe, it } from "@effect/vitest";
import { createDictionaryFile } from "@dict/core/DictionaryDb";
import { caseClass } from "@dict/core/lookupKey";
import { findEntriesByForm } from "./entries.ts";
import { CaseClass, FormSource } from "@dict/core/schema";

describe("caseClass", () => {
  it("classifies lowercase, capitalised and all-caps words", () => {
    assert.strictEqual(caseClass("oder"), CaseClass.Lower);
    assert.strictEqual(caseClass("Oder"), CaseClass.Capitalised);
    assert.strictEqual(caseClass("AM"), CaseClass.AllCaps);
    assert.strictEqual(caseClass("Am"), CaseClass.Capitalised);
    assert.strictEqual(caseClass("Ü"), CaseClass.Capitalised); // one letter
    assert.strictEqual(caseClass("ÜBER"), CaseClass.AllCaps);
    assert.strictEqual(caseClass("2024"), CaseClass.Capitalised);
    assert.strictEqual(caseClass("bzw."), CaseClass.Lower);
  });
});

const ranked = (
  rows: ReadonlyArray<
    readonly [
      lemma: string,
      pos: string,
      sourcePos: string,
      form: string,
      source: number,
      gloss?: string,
      features?: string,
    ]
  >,
  word: string,
) => {
  const db = createDictionaryFile(":memory:");
  rows.forEach(([lemma, pos, sourcePos, form, source, gloss, features], i) => {
    db.$client.run(
      "INSERT OR IGNORE INTO entries VALUES (?, ?, ?, ?, 0, ?, ?, NULL, NULL, NULL)",
      [i + 1, lemma, pos, sourcePos, caseClass(lemma), features ?? null],
    );
    db.$client.run("INSERT INTO senses VALUES (?, 0, ?, NULL)", [
      i + 1,
      JSON.stringify([
        `${lemma} ${pos}`,
        ...(gloss === undefined ? [] : [gloss]),
      ]),
    ]);
    db.$client.run("INSERT INTO forms VALUES (?, ?, ?)", [form, i + 1, source]);
  });
  return findEntriesByForm(db, word).map(
    (entry) => entry.senses[0]!.glosses[0],
  );
};

describe("findEntriesByForm ranking", () => {
  it("puts a participle after the adjective of the same lemma (`поширені`)", () => {
    assert.deepStrictEqual(
      ranked(
        [
          [
            "поши́рений",
            "VERB",
            "verb",
            "поширені",
            FormSource.Inflection,
            "participle of поши́рити: to widen",
          ],
          ["поши́рений", "ADJ", "adj", "поширені", FormSource.Inflection],
        ],
        "поширені",
      ),
      ["поши́рений ADJ", "поши́рений VERB"],
    );
    // The verb's own lemma keeps its place: German `erhalten` "to receive"
    // before the adjective `erhalten` "intact".
    assert.deepStrictEqual(
      ranked(
        [
          [
            "erhalten",
            "VERB",
            "verb",
            "erhalten",
            FormSource.Lemma,
            "to receive",
          ],
          ["erhalten", "ADJ", "adj", "erhalten", FormSource.Lemma],
        ],
        "erhalten",
      ),
      ["erhalten VERB", "erhalten ADJ"],
    );
  });

  it("leaves acronyms out for a lowercase word with another entry", () => {
    const words = [
      ["ne", "PART", "particle", "ne", FormSource.Lemma],
      ["NE", "PROPN", "name", "ne", FormSource.Lemma],
      ["Ne", "NOUN", "noun", "ne", FormSource.Lemma, "neon"],
    ] as const;
    assert.deepStrictEqual(ranked(words, "ne"), ["ne PART", "Ne NOUN"]);
    // Written in capitals, or capitalised, it may be one.
    assert.deepStrictEqual(ranked(words, "NE"), [
      "NE PROPN",
      "ne PART",
      "Ne NOUN",
    ]);
    assert.deepStrictEqual(ranked(words, "Ne"), [
      "ne PART",
      "Ne NOUN",
      "NE PROPN",
    ]);
    // With nothing else, it still finds the acronym.
    assert.deepStrictEqual(
      ranked([["ONU", "PROPN", "name", "onu", FormSource.Lemma]], "onu"),
      ["ONU PROPN"],
    );
  });

  it("doesn't let a spelled row, which no lookup shows, hide an acronym", () => {
    assert.deepStrictEqual(
      ranked(
        [
          ["ONU", "PROPN", "name", "onu", FormSource.Lemma],
          ["onus", "NOUN", "noun", "onu", FormSource.Spelled],
        ],
        "onu",
      ),
      ["ONU PROPN"],
    );
  });

  it("puts a participle after a verb its form also belongs to", () => {
    assert.deepStrictEqual(
      ranked(
        [
          [
            "gribēts",
            "VERB",
            "verb",
            "gribētos",
            FormSource.Inflection,
            undefined,
            "Participle=PastPass",
          ],
          ["gribēties", "VERB", "verb", "gribētos", FormSource.Inflection],
        ],
        "gribētos",
      ),
      ["gribēties VERB", "gribēts VERB"],
    );
  });

  it("puts letters and one-letter letter names after the word", () => {
    assert.deepStrictEqual(
      ranked(
        [
          ["и", "X", "character", "и", FormSource.Lemma],
          ["и", "NOUN", "letter-name", "и", FormSource.Lemma],
          ["и", "CCONJ", "conj", "и", FormSource.Lemma],
        ],
        "и",
      ),
      ["и CCONJ", "и X", "и NOUN"],
    );
  });

  it("puts a form reached only through an optional letter after real forms", () => {
    assert.deepStrictEqual(
      ranked(
        [
          ["всё", "PRON", "pron", "все", FormSource.LetterVariant],
          ["весь", "DET", "det", "все", FormSource.Inflection],
        ],
        "все",
      ),
      ["весь DET", "всё PRON"],
    );
  });
});

/**
 * `word`'s entries, by their first gloss, in a file with word counts:
 * entries [lemma, pos, frequency, form count, forms with their source],
 * and the count of each form of several entries.
 */
const counted = (
  entries: ReadonlyArray<
    readonly [
      lemma: string,
      pos: string,
      frequency: number,
      formCount: number | null,
      forms: ReadonlyArray<readonly [form: string, source: number]>,
    ]
  >,
  formCounts: Readonly<Record<string, number>>,
  word: string,
  rareEntries = 100,
) => {
  const db = createDictionaryFile(":memory:");
  entries.forEach(([lemma, pos, frequency, formCount, forms], i) => {
    db.$client.run(
      "INSERT INTO entries VALUES (?, ?, ?, ?, 0, ?, NULL, NULL, ?, ?)",
      [
        i + 1,
        lemma,
        pos,
        pos.toLowerCase(),
        caseClass(lemma),
        frequency,
        formCount,
      ],
    );
    db.$client.run("INSERT INTO senses VALUES (?, 0, ?, NULL)", [
      i + 1,
      JSON.stringify([`${lemma} ${pos}`]),
    ]);
    for (const [form, source] of forms) {
      db.$client.run("INSERT INTO forms VALUES (?, ?, ?)", [
        form,
        i + 1,
        source,
      ]);
    }
  });
  for (const [form, count] of Object.entries(formCounts)) {
    db.$client.run("INSERT INTO form_counts VALUES (?, ?)", [form, count]);
  }
  return findEntriesByForm(db, word, { rareEntries }).map(
    (entry) => entry.senses[0]!.glosses[0],
  );
};

const { Lemma, Inflection } = FormSource;

describe("findEntriesByForm with word counts", () => {
  const kaka = [
    ["как", "ADV", 989, null, [["как", Lemma]]],
    [
      "ка́ка",
      "NOUN",
      21,
      4,
      [
        ["кака", Lemma],
        ["как", Inflection],
      ],
    ],
  ] as const;

  it("leaves out a rare word the form only reaches as one of its forms", () => {
    assert.deepStrictEqual(counted(kaka, { как: 4000 }, "как"), ["как ADV"]);
    // Not when the form isn't `rareEntries` times as common as the word,
    // nor with `rareEntries` 0.
    assert.deepStrictEqual(counted(kaka, { как: 2000 }, "как"), [
      "как ADV",
      "ка́ка NOUN",
    ]);
    assert.deepStrictEqual(counted(kaka, { как: 4000 }, "как", 0), [
      "как ADV",
      "ка́ка NOUN",
    ]);
  });

  it("keeps a word that is a form of the more common one, and the word itself", () => {
    assert.deepStrictEqual(
      counted(
        [
          [
            "челове́к",
            "NOUN",
            100000,
            12,
            [
              ["человек", Lemma],
              ["людей", Inflection],
              ["люди", Inflection],
            ],
          ],
          [
            "лю́ди",
            "NOUN",
            2000,
            6,
            [
              ["люди", Lemma],
              ["людей", Inflection],
            ],
          ],
        ],
        { людей: 60000, люди: 90000 },
        "людей",
      ),
      ["челове́к NOUN", "лю́ди NOUN"],
    );
    assert.deepStrictEqual(
      counted(
        [
          ["все", "PRON", 100000, 8, [["все", Lemma]]],
          [
            "всё",
            "PRON",
            10,
            1,
            [
              ["всё", Lemma],
              ["все", Inflection],
            ],
          ],
        ],
        { все: 60000 },
        "все",
      ),
      ["все PRON", "всё PRON"],
    );
  });

  it("puts a clearly more common word first", () => {
    assert.deepStrictEqual(
      counted(
        [
          [
            "ле́то",
            "NOUN",
            10237,
            18,
            [
              ["лето", Lemma],
              ["лет", Inflection],
            ],
          ],
          [
            "год",
            "NOUN",
            205396,
            26,
            [
              ["год", Lemma],
              ["лет", Inflection],
            ],
          ],
        ],
        { лет: 50000 },
        "лет",
      ),
      ["год NOUN", "ле́то NOUN"],
    );
  });

  it("doesn't put a word of few forms before a verb it isn't clearly more common than", () => {
    // `soutiens` "(I) support": the noun `soutien` is 14 times as common per
    // form as the verb `soutenir`, but its common forms are as common.
    assert.deepStrictEqual(
      counted(
        [
          [
            "soutenir",
            "VERB",
            14977,
            42,
            [
              ["soutenir", Lemma],
              ["soutiens", Inflection],
            ],
          ],
          [
            "soutien",
            "NOUN",
            9844,
            2,
            [
              ["soutien", Lemma],
              ["soutiens", Inflection],
            ],
          ],
        ],
        { soutiens: 3000 },
        "soutiens",
      ),
      ["soutenir VERB", "soutien NOUN"],
    );
  });

  it("doesn't put first a word whose count is only its headword's", () => {
    // The golf `par` is the preposition `par` to the counts.
    assert.deepStrictEqual(
      counted(
        [
          [
            "partir",
            "VERB",
            300000,
            40,
            [
              ["partir", Lemma],
              ["pars", Inflection],
            ],
          ],
          [
            "par",
            "NOUN",
            1000000,
            null,
            [
              ["par", Lemma],
              ["pars", Inflection],
            ],
          ],
        ],
        { pars: 20000 },
        "pars",
      ),
      ["partir VERB", "par NOUN"],
    );
  });
});
