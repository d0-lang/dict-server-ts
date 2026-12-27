import { assert, describe, it } from "@effect/vitest";
import { lookupWord } from "../../lookup.ts";
import { dictionary, languageOf, lemmas } from "../../testing/dictionary.ts";
import { german } from "../../testing/german.ts";

describe("lookup with context", () => {
  it("puts a phrase the word is part of first", () => {
    const context = "Vor allem die Kinder.";
    assert.deepStrictEqual(lemmas(german, "de_en", "Vor", context), [
      "vor allem",
      "vor",
    ]);
    assert.deepStrictEqual(lemmas(german, "de_en", "allem", context), [
      "vor allem",
      "allem",
    ]);
  });

  it("finds a phrase written with sich by any reflexive pronoun", () => {
    assert.deepStrictEqual(
      lemmas(german, "de_en", "mache", "Ich mache mir Sorgen."),
      ["sich Sorgen machen", "machen"],
    );
  });

  it("takes the reflexive phrases are written with from the language record", () => {
    // A language whose phrases are written with `zich`, as Dutch's are.
    const german = languageOf("de_en");
    const language = {
      ...german,
      context: {
        ...german.context,
        reflexive: "zich",
        reflexives: ["zich", "me"],
      },
    };
    const db = dictionary([
      ["maken", "VERB", ["maak"]],
      ["zorg", "NOUN", ["zorgen"]],
      ["zich", "PRON"],
      ["me", "PRON"],
      ["zich zorgen maken", "VERB"],
    ]);
    assert.deepStrictEqual(
      lookupWord(db, language, "maak", "Ik maak me zorgen.", 1).entries.map(
        (entry) => entry.lemma,
      ),
      ["zich zorgen maken", "maken"],
    );
  });

  it("finds a verb phrase whose verb comes first", () => {
    const context = "Das Gesetz tritt morgen in Kraft.";
    assert.deepStrictEqual(lemmas(german, "de_en", "tritt", context), [
      "in Kraft treten",
      "treten",
    ]);
    assert.deepStrictEqual(lemmas(german, "de_en", "Kraft", context), [
      "in Kraft treten",
      "Kraft",
    ]);
  });

  it("keeps a German verb phrase together at the end of its clause", () => {
    assert.deepStrictEqual(
      lemmas(german, "de_en", "ist", "Er ist an der Uni."),
      ["sein"],
    );
    assert.deepStrictEqual(
      lemmas(german, "de_en", "ist", "Das Licht ist an."),
      ["an sein", "sein"],
    );
    assert.deepStrictEqual(
      lemmas(
        german,
        "de_en",
        "haben",
        "Es ist ein Schwein und möchte einen hellen Fonds haben.",
      ),
      ["haben"],
    );
  });

  it("keeps a German untyped phrase out of the verb bracket", () => {
    // Its rest needn't end the clause, as a separable verb's must.
    assert.deepStrictEqual(
      lemmas(german, "de_en", "heißen", "Wie heißen Sie eigentlich?"),
      ["wie heißen Sie", "heißen"],
    );
  });
});

describe("reflexive verbs", () => {
  it("finds a reflexive verb by its pronoun anywhere in the clause", () => {
    for (const [word, context] of [
      ["freue", "Ich freue mich."],
      ["freue", "Ich freue mich sehr darauf."],
      ["freue", "Er sagt, dass ich mich sehr freue."],
      ["mich", "Ich freue mich sehr darauf."],
      ["freut", "Er freut sich."],
      ["gefreut", "Ich habe mich gefreut."],
    ] as const) {
      assert.deepStrictEqual(
        lemmas(german, "de_en", word, context)[0],
        "sich freuen",
        `${word} in ${context}`,
      );
    }
  });

  it("takes an object pronoun as reflexive only with its subject, or in an imperative", () => {
    assert.deepStrictEqual(
      lemmas(german, "de_en", "freut", "Das freut mich."),
      ["freuen", "sich freuen"],
    );
    assert.deepStrictEqual(lemmas(german, "de_en", "freue", "Freue dich!"), [
      "sich freuen",
      "freuen",
    ]);
    assert.deepStrictEqual(lemmas(german, "de_en", "freut", "Er freut mich."), [
      "freuen",
      "sich freuen",
    ]);
  });

  it("takes the subject from the pronoun's own part of the sentence", () => {
    assert.deepStrictEqual(
      lemmas(german, "de_en", "freut", "Ich mache das und das freut mich.")[0],
      "freuen",
    );
    // A part that opens with its verb, or the pronoun, shares the subject
    // before it.
    assert.deepStrictEqual(
      lemmas(german, "de_en", "freue", "Ich stehe auf und freue mich.")[0],
      "sich freuen",
    );
    assert.deepStrictEqual(
      lemmas(
        german,
        "de_en",
        "machen",
        "Dass ich komme und mir Sorgen machen muss.",
      )[0],
      "sich Sorgen machen",
    );
  });

  it("reads a question opening with the verb as no imperative", () => {
    for (const context of ["Freut er dich?", "Freut dich das?"]) {
      assert.deepStrictEqual(
        lemmas(german, "de_en", "freut", context)[0],
        "freuen",
        context,
      );
    }
    assert.deepStrictEqual(
      lemmas(german, "de_en", "freut", "Freut euch!")[0],
      "sich freuen",
    );
    // Nor a verb after a conjunction that shares the subject before it.
    assert.deepStrictEqual(
      lemmas(german, "de_en", "freue", "Ich sehe das und freue dich.")[0],
      "freuen",
    );
  });

  it("takes a pronoun alone as the verb's of its own part of the sentence", () => {
    assert.deepStrictEqual(
      lemmas(german, "de_en", "sich", "Ich freue mich und er freut sich.")[0],
      "sich freuen",
    );
  });

  it("takes a reflexive pronoun only near its verb, and no noun for the verb", () => {
    assert.notDeepEqual(
      lemmas(
        german,
        "de_en",
        "bekannten",
        "Mit den bekannten Gesetzen lässt sich das nicht sagen.",
      )[0],
      "sich bekennen",
    );
    assert.notDeepEqual(
      lemmas(german, "de_en", "Wandel", "Dass sich ein Wandel vollzog.")[0],
      "sich wandeln",
    );
  });

  it("takes no grammar word for the verb of a reflexive", () => {
    const first = (word: string, context: string) =>
      lemmas(german, "de_en", word, context)[0];
    assert.strictEqual(first("ein", "Er kauft sich ein Schwein."), "ein");
    assert.strictEqual(first("sich", "Sie kauften sich ein Ziel."), "sich");
    assert.strictEqual(first("sich", "Sie müssen sich einen."), "sich einen");
  });
});
