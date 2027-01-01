import { assert, describe, it } from "@effect/vitest";
import { dictionary, lemmas } from "../testing/dictionary.ts";
import { german } from "../testing/german.ts";

describe("lookup with context", () => {
  it("finds a separable verb from either half", () => {
    const context = "Die Sitzung fand gestern in Berlin statt.";
    assert.deepStrictEqual(lemmas(german, "de_en", "fand", context), [
      "stattfinden",
      "finden",
    ]);
    assert.deepStrictEqual(lemmas(german, "de_en", "statt", context), [
      "stattfinden",
      "statt",
    ]);
  });

  it("keeps a separable verb together across a word with periods inside", () => {
    assert.deepStrictEqual(
      lemmas(german, "de_en", "fand", "Er fand in comp.os.minix statt."),
      ["stattfinden", "finden"],
    );
  });

  it("keeps a separable verb together across a date", () => {
    for (const context of [
      "Die Sitzung fand am 17. Oktober statt.",
      "Die Sitzung fand vom 3. bis 5. Mai statt.",
      "Die Sitzung fand am 17.10. statt.",
      "Die Sitzung fand an seinem 50. Geburtstag statt.",
    ]) {
      assert.deepStrictEqual(
        lemmas(german, "de_en", "fand", context),
        ["stattfinden", "finden"],
        context,
      );
    }
    assert.deepStrictEqual(
      lemmas(german, "de_en", "fand", "Er fand Nummer 3. Gäste kamen statt."),
      ["finden"],
    );
  });

  it("keeps a separable verb together across an abbreviation", () => {
    for (const context of [
      "Die Sitzung fand ca. drei Tage später statt.",
      "Die Sitzung fand z. B. im Mai statt.",
      "Die Sitzung fand nach Art. 5 statt.",
    ]) {
      assert.deepStrictEqual(
        lemmas(german, "de_en", "fand", context),
        ["stattfinden", "finden"],
        context,
      );
    }
    assert.deepStrictEqual(
      lemmas(german, "de_en", "fand", "Er fand Äpfel usw. Gäste kamen statt."),
      ["finden"],
    );
  });

  it("only takes a particle at the end of its clause", () => {
    assert.deepStrictEqual(
      lemmas(german, "de_en", "geht", "Er geht mit ihr ins Kino."),
      ["gehen"],
    );
    assert.deepStrictEqual(
      lemmas(german, "de_en", "fand", "Er fand statt Geld nur Steine."),
      ["finden"],
    );
  });

  it("looks past an und that joins two words inside the clause", () => {
    const context =
      "Die Länder wirken bei der Gesetzgebung und Verwaltung mit.";
    assert.deepStrictEqual(lemmas(german, "de_en", "wirken", context), [
      "mitwirken",
      "wirken",
    ]);
  });

  it("ignores words inside the clause that look like verb forms", () => {
    // `deutsche ein` is also a form of `eindeutschen`
    assert.deepStrictEqual(
      lemmas(
        german,
        "de_en",
        "lenkt",
        "Schließlich lenkt die deutsche Regierung ein.",
      ),
      ["einlenken", "lenken"],
    );
  });

  it("takes no capitalised word inside the sentence for the verb", () => {
    const context = "Er sah die Spiele mit Freunden an.";
    assert.deepStrictEqual(lemmas(german, "de_en", "Spiele", context), [
      "Spiel",
    ]);
    assert.deepStrictEqual(
      lemmas(german, "de_en", "spielt", "Er spielt die Spiele an."),
      ["anspielen", "spielen"],
    );
    // nor for the particle
    assert.deepStrictEqual(
      lemmas(german, "de_en", "habe", "Ich habe das Handy in der Hand."),
      ["haben"],
    );
  });

  it("leaves a particle past a conjunction to a verb after it", () => {
    assert.deepStrictEqual(
      lemmas(
        german,
        "de_en",
        "geht",
        "Er geht nach Hause und kommt morgen mit.",
      ),
      ["gehen"],
    );
    assert.deepStrictEqual(
      lemmas(
        german,
        "de_en",
        "kommt",
        "Er geht nach Hause und kommt morgen mit.",
      ),
      ["mitkommen", "kommen"],
    );
  });

  it("reads a comma between two words of a list as inside the clause", () => {
    const context =
      "und lassen sich in isolierten,\nbefestigten Außenposten nieder.";
    assert.deepStrictEqual(lemmas(german, "de_en", "nieder", context), [
      "sich niederlassen",
      "nieder",
    ]);
    assert.deepStrictEqual(lemmas(german, "de_en", "lassen", context), [
      "sich niederlassen",
      "lassen",
    ]);
    assert.strictEqual(
      lemmas(german, "de_en", "sich", context)[0],
      "sich niederlassen",
    );
    assert.deepStrictEqual(
      lemmas(german, "de_en", "lud", "Er lud Freunde, Nachbarn und mich ein."),
      ["einladen", "laden"],
    );
  });

  it("takes a particle before a listing comma", () => {
    assert.deepStrictEqual(
      lemmas(
        german,
        "de_en",
        "kamen",
        "Alle kamen zusammen, standen beieinander.",
      )[0],
      "zusammenkommen",
    );
  });

  it("takes no adjective before a listing comma for the verb", () => {
    assert.deepStrictEqual(
      lemmas(
        german,
        "de_en",
        "auf",
        "Ich hänge den frischen, kleinen Kranz auf.",
      ),
      ["aufhängen", "auf"],
    );
  });

  it("leaves a particle past a listing comma to a verb after it", () => {
    const context = "Sie räumten, kauften ein.";
    assert.deepStrictEqual(lemmas(german, "de_en", "räumten", context), [
      "räumen",
    ]);
    assert.deepStrictEqual(lemmas(german, "de_en", "kauften", context), [
      "einkaufen",
      "kaufen",
    ]);
  });

  it("reads lists of pronouns, nouns with articles, and nouns in any case", () => {
    const lud = (context: string, word = "lud") =>
      lemmas(german, "de_en", word, context)[0];
    assert.strictEqual(lud("Er lud mich, dich und ihn ein."), "einladen");
    assert.strictEqual(
      lud("er lud freunde, nachbarn und mich ein."),
      "einladen",
    );
    assert.strictEqual(
      lud("ER LUD FREUNDE, NACHBARN UND MICH EIN.", "LUD"),
      "einladen",
    );
    assert.strictEqual(
      lemmas(german, "de_en", "nahm", "Er nahm den Hut, die Jacke ab.")[0],
      "abnehmen",
    );
  });

  it("leaves a particle after a comma between two clauses to its own verb", () => {
    const context = "Er rief sie, sie kam an.";
    assert.notInclude(lemmas(german, "de_en", "rief", context), "anrufen");
    assert.strictEqual(lemmas(german, "de_en", "an", context)[0], "ankommen");
  });

  it("reads a list of three or more", () => {
    assert.strictEqual(
      lemmas(
        german,
        "de_en",
        "lud",
        "Er lud Freunde, Nachbarn, Kollegen und mich ein.",
      )[0],
      "einladen",
    );
  });

  it("takes a pronoun after a comma for a new clause unless the list goes on", () => {
    assert.notInclude(
      lemmas(german, "de_en", "rief", "Er rief sie, sie kommt morgen an."),
      "anrufen",
    );
  });

  it("keeps a particle past the first conjunction for a verb after it", () => {
    const context =
      "Sie räumten gestern und kauften den frischen, kleinen Kranz ein.";
    assert.notInclude(lemmas(german, "de_en", "räumten", context), "einräumen");
    assert.strictEqual(
      lemmas(german, "de_en", "kauften", context)[0],
      "einkaufen",
    );
    assert.strictEqual(lemmas(german, "de_en", "ein", context)[0], "einkaufen");
  });

  it("reads lists for each copy of the word", () => {
    assert.includeMembers(
      lemmas(
        german,
        "de_en",
        "an",
        "Er rief sie an. Sie kam mit Freunden, Nachbarn und mir an.",
      ),
      ["anrufen", "ankommen"],
    );
  });

  it("finds a particle before a comma that a list doesn't take", () => {
    const context = "Er stellt das sicher, schneller geht es nicht.";
    assert.strictEqual(
      lemmas(german, "de_en", "stellt", context)[0],
      "sicherstellen",
    );
    assert.strictEqual(
      lemmas(german, "de_en", "sicher", context)[0],
      "sicherstellen",
    );
  });
});

