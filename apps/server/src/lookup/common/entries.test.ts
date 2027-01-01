import { assert, describe, it } from "@effect/vitest";
import { createDictionaryFile } from "@dict/core/DictionaryDb";
import { caseClass } from "@dict/core/lookupKey";
import { findEntriesByForm } from "./entries.ts";
import {
  CaseClass,
  FormSource,
  GRAMMAR_SOURCE_POS,
  MORE_COMMON_THAN_SPELLED_KEY,
} from "@dict/core/schema";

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
      "INSERT OR IGNORE INTO entries VALUES (?, ?, ?, ?, 0, ?, ?, NULL, NULL, NULL, NULL)",
      [i + 1, lemma, pos, sourcePos, caseClass(lemma), features ?? null],
    );
    db.$client.run(
      "INSERT INTO senses (entry_id, idx, glosses) VALUES (?, 0, ?)",
      [
        i + 1,
        JSON.stringify([
          `${lemma} ${pos}`,
          ...(gloss === undefined ? [] : [gloss]),
        ]),
      ],
    );
    db.$client.run(
      "INSERT INTO forms (form, entry_id, source) VALUES (?, ?, ?)",
      [form, i + 1, source],
    );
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
 * entries [lemma, pos, frequency, form count, forms with their source, the
 * Wiktionary page it was built from].
 */
const counted = (
  entries: ReadonlyArray<
    readonly [
      lemma: string,
      pos: string,
      frequency: number,
      formCount: number | null,
      forms: ReadonlyArray<readonly [form: string, source: number]>,
      page?: string,
    ]
  >,
  word: string,
  spelledFactor?: number,
) => {
  const db = createDictionaryFile(":memory:");
  if (spelledFactor !== undefined) {
    db.$client.run("INSERT INTO meta VALUES (?, ?)", [
      MORE_COMMON_THAN_SPELLED_KEY,
      String(spelledFactor),
    ]);
  }
  entries.forEach(([lemma, pos, frequency, formCount, forms, page], i) => {
    db.$client.run(
      "INSERT INTO entries VALUES (?, ?, ?, ?, 0, ?, NULL, ?, ?, ?, NULL)",
      [
        i + 1,
        lemma,
        pos,
        pos.toLowerCase(),
        caseClass(lemma),
        JSON.stringify([page ?? lemma]),
        frequency,
        formCount,
      ],
    );
    db.$client.run(
      "INSERT INTO senses VALUES (?, 0, ?, NULL, NULL, NULL, NULL, NULL)",
      [i + 1, JSON.stringify([`${lemma} ${pos}`])],
    );
    for (const [form, source] of forms) {
      db.$client.run(
        "INSERT INTO forms (form, entry_id, source) VALUES (?, ?, ?)",
        [form, i + 1, source],
      );
    }
  });
  return findEntriesByForm(db, word).map(
    (entry) => entry.senses[0]!.glosses[0],
  );
};

const { Lemma, Inflection } = FormSource;

