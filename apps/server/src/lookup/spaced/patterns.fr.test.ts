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
      assert.strictEqual(found?.lemma, "n'avoir plus qu'à + verb", word);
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

  it("needs all of them, in one clause", () => {
    assert.isUndefined(card("plus", "Il reste plus de pain."));
    assert.isUndefined(card("plus", "Il ne vient, plus tard."));
  });

  it("takes the verb it asks for, pronouns before it", () => {
    assert.strictEqual(
      card("vient", "Il vient de partir.")?.lemma,
      "venir de + verb",
    );
    assert.strictEqual(
      card("vient", "Il vient de se lever.")?.lemma,
      "venir de + verb",
    );
    assert.strictEqual(lemmas("vient", "Il vient de Paris.")[0], "venir de");
  });

  it("comes after that verb's own entries on a click on it", () => {
    assert.deepStrictEqual(lemmas("partir", "Il vient de partir."), [
      "partir",
      "venir de + verb",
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
    assert.notInclude(lemmas("vient", "Il vient de partir."), "venir de");
    assert.strictEqual(
      lemmas("d'oublier", "Il vient d'oublier.")[0],
      "oublier",
    );
    assert.deepStrictEqual(lemmas("laisse", "Je laisse tomber.").slice(0, 2), [
      "laisser tomber",
      "laisser + verb",
    ]);
  });

  it("isn't read into a hyphen-joined word", () => {
    assert.notInclude(
      lemmas("est", "Il vient, c'est-à-dire."),
      "être à + verb",
    );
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
    assert.strictEqual(lemma("Ça sert à couper le pain."), "servir à + verb");
    assert.strictEqual(
      lemma("Ça ne sert à rien d'attendre."),
      "ne servir à rien",
    );
    assert.isUndefined(lemma("Il sert le vin."));
  });
});
