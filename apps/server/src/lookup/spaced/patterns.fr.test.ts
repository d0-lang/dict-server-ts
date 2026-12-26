import { assert, describe, it } from "@effect/vitest";
import { lookupWord } from "../lookup.ts";
import {
  dictionary,
  firstCard,
  languageOf,
  withConstructions,
} from "../testing/dictionary.ts";

const db = withConstructions(
  dictionary([
    ["ne", "PART", ["n'"], ["not"]],
    ["pas", "ADV", [], ["not"]],
    ["plus", "ADV", [], ["more"]],
    ["que", "SCONJ", ["qu'"], ["that"]],
    ["à", "ADP", [], ["to"]],
    ["de", "ADP", ["d'"], ["of"]],
    ["en", "PRON", [], ["of it"]],
    ["il", "PRON", [], ["he"]],
    ["y", "PRON", [], ["there"]],
    ["je", "PRON", ["j'"], ["I"]],
    ["le", "PRON", ["l'"], ["him"]],
    ["se", "PRON", ["s'"], ["himself"]],
    ["avoir", "AUX", ["a", "ai"], ["to have"]],
    ["rester", "VERB", ["reste"], ["to stay"]],
    ["attendre", "VERB", [], ["to wait"]],
    ["oublier", "VERB", ["oublie", "oublié"], ["to forget"]],
    ["venir", "VERB", ["vient"], ["to come"]],
    ["venir de", "VERB", [], ["to come from"]],
    ["partir", "VERB", [], ["to leave"]],
    ["lever", "VERB", [], ["to raise"]],
    ["laisser", "VERB", ["laisse"], ["to let"]],
    ["tomber", "VERB", [], ["to fall"]],
    ["laisser tomber", "VERB", [], ["to drop"]],
    ["avoir faim", "VERB", [], ["to be hungry"]],
    ["faim", "NOUN", [], ["hunger"]],
    ["dire", "VERB", [], ["to say"]],
    ["être", "AUX", ["est"], ["to be"]],
    ["ce", "PRON", ["c'"], ["it"]],
    ["servir", "VERB", ["sert"], ["to serve"]],
    ["rien", "PRON", [], ["nothing"]],
    ["la", "DET", ["l'"], ["the"]],
    ["de la", "ADP", [], ["of the"]],
    ["manger", "VERB", ["mange"], ["to eat"]],
    ["soupe", "NOUN", [], ["soup"]],
    ["eau", "NOUN", [], ["water"]],
    ["boire", "VERB", ["boit"], ["to drink"]],
    ["gare", "NOUN", [], ["station"]],
    ["porte", "NOUN", [], ["door"]],
    ["maison", "NOUN", [], ["house"]],
    ["aller", "VERB", ["va"], ["to go"]],
    ["pleuvoir", "VERB", ["pleut"], ["to rain"]],
    ["faire", "VERB", ["fait"], ["to do"]],
    ["froid", "ADJ", [], ["cold"]],
  ]),
  "fr",
);

const card = (word: string, context: string) =>
  firstCard(db, "fr_en", word, context);
const entries = (word: string, context: string) =>
  lookupWord(db, languageOf("fr_en"), word, context).entries;
const lemmas = (word: string, context: string) =>
  entries(word, context).map((entry) => entry.lemma);

