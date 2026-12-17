import { assert, describe, it } from "@effect/vitest";
import { lookupWord } from "../../lookup.ts";
import {
  dictionary,
  languageOf,
  lemmas,
  type Word,
  withArchaicForms,
} from "../../testing/dictionary.ts";
import { german } from "../../testing/german.ts";

describe("segments", () => {
  it("splits a compound into parts as written", () => {
    assert.deepStrictEqual(
      lookupWord(german, languageOf("de_en"), "Gemüsefonds"),
      {
        entries: [
          {
            lemma: "Gemüse",
            pos: "NOUN",
            senses: [{ glosses: ["[Gemüse]"] }],
          },
          {
            lemma: "Fonds",
            pos: "NOUN",
            senses: [{ glosses: ["[Fonds]"] }],
          },
        ],
        segments: [
          { text: "Gemüse", entries: [0] },
          { text: "fonds", entries: [1] },
        ],
      },
    );
  });

  it("splits a compound whose only entries are archaic", () => {
    const db = withArchaicForms(
      dictionary([
        ["Gemüse", "NOUN"],
        ["Fonds", "NOUN"],
        ["Suppengrund", "NOUN", [], ["(old)"], "", "Style=Arch"],
        ["Altwort", "NOUN", [], ["(old)"], "", "Style=Arch"],
      ]),
      [
        ["Gemüsefonds", "Suppengrund"],
        ["Altworte", "Altwort"],
      ],
    );
    assert.deepStrictEqual(
      lemmas(db, "de_en", "Gemüsefonds", "Wir kochen Gemüsefonds.", 11),
      ["Gemüse", "Fonds"],
    );
    // One that doesn't split keeps them.
    assert.deepStrictEqual(lemmas(db, "de_en", "Altworte"), ["Altwort"]);
    // So does one with a part that is no word in use: `abc` is a
    // preposition, and the lowercase word no acronym `ABC`.
    const partless = withArchaicForms(
      dictionary([
        ["abc", "ADP"],
        ["ABC", "NOUN"],
        ["Baum", "NOUN"],
        ["Altwort", "NOUN", [], ["(old)"], "", "Style=Arch"],
      ]),
      [["abcbaum", "Altwort"]],
    );
    assert.deepStrictEqual(lemmas(partless, "de_en", "abcbaum"), ["Altwort"]);
  });

  it("reads a modifier as a noun with a linker before a verb", () => {
    const db = dictionary([
      ["spitzen", "VERB"],
      ["Spitze", "NOUN", ["spitzen"]],
      ["Gastronomie", "NOUN"],
    ]);
    assert.deepStrictEqual(
      lookupWord(db, languageOf("de_en"), "Spitzengastronomie").segments,
      [
        { text: "Spitze", entries: [0] },
        { text: "n" },
        { text: "gastronomie", entries: [1] },
      ],
    );
    assert.deepStrictEqual(lemmas(db, "de_en", "Spitzengastronomie"), [
      "Spitze",
      "Gastronomie",
    ]);
  });

  it("explains a modifier by its prefix entry when it has one", () => {
    assert.deepStrictEqual(lemmas(german, "de_en", "Sonderausstellungen"), [
      "sonder-",
      "Ausstellung",
    ]);
  });

  it("reads a name's genitive as the name, not a compound", () => {
    assert.deepStrictEqual(lemmas(german, "de_en", "Dortmunds"), ["Dortmund"]);
    assert.strictEqual(
      lookupWord(german, languageOf("de_en"), "Dortmunds").segments,
      undefined,
    );
  });

  describe("of several ways to cut a word", () => {
    /** A dictionary whose entries have word counts, by lemma. */
    const counted = (
      words: ReadonlyArray<Word>,
      counts: Readonly<Record<string, number>> = {},
    ) => {
      const db = dictionary(words);
      for (const [lemma, count] of Object.entries(counts)) {
        db.$client.run("UPDATE entries SET frequency = ? WHERE lemma = ?", [
          count,
          lemma,
        ]);
      }
      return db;
    };
    const cut = (db: ReturnType<typeof dictionary>, word: string) =>
      lookupWord(db, languageOf("de_en"), word)
        .segments?.map((s) =>
          s.entries === undefined ? `(${s.text})` : s.text,
        )
        .join("|");

    it("takes the commoner parts, not the longest head", () => {
      const db = counted(
        [
          ["Kult", "NOUN"],
          ["Kultur", "NOUN"],
          ["Urgeschichte", "NOUN"],
          ["Geschichte", "NOUN"],
        ],
        { Kult: 50, Kultur: 1000, Urgeschichte: 5, Geschichte: 5000 },
      );
      assert.strictEqual(cut(db, "Kulturgeschichte"), "Kultur|geschichte");
    });

    it("gives a capitalised word a noun as its head", () => {
      const db = counted([
        ["Abschnitt", "NOUN", ["Abschnitts"]],
        ["senden", "VERB", ["sende"]],
        ["Ende", "NOUN"],
        ["fern", "ADJ"],
        ["sehen", "VERB"],
        ["Ehe", "NOUN", ["Ehen"]],
      ]);
      assert.strictEqual(cut(db, "Abschnittsende"), "Abschnitt|(s)|ende");
      // An infinitive is a noun too.
      assert.strictEqual(cut(db, "Fernsehen"), "Fern|sehen");
    });

    it("joins a modifier as other compounds join it", () => {
      const db = counted(
        [
          ["Zahn", "NOUN", ["Zahns"]],
          ["Seide", "NOUN"],
          ["Eid", "NOUN", ["Eide"]],
          ["Zahnarzt", "NOUN"],
          ["Arzt", "NOUN"],
          ["Geburt", "NOUN"],
          ["Tag", "NOUN"],
          ["Stag", "NOUN"],
          ["Geburtsort", "NOUN"],
          ["Ort", "NOUN"],
        ],
        { Seide: 100, Eid: 1000, Tag: 5000, Stag: 1 },
      );
      assert.strictEqual(cut(db, "Zahnseide"), "Zahn|seide");
      assert.strictEqual(cut(db, "Geburtstag"), "Geburt|(s)|tag");
    });

    it("reads a verb stem as a modifier, after a noun", () => {
      const db = counted(
        [
          ["kleben", "VERB", ["klebest"]],
          ["Streifen", "NOUN"],
          ["Reifen", "NOUN"],
          ["ausweichen", "VERB", ["ausweichst"]],
          ["Stelle", "NOUN"],
          ["Elle", "NOUN"],
          ["leben", "VERB", ["lebe"]],
          ["Leber", "NOUN"],
          ["Egel", "NOUN"],
          ["Regel", "NOUN"],
        ],
        { leben: 10000, Regel: 1000, Leber: 100, Egel: 1 },
      );
      assert.strictEqual(cut(db, "Klebestreifen"), "Kleb|(e)|streifen");
      assert.deepStrictEqual(lemmas(db, "de_en", "Ausweichstelle"), [
        "ausweichen",
        "Stelle",
      ]);
      assert.strictEqual(cut(db, "Leberegel"), "Leber|egel");
      // A noun's plural joins as well as a verb's stem.
      const teeth = counted(
        [
          ["Zahn", "NOUN", ["Zähne"]],
          ["zähnen", "VERB"],
          ["putzen", "VERB"],
        ],
        { Zahn: 7000, zähnen: 400 },
      );
      assert.strictEqual(cut(teeth, "Zähneputzen"), "Zähne|putzen");
    });

    it("reads a noun less its e, unless the modifier is a word as it stands", () => {
      const db = counted([
        ["Schule", "NOUN"],
        ["schulen", "VERB", ["schul"]],
        ["Gebäude", "NOUN"],
        // Another compound begins with `Schul`.
        ["Schulhof", "NOUN"],
        ["Hof", "NOUN"],
        ["Gote", "NOUN"],
        ["Land", "NOUN"],
        ["nicht", "PART"],
        ["Nichte", "NOUN"],
        ["nicht", "ADV"],
        ["Zustimmung", "NOUN"],
      ]);
      assert.deepStrictEqual(lemmas(db, "de_en", "Schulgebäude"), [
        "Schule",
        "schulen",
        "Gebäude",
      ]);
      assert.strictEqual(cut(db, "Gotland"), undefined);
      assert.deepStrictEqual(lemmas(db, "de_en", "Nichtzustimmung"), [
        "nicht",
        "Zustimmung",
      ]);
    });

    it("shows a verb stem before a noun less its e when the verb is commoner", () => {
      const db = counted(
        [
          ["Schwebe", "NOUN"],
          ["schweben", "VERB", ["schweb"]],
          ["Stoff", "NOUN"],
          ["Schwebteilchen", "NOUN"],
          ["Teilchen", "NOUN"],
        ],
        { Schwebe: 32, schweben: 2277 },
      );
      assert.deepStrictEqual(lemmas(db, "de_en", "Schwebstoff"), [
        "schweben",
        "Schwebe",
        "Stoff",
      ]);
    });

    it("offers the other words a modifier may be", () => {
      const db = counted(
        [
          ["rechts", "ADV"],
          ["Recht", "NOUN", ["rechts"]],
          ["Form", "NOUN"],
          ["firmen", "VERB"],
          ["Firma", "NOUN", ["firmen"]],
          ["Gründer", "NOUN"],
          ["Koch", "NOUN"],
          ["kochen", "VERB", ["koch"]],
          ["Wasser", "NOUN"],
          ["Haus", "NOUN"],
          ["hausen", "VERB", ["haus"]],
          ["Tür", "NOUN"],
          ["Studie", "NOUN", ["studien"]],
          ["Studium", "NOUN", ["studien"]],
          ["Abbruch", "NOUN"],
          ["Lese", "NOUN"],
          ["lesen", "VERB"],
          ["Übung", "NOUN"],
        ],
        {
          Koch: 607,
          kochen: 11986,
          Haus: 60000,
          hausen: 200,
          Lese: 1899,
          lesen: 43201,
        },
      );
      assert.deepStrictEqual(lemmas(db, "de_en", "Rechtsform"), [
        "rechts",
        "Recht",
        "Form",
      ]);
      // Not a verb spelled as the modifier, beside a noun.
      assert.deepStrictEqual(lemmas(db, "de_en", "Firmengründer"), [
        "Firma",
        "Gründer",
      ]);
      assert.deepStrictEqual(lemmas(db, "de_en", "Kochwasser"), [
        "Koch",
        "kochen",
        "Wasser",
      ]);
      assert.deepStrictEqual(lemmas(db, "de_en", "Haustür"), ["Haus", "Tür"]);
      // The verb's stem and its linker.
      assert.deepStrictEqual(lemmas(db, "de_en", "Leseübung"), [
        "Lese",
        "lesen",
        "Übung",
      ]);
      assert.deepStrictEqual(lemmas(db, "de_en", "Studienabbruch"), [
        "Studie",
        "Studium",
        "Abbruch",
      ]);
    });

    it("reads a modifier first as the dictionary's other compounds do", () => {
      const db = counted([
        ["Elb", "NOUN"],
        ["Elbe", "PROPN"],
        ["Tunnel", "NOUN"],
        ["Ufer", "NOUN"],
      ]);
      const read = (form: string, word: string, lemma: string) =>
        db.$client.run(
          `INSERT INTO modifiers (form, word, entry_id)
           SELECT ?, ?, id FROM entries WHERE lemma = ?`,
          [form, word, lemma],
        );
      // Without such compounds, the word as written comes first.
      assert.deepStrictEqual(lemmas(db, "de_en", "Elbtunnel"), [
        "Elb",
        "Elbe",
        "Tunnel",
      ]);
      // The word split doesn't count itself.
      read("elb", "elbtunnel", "Elbe");
      assert.deepStrictEqual(lemmas(db, "de_en", "Elbtunnel"), [
        "Elb",
        "Elbe",
        "Tunnel",
      ]);
      read("elb", "elbufer", "Elbe");
      assert.deepStrictEqual(lemmas(db, "de_en", "Elbtunnel"), [
        "Elbe",
        "Elb",
        "Tunnel",
      ]);
    });

    it("reads a particle verb Wiktionary lacks as particle and verb", () => {
      // The particles: verbs whose infinitive with zu has it inside.
      const db = counted(
        [
          ["mitbringen", "VERB", ["mitzubringen"]],
          ["mitnehmen", "VERB", ["mitzunehmen"]],
          ["zumachen", "VERB", ["zuzumachen"]],
          ["zuhören", "VERB", ["zuzuhören"]],
          ["herabsetzen", "VERB", ["herabzusetzen"]],
          ["herablassen", "VERB", ["herabzulassen"]],
          ["schiefgehen", "VERB", ["schiefzugehen"]],
          ["schieflaufen", "VERB", ["schiefzulaufen"]],
          ["mit-", "X"],
          ["mit", "ADP"],
          ["zu", "ADP"],
          ["her", "ADV"],
          ["herab", "ADV"],
          ["führen", "VERB", ["führend"]],
          ["zuführen", "VERB"],
          ["abfallen", "VERB"],
          ["fallen", "VERB"],
          ["schicken", "VERB", ["geschickt", "schickt"]],
          ["Zug", "NOUN"],
          ["schief", "ADJ"],
          ["Schiefer", "NOUN"],
          ["grau", "ADJ"],
          ["ergrauen", "VERB", ["ergrau"]],
        ],
        { Schiefer: 1000, grau: 1000 },
      );
      assert.strictEqual(cut(db, "mitzuführen"), "mit|(zu)|führen");
      assert.strictEqual(cut(db, "mitzuführende"), "mit|(zu)|führende");
      assert.strictEqual(cut(db, "herabfallen"), "herab|fallen");
      assert.strictEqual(cut(db, "Herabfallen"), "Herab|fallen");
      assert.strictEqual(cut(db, "zugeschickt"), "zu|geschickt");
      assert.deepStrictEqual(lemmas(db, "de_en", "mitzuführen"), [
        "mit-",
        "mit",
        "führen",
      ]);
      // `schief` is a particle and `ergrau` a verb form, but the split's head
      // is an adjective: a compound of words.
      assert.strictEqual(cut(db, "schiefergrau"), "schiefer|grau");
    });

    it("reads a noun and its linker alone as the first part of a compound", () => {
      const db = counted([
        ["Produktion", "NOUN"],
        ["Produkt", "NOUN"],
        ["Ion", "NOUN", ["ions"]],
      ]);
      assert.strictEqual(cut(db, "Produktions"), "Produktion|(s)");
    });

    it("shows a part's out-of-use senses, which the word alone doesn't", () => {
      const db = counted([
        ["gegen-", "X"],
        ["Wehr", "NOUN"],
      ]);
      db.$client.run(
        `INSERT INTO old_senses (entry_id, idx, glosses)
         SELECT id, 0, '["defence"]' FROM entries WHERE lemma = 'Wehr'`,
      );
      const part = lookupWord(
        db,
        languageOf("de_en"),
        "Gegenwehr",
      ).entries.find((entry) => entry.lemma === "Wehr");
      assert.deepStrictEqual(
        part?.senses.map((sense) => sense.glosses),
        [["[Wehr]"], ["defence"]],
      );
      assert.deepStrictEqual(
        lookupWord(db, languageOf("de_en"), "Wehr").entries[0]?.senses.map(
          (sense) => sense.glosses,
        ),
        [["[Wehr]"]],
      );
    });

    it("offers a modifier's prefix entry, and an infinitive head's verb", () => {
      const db = counted([
        ["Ober", "NOUN"],
        ["ober-", "X"],
        ["See", "NOUN"],
        ["Nase", "NOUN"],
        ["Rumpf", "NOUN", ["rümpfen"]],
        ["rümpfen", "VERB"],
      ]);
      assert.deepStrictEqual(lemmas(db, "de_en", "Obersee"), [
        "Ober",
        "ober-",
        "See",
      ]);
      assert.deepStrictEqual(lemmas(db, "de_en", "Naserümpfen"), [
        "Nase",
        "Rumpf",
        "rümpfen",
      ]);
    });

    it("offers the noun less its e beside a word spelled as the modifier", () => {
      const db = counted([
        ["sprach", "VERB"],
        ["Sprache", "NOUN"],
        ["Sprachkurs", "NOUN"],
        ["Kurs", "NOUN"],
        ["Norm", "NOUN"],
        ["Elb", "NOUN"],
        ["Elbe", "PROPN"],
        ["Elbufer", "NOUN"],
        ["Ufer", "NOUN"],
        ["Tunnel", "NOUN"],
      ]);
      assert.deepStrictEqual(lemmas(db, "de_en", "Sprachnorm"), [
        "Sprache",
        "Norm",
      ]);
      assert.deepStrictEqual(lemmas(db, "de_en", "Elbtunnel"), [
        "Elb",
        "Elbe",
        "Tunnel",
      ]);
    });

    it("reads a prefix that begins nouns as a modifier, not a verb prefix", () => {
      const db = counted([
        ["gegen-", "X"],
        ["Gegenteil", "NOUN"],
        ["Gegenwart", "NOUN"],
        ["Entwurf", "NOUN"],
        ["ent-", "X"],
        // `ent-` begins verbs: five or more lemmas tell.
        ...[
          "entwerfen",
          "entstehen",
          "entdecken",
          "entfernen",
          "entwickeln",
        ].map((verb): Word => [verb, "VERB"]),
        ["Ente", "NOUN"],
        ["Schließung", "NOUN"],
      ]);
      assert.strictEqual(cut(db, "Gegenentwurf"), "Gegen|entwurf");
      assert.strictEqual(cut(db, "Entschließung"), undefined);
    });

    it("takes as head only a word as written", () => {
      const db = counted([
        ["Taste", "NOUN"],
        ["tasten", "VERB"],
        ["Feld", "NOUN"],
        ["Inge", "PROPN"],
      ]);
      // `tast` is a modifier, so only the head keeps `Tasting` whole.
      assert.strictEqual(cut(db, "Tastfeld"), "Tast|feld");
      assert.strictEqual(cut(db, "Tasting"), undefined);
    });

    it("joins a modifier the way more compounds do", () => {
      const db = counted(
        [
          ["Aussicht", "NOUN"],
          ["Sturm", "NOUN"],
          ["Turm", "NOUN"],
          ["Punkt", "NOUN"],
          ["Plattform", "NOUN"],
          ["Aussichtspunkt", "NOUN"],
          ["Aussichtsplattform", "NOUN"],
          ["Aussichtform", "NOUN"],
          ["Form", "NOUN"],
        ],
        { Sturm: 3000, Turm: 2000 },
      );
      assert.strictEqual(cut(db, "Aussichtsturm"), "Aussicht|(s)|turm");
    });
  });
});
