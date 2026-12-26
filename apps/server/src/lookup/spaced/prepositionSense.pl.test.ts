import { assert, describe, it } from "@effect/vitest";
import { lookupWord } from "../lookup.ts";
import {
  dictionary,
  grammarLine,
  languageOf,
  withConstructions,
  type Word,
} from "../testing/dictionary.ts";
import { pronouns } from "../testing/polish.ts";

/** A noun whose form has a case; `people` as the importer marks them. */
const inCase = (
  lemma: string,
  form: string,
  grammar: string,
  features?: string,
): Word => [
  lemma,
  "NOUN",
  [form],
  undefined,
  "noun",
  features,
  undefined,
  { [form]: grammar },
];
const PERSON = "Referent=Person";

const polish = withConstructions(
  dictionary([
    ...pronouns,
    [
      "wyjść",
      "VERB",
      ["wyszła", "wyszedł"],
      [
        "to walk out",
        "to end a stay",
        {
          gloss: "to get married",
          takes: ["za+acc!:someone,kto,ktoś"],
        },
      ],
    ],
    [
      "wpaść",
      "VERB",
      ["wpadł"],
      [
        "to fall in",
        "to empty",
        { gloss: "to run into", takes: ["na+acc"] },
        { gloss: "to hit upon", takes: ["na+acc:pomysł"] },
      ],
    ],
    [
      "głuchy",
      "ADJ",
      [],
      [
        "unable to hear",
        "muffled",
        { gloss: "not responding", takes: ["na+acc:-ucho"] },
      ],
    ],
    [
      "zwrócić",
      "VERB",
      ["zwrócił"],
      ["to give back", { gloss: "to turn", takes: ["po+acc"] }],
    ],
    [
      "zwrócić się",
      "VERB",
      ["zwrócić", "zwrócił"],
      [
        "to be returned",
        "to pay off",
        { gloss: "to request", takes: ["o"] },
        { gloss: "to turn to", takes: ["do"] },
      ],
    ],
    [
      "wniosek",
      "NOUN",
      [],
      [
        "conclusion",
        {
          gloss: "motion [with o (+ accusative) ‘what’]",
          takes: ["o+acc"],
        },
      ],
    ],
    ["zły", "ADJ", [], ["bad", "evil", { gloss: "angry", takes: ["na+acc"] }]],
    grammarLine("za", "ADP", "+acc"),
    grammarLine("za", "ADP", "+ins"),
    grammarLine("na", "ADP", "+acc"),
    grammarLine("na", "ADP", "+loc"),
    grammarLine("kogo", "PRON", "gen, acc"),
    grammarLine("nią", "PRON", "ona:acc, ona:ins"),
    ["do", "ADP"],
    ["o", "ADP"],
    ["i", "CCONJ"],
    ["jesteś", "AUX"],
    ["wczoraj", "ADV"],
    ["wrócić", "VERB", ["wróciła"]],
    ["wpływ", "NOUN"],
    inCase("kto", "kogo", "gen sg, acc sg"),
    inCase("kolega", "kolegę", "acc sg", PERSON),
    inCase("kolega", "kolegą", "ins sg", PERSON),
    inCase("muzyka", "muzyka", "nom sg"),
    inCase("muzyk", "muzyka", "gen sg, acc sg", PERSON),
    inCase("drzwi", "drzwi", "nom pl, gen pl, acc pl"),
    inCase("pomysł", "pomysł", "nom sg, acc sg"),
    inCase("ucho", "ucho", "nom sg, acc sg"),
    inCase("prośba", "prośby", "nom pl, acc pl"),
    inCase("godzina", "godzinę", "acc sg"),
    inCase("dziecko", "dzieci", "nom pl, acc pl"),
    inCase("pomoc", "pomoc", "nom sg, acc sg"),
    inCase("szef", "szefa", "gen sg, acc sg"),
  ]),
  "pl",
);

/** The first two senses of the entry with `lemma`. */
const opens = (lemma: string, word: string, context?: string) =>
  lookupWord(polish, languageOf("pl_en"), word, context)
    .entries.find((entry) => entry.lemma === lemma)
    ?.senses.slice(0, 2)
    .map(({ glosses }) => glosses[0]);

const WALK_OUT = ["to walk out", "to end a stay"];
const MARRY = ["to walk out", "to get married (with za + someone)"];