describe("reflexive separable verbs", () => {
  it("finds a separable verb that is only reflexive from either half", () => {
    const context = "Sie lassen sich hier nieder.";
    assert.deepStrictEqual(
      lemmas(german, "de_en", "nieder", context)[0],
      "sich niederlassen",
    );
    assert.deepStrictEqual(
      lemmas(german, "de_en", "lassen", context)[0],
      "sich niederlassen",
    );
  });

  it("puts one whose pronoun doesn't agree with the subject last", () => {
    for (const context of [
      "Sie lassen mich hier nieder.",
      "Er lässt mich hier nieder.",
    ]) {
      const found = lemmas(german, "de_en", "nieder", context);
      assert.notStrictEqual(found[0], "sich niederlassen", context);
      assert.strictEqual(found.at(-1), "sich niederlassen", context);
    }
    assert.strictEqual(
      lemmas(german, "de_en", "nieder", "Ich lasse mich hier nieder.")[0],
      "sich niederlassen",
    );
  });
});

describe("words that aren't the verb", () => {
  it("joins a particle only to a word that may be a verb", () => {
    // `alt` + `er` is `alter`, of `altern`.
    assert.deepStrictEqual(lemmas(german, "de_en", "Er", "Er ist alt."), [
      "er",
    ]);
    assert.deepStrictEqual(
      lemmas(german, "de_en", "alt", "Er ist alt.")[0],
      "alt",
    );
    // A form found only apart still counts.
    const context = "Er visiert das Ziel an.";
    assert.deepStrictEqual(lemmas(german, "de_en", "visiert", context), [
      "anvisieren",
    ]);
    assert.strictEqual(lemmas(german, "de_en", "an", context)[0], "anvisieren");
  });

  it("takes no adjective between an article and its noun for the verb", () => {
    const context = "Schließlich lenkt die deutsche Regierung ein.";
    assert.notInclude(
      lemmas(german, "de_en", "deutsche", context),
      "eindeutschen",
    );
    assert.strictEqual(lemmas(german, "de_en", "ein", context)[0], "einlenken");
  });
});

