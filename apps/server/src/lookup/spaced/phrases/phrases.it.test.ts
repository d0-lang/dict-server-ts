import { assert, describe, it } from "@effect/vitest";
import { lookupWord } from "../../lookup.ts";
import { languageOf, lemmas } from "../../testing/dictionary.ts";
import { italian } from "../../testing/italian.ts";

describe("Italian phrases ending in a contracted word", () => {
  it("match a preposition merged with the article, elided or not", () => {
    assert.deepStrictEqual(
      lemmas(italian, "it_en", "causa", "Siamo rimasti a causa della pioggia."),
      ["a causa di", "causa"],
    );
    assert.deepStrictEqual(
      lemmas(italian, "it_en", "grazie", "Ce l'ha fatta grazie all'aiuto."),
      ["grazie a", "grazie"],
    );
  });

  it("don't match a contraction away from the verb by the word after it", () => {
    // `economia` is no word of `stare a`, whose `a` `all'` stands for.
    const context = "Cosa sta succedendo all'economia italiana?";
    assert.deepStrictEqual(
      lemmas(italian, "it_en", "all'economia", context, 20),
      ["economia", "all'"],
    );
    assert.deepStrictEqual(lemmas(italian, "it_en", "sta", context, 5), [
      "stare",
    ]);
    assert.deepStrictEqual(
      lemmas(italian, "it_en", "a", "Sta a guardare.", 4),
      ["stare a", "a"],
    );
  });

  it("don't match a word that is no contraction of the last word", () => {
    assert.deepStrictEqual(
      lemmas(italian, "it_en", "causa", "Siamo rimasti a causa la pioggia."),
      ["causa"],
    );
  });
});

describe("reflexive verbs", () => {
  it("finds a reflexive verb's page by its forms with the pronoun", () => {
    for (const [word, context] of [
      ["alzo", "Mi alzo presto."],
      ["alzata", "Mi sono alzata presto."],
    ] as const) {
      assert.deepStrictEqual(
        lemmas(italian, "it_en", word, context)[0],
        "alzarsi",
        `${word} in ${context}`,
      );
    }
    assert.deepStrictEqual(
      lemmas(italian, "it_en", "alzo", "Alzo la mano.")[0],
      "alzare",
    );
  });

  it("puts the plain verb first where si + verb + che is impersonal", () => {
    assert.deepStrictEqual(
      lemmas(italian, "it_en", "ritiene", "Si ritiene che sia vero.").slice(
        0,
        2,
      ),
      ["ritenere", "ritenersi"],
    );
    // A reflexive's page shares no plain forms: it still comes, last.
    assert.deepStrictEqual(
      lemmas(italian, "it_en", "pensava", "Si pensava che fosse vero."),
      ["pensare", "pensarsi"],
    );
    assert.deepStrictEqual(
      lemmas(italian, "it_en", "ritiene", "Lui si ritiene che sia.")[0],
      "ritenersi",
    );
  });

  it("reads a causative's pronoun as the infinitive's doer, but si as its own", () => {
    assert.deepStrictEqual(
      lemmas(italian, "it_en", "fa", "Ti fa ridere.")[0],
      "fare",
    );
    // an adverb before the infinitive
    assert.deepStrictEqual(
      lemmas(italian, "it_en", "fa", "Ti fa sempre ridere.")[0],
      "fare",
    );
    // `devi` is no infinitive: "if you hurt yourself you must pay"
    assert.deepStrictEqual(
      lemmas(italian, "it_en", "fai", "Se ti fai male devi pagare.")[0],
      "farsi",
    );
    // nor is `fa`, a grammar line's form that `fare` spells (constructed)
    assert.deepStrictEqual(
      lemmas(italian, "it_en", "fai", "Ti fai sempre fa.")[0],
      "farsi",
    );
    // `notare` is an infinitive, though also a form of `nuotare`
    assert.deepStrictEqual(
      lemmas(italian, "it_en", "inizia", "Si inizia a notare.")[0],
      "iniziare",
    );
    assert.deepStrictEqual(
      lemmas(italian, "it_en", "fece", "Si fece sentire.")[0],
      "farsi",
    );
  });

  it("says what an impersonal reflexive covers, and labels its plain verb", () => {
    const { entries } = lookupWord(
      italian,
      languageOf("it_en"),
      "ritiene",
      "Si ritiene che sia vero.",
    );
    assert.deepStrictEqual(
      entries.map((entry) => [entry.lemma, entry.match, entry.labels]),
      [
        ["ritenere", undefined, ["impersonal si"]],
        ["ritenersi", ["Si ritiene"], undefined],
      ],
    );
  });
});