describe("the sense a preposition after the word says is meant", () => {
  const wyszła = (context?: string) => opens("wyjść", "wyszła", context);
  const wyszedł = (context: string) => opens("wyjść", "wyszedł", context);

  it("comes second, after the plain one, with the case it asks for", () => {
    assert.deepStrictEqual(wyszła("Wyszła za kolegę."), MARRY);
    assert.deepStrictEqual(wyszła("Wyszła wczoraj za kolegę."), MARRY);
    assert.deepStrictEqual(wyszła("Wyszła za kolegą."), WALK_OUT);
    assert.deepStrictEqual(wyszła("Wyszła wczoraj."), WALK_OUT);
    assert.deepStrictEqual(wyszła(), WALK_OUT);
  });

  it("doesn't name a preposition Wiktionary's own note names", () => {
    assert.deepStrictEqual(opens("wniosek", "wniosek", "Wniosek o pomoc."), [
      "conclusion",
      "motion [with o (+ accusative) ‘what’]",
    ]);
  });

  it("only with a noun the line names", () => {
    // Out the door, not a husband.
    assert.deepStrictEqual(wyszedł("Wyszedł za drzwi."), WALK_OUT);
    // `muzyka` is "music" first, but the accusative is the musician.
    assert.deepStrictEqual(wyszła("Wyszła za muzyka."), MARRY);
    assert.deepStrictEqual(opens("wpaść", "wpadł", "Wpadł na pomysł."), [
      "to fall in",
      "to hit upon (with na + something)",
    ]);
    assert.deepStrictEqual(opens("wpaść", "wpadł", "Wpadł na kolegę."), [
      "to fall in",
      "to run into (with na)",
    ]);
    assert.deepStrictEqual(opens("głuchy", "głuchy", "Głuchy na prośby."), [
      "unable to hear",
      "not responding (with na)",
    ]);
    assert.deepStrictEqual(opens("głuchy", "głuchy", "Głuchy na ucho."), [
      "unable to hear",
      "muffled",
    ]);
  });

  it("with `!`, not in a form that is another case too", () => {
    // Married her, or went out after her.
    assert.deepStrictEqual(wyszedł("Wyszedł za nią."), WALK_OUT);
  });

  it("of a preposition that opens the clause too", () => {
    assert.deepStrictEqual(wyszła("Za kogo ona wyszła?"), MARRY);
    assert.deepStrictEqual(opens("zły", "zły", "Na kogo jesteś zły?"), [
      "bad",
      "angry (with na)",
    ]);
    assert.deepStrictEqual(wyszła("Za kogo wróciła i wyszła?"), WALK_OUT);
  });

  it("not where the preposition is another word's", () => {
    // `za + time` has it: "left in an hour".
    assert.deepStrictEqual(wyszła("Wyszła za godzinę."), WALK_OUT);
    assert.deepStrictEqual(wyszła("Wyszła i wróciła za kolegę."), WALK_OUT);
    assert.deepStrictEqual(wyszła("Wyszła, za kolegę."), WALK_OUT);
  });

  it("not after an adjective's noun", () => {
    assert.deepStrictEqual(opens("zły", "zły", "Jest zły na dzieci."), [
      "bad",
      "angry (with na)",
    ]);
    assert.deepStrictEqual(opens("zły", "zły", "Ma zły wpływ na dzieci."), [
      "bad",
      "evil",
    ]);
  });

  it("goes by the nearest, on a reflexive too", () => {
    const zwrócił = (context: string) =>
      opens("zwrócić się", "zwrócił", context);
    assert.deepStrictEqual(zwrócił("Zwrócił się do szefa o pomoc."), [
      "to be returned",
      "to turn to (with do)",
    ]);
    assert.deepStrictEqual(zwrócił("Zwrócił się o pomoc."), [
      "to be returned",
      "to request (with o)",
    ]);
    // Returned something to the boss: no `się`, so not what `zwrócić się do` means.
    assert.deepStrictEqual(zwrócił("Zwrócił pomysł do szefa."), [
      "to be returned",
      "to pay off",
    ]);
  });
});

describe("cards of `za`, by what is after it", () => {
  const za = (context: string) => {
    const [first] = lookupWord(
      polish,
      languageOf("pl_en"),
      "za",
      context,
    ).entries;
    return [
      first?.lemma,
      first?.senses[0]?.glosses[0]?.split(":")[0],
      first?.labels,
    ];
  };

  it("tells whom one marries, whom one follows and where one goes", () => {
    const labels = ["construction"];
    assert.deepStrictEqual(za("Wyszła za kolegę."), [
      "wyjść za",
      "to marry, of a woman",
      labels,
    ]);
    for (const context of ["Wyszła za kolegą.", "Wyszedł za nią."]) {
      assert.deepStrictEqual(za(context), [
        "za",
        "after, following someone",
        labels,
      ]);
    }
    assert.deepStrictEqual(za("Wyszedł za drzwi."), [
      "za",
      "behind, beyond, out of",
      labels,
    ]);
  });
});