describe("a construction whose words stand apart", () => {
  it("opens from each of its words, also one written onto another", () => {
    for (const word of ["n'a", "plus", "qu'à"]) {
      const found = card(word, "Elle n'a plus qu'à attendre.");
      assert.strictEqual(found?.lemma, "n'avoir plus qu'à", word);
      assert.deepStrictEqual(found?.match, ["n'a plus qu'à attendre"], word);
    }
  });

  it("is the one of the most words", () => {
    assert.strictEqual(
      card("plus", "Il ne reste plus.")?.lemma,
      "il ne reste plus",
    );
    assert.strictEqual(
      card("plus", "Je ne l'oublie plus.")?.lemma,
      "ne … plus",
    );
  });

  it("is de la after a verb whose own de it isn't, and else its two words", () => {
    for (const word of ["de", "la"]) {
      assert.strictEqual(
        card(word, "Il mange de la soupe.")?.lemma,
        "de la",
        word,
      );
      for (const context of [
        "Il vient de la gare.",
        "La porte de la maison est là.",
      ]) {
        assert.isUndefined(card(word, context), context);
        assert.notInclude(lemmas(word, context), "de la", context);
      }
    }
    // The noun was clicked for itself.
    assert.strictEqual(lemmas("l'eau", "Il boit de l'eau.")[0], "eau");
    assert.strictEqual(lemmas("de la", "Il vient de la gare.")[0], "de la");
  });

  it("is only … with que, and not with pas", () => {
    const only = "Il n'y a que de la soupe.";
    for (const word of ["Il", "a", "que"]) {
      assert.strictEqual(card(word, only)?.lemma, "il n'y a … que", word);
    }
    assert.notStrictEqual(
      card("a", "Il n'y a pas de soupe.")?.lemma,
      "il n'y a … que",
    );
  });

  it("is il before the weather, where the verb shows itself first", () => {
    for (const context of ["Il pleut.", "Il va pleuvoir demain."]) {
      assert.strictEqual(card("Il", context)?.lemma, "il", context);
    }
    assert.strictEqual(card("Il", "Il fait froid.")?.lemma, "il fait");
    assert.isUndefined(card("Il", "Il mange froid."));
    assert.strictEqual(
      lemmas("pleuvoir", "Il va pleuvoir demain.")[0],
      "pleuvoir",
    );
  });

  it("needs all of them, in one clause", () => {
    assert.isUndefined(card("plus", "Il reste plus de pain."));
    assert.isUndefined(card("plus", "Il ne vient, plus tard."));
  });

  it("takes the verb it asks for, pronouns before it", () => {
    assert.strictEqual(card("vient", "Il vient de partir.")?.lemma, "venir de");
    assert.strictEqual(
      card("vient", "Il vient de se lever.")?.lemma,
      "venir de",
    );
    // The phrase, which has the card's title.
    assert.isUndefined(card("vient", "Il vient de Paris."));
    assert.strictEqual(lemmas("vient", "Il vient de Paris.")[0], "venir de");
  });

  it("comes after that verb's own entries on a click on it", () => {
    assert.deepStrictEqual(lemmas("partir", "Il vient de partir."), [
      "partir",
      "venir de",
    ]);
  });

  it("comes after a verb its word is written onto", () => {
    const found = lemmas("n'oublie", "Je n'oublie pas.");
    assert.strictEqual(found[0], "oublier");
    assert.include(found, "ne … pas");
    // In the `n'` part of the click, so that a client shows it with that.
    const { entries, segments } = lookupWord(
      db,
      languageOf("fr_en"),
      "n'oublie",
      "Je n'oublie pas.",
    );
    assert.deepStrictEqual(
      segments?.map(({ text, entries: at }) => [text, entries[at![0]!]!.lemma]),
      [
        ["n'", "ne … pas"],
        ["oublie", "oublier"],
      ],
    );
  });

  it("replaces a phrase of its own words, and follows one that says more", () => {
    assert.deepStrictEqual(
      entries("vient", "Il vient de partir.")
        .filter(({ lemma }) => lemma === "venir de")
        .map(({ pos }) => pos),
      ["X"],
    );
    assert.strictEqual(
      lemmas("d'oublier", "Il vient d'oublier.")[0],
      "oublier",
    );
    assert.deepStrictEqual(lemmas("laisse", "Je laisse tomber.").slice(0, 2), [
      "laisser tomber",
      "laisser",
    ]);
  });

  it("isn't read into a hyphen-joined word", () => {
    assert.notInclude(lemmas("est", "Il vient, c'est-à-dire."), "être à");
  });
});

describe("what a phrase covers", () => {
  it("leaves out an elided word that is no part of it, unless clicked", () => {
    const match = (word: string) =>
      entries(word, "Je n'ai plus faim.").find(
        (entry) => entry.lemma === "avoir faim",
      )?.match;
    assert.deepStrictEqual(match("faim"), ["ai", "faim"]);
    assert.deepStrictEqual(match("n'ai"), ["n'ai", "faim"]);
  });

  it("tell what a thing is for from serving it", () => {
    const lemma = (context: string) => card("sert", context)?.lemma;
    assert.strictEqual(lemma("Ça sert à couper le pain."), "servir à");
    assert.strictEqual(
      lemma("Ça ne sert à rien d'attendre."),
      "ne servir à rien",
    );
    assert.isUndefined(lemma("Il sert le vin."));
  });
});