describe("findEntriesByForm with word counts", () => {
  it("keeps the order of words that are forms of one another", () => {
    // `лю́ди` is a form of `челове́к`: their counts can't be told apart.
    assert.deepStrictEqual(
      counted(
        [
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
        ],
        "людей",
      ),
      ["лю́ди NOUN", "челове́к NOUN"],
    );
  });

  it("ranks a word up past a word of its forms that is barely written", () => {
    // `jumts` is also `jumt`'s participle, and `jumt` the noun's vocative,
    // but the verb is hardly ever written.
    assert.deepStrictEqual(
      counted(
        [
          [
            "jumt",
            "VERB",
            1,
            28,
            [
              ["jumt", Lemma],
              ["jumts", Inflection],
              ["jumtu", Inflection],
            ],
          ],
          [
            "jumts",
            "NOUN",
            203,
            10,
            [
              ["jumts", Lemma],
              ["jumt", Inflection],
              ["jumtu", Inflection],
            ],
          ],
        ],
        "jumtu",
      ),
      ["jumts NOUN", "jumt VERB"],
    );
    // A name's low count is no sign it is barely written.
    assert.deepStrictEqual(
      counted(
        [
          ["Миколаїв", "PROPN", 0, 6, [["миколаєві", Inflection]]],
          [
            "Микола",
            "PROPN",
            340,
            23,
            [
              ["миколаєві", Inflection],
              ["миколаїв", Inflection],
            ],
          ],
        ],
        "миколаєві",
      ),
      ["Миколаїв PROPN", "Микола PROPN"],
    );
  });

  it("ranks a far more common word up past a word spelled as the form, where the file says so", () => {
    const words = (husky: number, factor?: number) =>
      counted(
        [
          [
            "laika",
            "NOUN",
            husky,
            7,
            [
              ["laika", Lemma],
              ["laikas", Inflection],
            ],
          ],
          [
            "laiks",
            "NOUN",
            3550,
            7,
            [
              ["laiks", Lemma],
              ["laika", Inflection],
            ],
          ],
        ],
        "laika",
        factor,
      );
    assert.deepStrictEqual(words(3, 20), ["laiks NOUN", "laika NOUN"]);
    // five times as common is not enough against the spelling
    assert.deepStrictEqual(words(500, 20), ["laika NOUN", "laiks NOUN"]);
    // nor anything, in a file without the setting
    assert.deepStrictEqual(words(3), ["laika NOUN", "laiks NOUN"]);
  });

  it("weighs a group whole when a grammar line spelled otherwise sorts inside it", () => {
    // `pirmais`, a grammar line (step 10), sorts between the word spelled as
    // the form and `pirms`, which still passes it and takes its place.
    const words = (factor?: number, pirms: number | null = 7) =>
      counted(
        [
          ["pirmā", "NUM", 3, 7, [["pirmā", Lemma]]],
          ["pirmais", "GRAMMAR", 100, 7, [["pirmā", Inflection]]],
          ["pirms", "ADV", 5000, pirms, [["pirmā", Inflection]]],
        ],
        "pirmā",
        factor,
      );
    assert.deepStrictEqual(words(20), [
      "pirms ADV",
      "pirmais GRAMMAR",
      "pirmā NUM",
    ]);
    assert.deepStrictEqual(words(), [
      "pirmā NUM",
      "pirmais GRAMMAR",
      "pirms ADV",
    ]);
    // a count guessed from the headword passes no word spelled as the form
    assert.deepStrictEqual(words(20, null), [
      "pirmā NUM",
      "pirmais GRAMMAR",
      "pirms ADV",
    ]);
  });

  it("ranks a word up past another when both counts are guesses", () => {
    // Neither has a form of its own (`armi` is both plurals), so both counts
    // are guesses from the headword: `arma` is far more common.
    assert.deepStrictEqual(
      counted(
        [
          [
            "arme",
            "NOUN",
            103,
            null,
            [
              ["arme", Lemma],
              ["armi", Inflection],
            ],
          ],
          [
            "arma",
            "NOUN",
            50595,
            null,
            [
              ["arma", Lemma],
              ["armi", Inflection],
            ],
          ],
        ],
        "armi",
      ),
      ["arma NOUN", "arme NOUN"],
    );
  });

  it("lets a guess pass only guesses", () => {
    // `bar` has a count of its own; `alfa` and `beta` only guesses.
    const counts: Record<string, readonly [number, number | null]> = {
      alfa: [100, null],
      bar: [1, 2],
      beta: [1000, null],
    };
    const words = (order: ReadonlyArray<string>) =>
      order.map((lemma) => {
        const [frequency, formCount] = counts[lemma]!;
        return [
          lemma,
          "NOUN",
          frequency,
          formCount,
          [
            [lemma, Lemma],
            ["x", Inflection],
          ],
        ] as const;
      });
    assert.deepStrictEqual(counted(words(["bar", "alfa", "beta"]), "x"), [
      "bar NOUN",
      "beta NOUN",
      "alfa NOUN",
    ]);
    assert.deepStrictEqual(counted(words(["alfa", "bar", "beta"]), "x"), [
      "alfa NOUN",
      "bar NOUN",
      "beta NOUN",
    ]);
  });

  it("puts a reflexive split from a verb's page after the tier's words", () => {
    // `creerse` has all of `creer`'s forms, so they would be forms of one
    // another and keep the tier's order; `cree` is also `crear`'s, which
    // `creer` is far more common than.
    const words = [
      ["crear", "VERB", 120000, 133, [["cree", Inflection]]],
      [
        "creer",
        "VERB",
        790000,
        127,
        [
          ["creer", Lemma],
          ["cree", Inflection],
        ],
      ],
      [
        "creerse",
        "VERB",
        1400,
        202,
        [
          ["creer", Inflection],
          ["cree", Inflection],
        ],
        "creer",
      ],
    ] as const;
    assert.deepStrictEqual(counted(words, "cree"), [
      "creer VERB",
      "crear VERB",
      "creerse VERB",
    ]);
    // Built from a page of its own, it is a word of its own, which goes
    // past no word it shares forms with; `creer` still goes past `crear`.
    assert.deepStrictEqual(
      counted(
        words.map(([lemma, pos, frequency, formCount, forms]) => [
          lemma,
          pos,
          frequency,
          formCount,
          forms,
        ]),
        "cree",
      ),
      ["creer VERB", "crear VERB", "creerse VERB"],
    );
  });

  it("doesn't take a verb for a split one because its page has no stress marks", () => {
    // The page of `чу́ти` is `чути`: `чула` is "heard" before "sensitive".
    const words = [
      ["чу́лий", "ADJ", 2, 9, [["чула", Inflection]]],
      ["чу́ти", "VERB", 3160, 30, [["чула", Inflection]], "чути"],
    ] as const;
    assert.deepStrictEqual(counted(words, "чула"), ["чу́ти VERB", "чу́лий ADJ"]);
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
        "soutiens",
      ),
      ["soutenir VERB", "soutien NOUN"],
    );
  });

  it("doesn't rank a word up on the count of its capitalised namesake", () => {
    // At the start of a sentence every capitalisation ranks alike; `alpha`
    // and the name `Alpha` are one key, but `Alpha`'s count isn't `alpha`'s.
    assert.deepStrictEqual(
      counted(
        [
          [
            "beta",
            "NOUN",
            100,
            1,
            [
              ["beta", Lemma],
              ["x", Inflection],
            ],
          ],
          [
            "alpha",
            "NOUN",
            1,
            1,
            [
              ["alpha", Lemma],
              ["x", Inflection],
            ],
          ],
          [
            "Alpha",
            "PROPN",
            10000,
            1,
            [
              ["alpha", Lemma],
              ["x", Inflection],
            ],
          ],
          [
            "gamma",
            "NOUN",
            1000000,
            1,
            [
              ["gamma", Lemma],
              ["x", Inflection],
            ],
          ],
        ],
        "X",
      ),
      // Nor do the two keep the rest in place: `gamma` still goes first.
      ["gamma NOUN", "beta NOUN", "alpha NOUN", "Alpha PROPN"],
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
        "pars",
      ),
      ["partir VERB", "par NOUN"],
    );
  });
});