describe("an infinitive after the particle", () => {
  it("ends the clause at a particle before zu and an infinitive", () => {
    const context = "Er fing an zu schreien.";
    assert.strictEqual(lemmas(german, "de_en", "fing", context)[0], "anfangen");
    assert.strictEqual(lemmas(german, "de_en", "an", context)[0], "anfangen");
  });

  it("ends it before an infinitive with zu inside", () => {
    assert.strictEqual(
      lemmas(german, "de_en", "fing", "Er fing an aufzuräumen.")[0],
      "anfangen",
    );
  });

  it("takes zu before a word that is no infinitive for a preposition", () => {
    assert.deepStrictEqual(
      lemmas(german, "de_en", "kommt", "Er kommt mit zu Weihnachten."),
      ["kommen"],
    );
  });
});

describe("an imperative", () => {
  it("joins the particle to the infinitive of a verb opening the clause", () => {
    const context = "Komm doch mit!";
    assert.strictEqual(
      lemmas(german, "de_en", "Komm", context)[0],
      "mitkommen",
    );
    assert.strictEqual(lemmas(german, "de_en", "mit", context)[0], "mitkommen");
    assert.strictEqual(
      lemmas(german, "de_en", "nieder", "Lass dich hier nieder!")[0],
      "sich niederlassen",
    );
  });

  it("joins it only where the verb opens its clause", () => {
    assert.deepStrictEqual(
      lemmas(german, "de_en", "komm", "Er sagt mir komm mit."),
      ["kommen"],
    );
  });
});

describe("a separable verb with its reflexive pronoun", () => {
  const first = (word: string, context: string) =>
    lemmas(german, "de_en", word, context)[0];

  it("is the reflexive, from any of its words", () => {
    const context = "Ich stelle mich vor.";
    for (const word of ["stelle", "mich", "vor"]) {
      assert.strictEqual(first(word, context), "sich vorstellen");
    }
  });

  it("is the plain verb where the pronoun is its object", () => {
    assert.strictEqual(first("stelle", "Ich stelle dich vor."), "vorstellen");
  });

  it("leaves the reflexive without a particle", () => {
    assert.strictEqual(first("stelle", "Ich stelle mich."), "sich stellen");
  });
});

describe("a separable verb written apart", () => {
  const apart = dictionary([
    ["kaputt", "ADJ"],
    ["gut", "ADJ"],
    ["gehen", "VERB", ["gegangen"]],
    ["kaputtgehen", "VERB", ["kaputtgegangen"]],
    ["schreiben", "VERB", ["geschrieben"]],
    ["gutschreiben", "VERB", ["gutgeschrieben"]],
  ]);
  const first = (word: string, context: string) =>
    lemmas(apart, "de_en", word, context)[0];

  it("is found from either part where both spellings mean the same", () => {
    const context = "Das Auto ist kaputt gegangen.";
    assert.strictEqual(first("gegangen", context), "kaputtgehen");
    assert.strictEqual(first("kaputt", context), "kaputtgehen");
    assert.strictEqual(first("kaputt", "Kaputt, gegangen."), "kaputt");
  });

  it("isn't where they don't: gut geschrieben is well written", () => {
    assert.strictEqual(
      first("geschrieben", "Das ist gut geschrieben."),
      "schreiben",
    );
  });
});
