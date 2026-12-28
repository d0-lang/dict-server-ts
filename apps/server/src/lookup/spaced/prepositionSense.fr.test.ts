import { assert, describe, it } from "@effect/vitest";
import { lookupWord } from "../lookup.ts";
import { dictionary, languageOf } from "../testing/dictionary.ts";

const french = dictionary([
  [
    "compter",
    "VERB",
    ["compte"],
    ["to count", "to matter", { gloss: "to count on", takes: ["sur"] }],
  ],
  [
    "assister",
    "VERB",
    ["assiste", "assisté"],
    ["to assist", "to help", { gloss: "to attend", takes: ["à"] }],
  ],
  [
    "frapper",
    "VERB",
    ["frappe"],
    ["to hit", "to strike", { gloss: "to knock", takes: ["à:porte"] }],
  ],
  [
    "tirer",
    "VERB",
    ["tire"],
    ["to pull", "to draw", { gloss: "to shoot", takes: ["sur"] }],
  ],
  [
    "confondre",
    "VERB",
    ["confond"],
    ["to baffle", "to astonish", { gloss: "to mistake", takes: ["~avec"] }],
  ],
  [
    "ouvrir",
    "VERB",
    ["ouvre"],
    ["to open", "to begin", { gloss: "to look onto (+ sur)", takes: ["sur"] }],
  ],
  [
    "se passer",
    "VERB",
    ["passe"],
    ["to happen", "to elapse", { gloss: "to do without", takes: ["de"] }],
  ],
  [
    "jouer",
    "VERB",
    ["joue"],
    ["to play", "to act", { gloss: "to play (music)", takes: ["de"] }],
  ],
  [
    "essayer",
    "VERB",
    ["essaie"],
    ["to try on", "to test", { gloss: "to try", takes: ["de:verb"] }],
  ],
  ["se souvenir", "VERB", ["souvenir"]],
  ["se", "PRON", ["me"]],
  ["montrer", "VERB", ["montre"]],
  ["et", "CCONJ"],
  ["il", "PRON"],
  ["d'abord", "ADV"],
  ["sur", "ADP"],
  ["avec", "ADP"],
  ["à", "ADP"],
  ["de", "ADP"],
  ["le", "DET", ["la", "les", "l'"]],
  ["un", "DET"],
  ["porte", "NOUN"],
  ["corde", "NOUN"],
  ["temps", "NOUN"],
  ["concert", "NOUN"],
  ["enterrement", "NOUN"],
  ["de temps en temps", "ADV"],
  ["de la", "DET"],
]);

/** The second sense `word` shows in `context`, of the entry with `lemma`. */
const second = (lemma: string, word: string, context: string) =>
  lookupWord(french, languageOf("fr_en"), word, context).entries.find(
    (entry) => entry.lemma === lemma,
  )?.senses[1]?.glosses[0];

describe("a French verb's preposition", () => {
  it("brings up its sense, merged with the article too", () => {
    assert.strictEqual(
      second("compter", "compte", "Il compte sur elle."),
      "to count on (with sur)",
    );
    for (const context of [
      "Il assiste au concert.",
      "Il assiste à l'enterrement.",
    ]) {
      assert.strictEqual(
        second("assister", "assiste", context),
        "to attend (with à)",
      );
    }
    assert.strictEqual(
      second("compter", "compte", "Il compte vite."),
      "to matter",
    );
  });

  it("finds the noun a line names past its article", () => {
    assert.strictEqual(
      second("frapper", "frappe", "Il frappe à la porte."),
      "to knock (with à + something)",
    );
    assert.strictEqual(
      second("frapper", "frappe", "Il frappe à la corde."),
      "to strike",
    );
  });

  it("not after the verb's object, unless the line says so", () => {
    assert.strictEqual(
      second("tirer", "tire", "Il tire la corde sur un concert."),
      "to draw",
    );
    assert.strictEqual(
      second("confondre", "confond", "Il confond la corde avec un concert."),
      "to mistake (with avec)",
    );
  });

  it("doesn't repeat a note of Wiktionary's own", () => {
    assert.strictEqual(
      second("ouvrir", "ouvre", "La porte ouvre sur la corde."),
      "to look onto (+ sur)",
    );
  });

  it("brings up a reflexive verb's only with its pronoun", () => {
    const seSense = (context: string) =>
      second("se passer", "passe", context) ?? "none";
    assert.strictEqual(
      seSense("Il se passe de la corde."),
      "to do without (with de)",
    );
    assert.notMatch(seSense("Il passe de la corde."), /^to do without/u);
    // `de temps en temps` is "from time to time".
    assert.notMatch(
      seSense("Il se passe de temps en temps."),
      /^to do without/u,
    );
    assert.notMatch(
      seSense("Il me montre et il passe de la corde."),
      /^to do without/u,
    );
  });

  it("isn't one in an adverb written as one word", () => {
    const joue = (context: string) => second("jouer", "joue", context);
    assert.strictEqual(joue("Il joue d'abord."), "to act");
    assert.strictEqual(joue("Il joue du temps."), "to play (music) (with de)");
  });

  it("finds a reflexive's infinitive", () => {
    assert.strictEqual(
      second("essayer", "essaie", "Il essaie de se souvenir."),
      "to try (with de + verb)",
    );
  });
});