describe("a rare entry of the word's own", () => {
  /** The first glosses of `word`, whose own entry has `own`'s count, beside a more common word it is a form of. */
  const order = (
    pos: string,
    word: string,
    own: readonly [frequency: number, others: ReadonlyArray<string>],
    usual: string,
    grammar: string | null,
    gloss = "rare",
    sourcePos = pos.toLowerCase(),
  ) => {
    const db = createDictionaryFile(":memory:");
    const entry = (id: number, lemma: string, frequency: number) =>
      db.$client.run(
        "INSERT INTO entries VALUES (?, ?, ?, ?, 0, ?, NULL, ?, ?, NULL, NULL)",
        [
          id,
          lemma,
          pos,
          id === 1 ? sourcePos : pos.toLowerCase(),
          caseClass(lemma),
          JSON.stringify([lemma]),
          frequency,
        ],
      );
    const sense = (id: number, text: string) =>
      db.$client.run(
        "INSERT INTO senses VALUES (?, 0, ?, NULL, NULL, NULL, NULL, NULL)",
        [id, JSON.stringify([text])],
      );
    const form = (id: number, text: string, label: string | null) =>
      db.$client.run(
        "INSERT INTO forms (form, entry_id, source, grammar) VALUES (?, ?, ?, ?)",
        [
          text,
          id,
          text === (id === 1 ? word : usual)
            ? FormSource.Lemma
            : FormSource.Inflection,
          label,
        ],
      );
    entry(1, word, own[0]);
    sense(1, gloss);
    form(1, word, null);
    for (const other of own[1]) form(1, other, "=plural");
    entry(2, usual, 1000);
    sense(2, usual);
    form(2, usual, null);
    form(2, word, grammar);
    return findEntriesByForm(db, word).map(({ lemma }) => lemma);
  };

  it("goes after the common noun it is the plural of", () => {
    // Spanish `esposas` is `esposa` "wife" before "handcuffs".
    assert.deepStrictEqual(
      order("NOUN", "esposas", [100, []], "esposa", "=plural"),
      ["esposa", "esposas"],
    );
    // Russian `годы` "a long time", whose labels name the case too.
    assert.deepStrictEqual(
      order("NOUN", "годы", [100, []], "год", "nom pl, acc pl"),
      ["год", "годы"],
    );
    // About as common, and no plural.
    assert.deepStrictEqual(
      order("NOUN", "gafas", [900, []], "gafa", "=plural"),
      ["gafas", "gafa"],
    );
    assert.deepStrictEqual(order("NOUN", "pasada", [100, []], "pasado", null), [
      "pasada",
      "pasado",
    ]);
  });

  it("with a plural of its own gives way only to a far more common one", () => {
    assert.deepStrictEqual(
      order("NOUN", "sole", [150, ["soli"]], "sola", "=plural"),
      ["sole", "sola"],
    );
    assert.deepStrictEqual(
      order("NOUN", "vite", [10, ["viti"]], "vita", "=plural"),
      ["vita", "vite"],
    );
  });

  it("goes after the common verb it is a form of", () => {
    assert.deepStrictEqual(
      order("VERB", "escucho", [100, []], "escuchar", "=1st person"),
      ["escuchar", "escucho"],
    );
  });

  it("stays first when it is a line of the grammar file", () => {
    // French `pourrait` "could, might" says more than `pouvoir` "can".
    assert.deepStrictEqual(
      order(
        "VERB",
        "pourrait",
        [100, []],
        "pouvoir",
        "=3rd person",
        "form of pouvoir: could, might",
        GRAMMAR_SOURCE_POS,
      ),
      ["pourrait", "pouvoir"],
    );
  });
});
