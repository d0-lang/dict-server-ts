import { assert, describe, it } from "@effect/vitest";
import { lookupWord } from "../../lookup.ts";
import { languageOf, lemmas } from "../../testing/dictionary.ts";
import { french } from "../../testing/french.ts";

describe("verb phrases whose rest is a verb", () => {
  it("keep their order, so the near future is no idiom", () => {
    // `aller` + an infinitive is the near future, not `faire aller` "to fool".
    assert.deepStrictEqual(
      lemmas(french, "fr_en", "faire", "On va faire une pause."),
      ["faire"],
    );
    assert.deepStrictEqual(
      lemmas(french, "fr_en", "va", "On va faire une pause."),
      ["aller"],
    );
    // Written in the phrase's order, it is the idiom.
    assert.deepStrictEqual(
      lemmas(french, "fr_en", "faire", "Il veut nous faire aller."),
      ["faire aller", "faire"],
    );
  });
});

describe("a verb phrase that only means itself in its order", () => {
  it("isn't found with the verb last", () => {
    const first = (word: string, context: string) =>
      lemmas(french, "fr_en", word, context)[0];
    assert.strictEqual(first("lieu", "Ce lieu a une âme."), "lieu");
    assert.strictEqual(first("a", "Ce lieu a une âme."), "avoir");
    assert.strictEqual(first("a", "La fête a lieu demain."), "avoir lieu");
  });
});

describe("phrases ending in a contracted word", () => {
  it("match the preposition merged with the article", () => {
    assert.deepStrictEqual(
      lemmas(french, "fr_en", "partir", "À partir du siècle suivant."),
      ["à partir de", "partir"],
    );
    // Also from the merged word, which is no form of `de`.
    assert.deepStrictEqual(
      lemmas(french, "fr_en", "du", "À partir du siècle suivant."),
      ["à partir de", "du"],
    );
  });

  it("match an elided word written onto the next one", () => {
    assert.deepStrictEqual(
      lemmas(french, "fr_en", "parce", "Il part parce qu'on l'attend."),
      ["parce que", "parce"],
    );
    assert.deepStrictEqual(
      lemmas(french, "fr_en", "afin", "Il part tôt afin d’éviter la foule."),
      ["afin de", "afin"],
    );
  });

  it("match only as the phrase's last word", () => {
    // `du` stands for `de` only at the end: `du nouveau` is not `de nouveau`.
    assert.deepStrictEqual(
      lemmas(french, "fr_en", "nouveau", "Il y a du nouveau."),
      ["nouveau"],
    );
  });

  it("find a verb phrase whose rest is an elided content word, the verb apart", () => {
    assert.deepStrictEqual(
      lemmas(french, "fr_en", "a", "Il a toujours l'air content."),
      ["avoir l'air", "avoir"],
    );
  });

  it("match a first word written onto an elided word", () => {
    assert.deepStrictEqual(lemmas(french, "fr_en", "marre", "J'en ai marre."), [
      "en avoir marre",
      "marre",
    ]);
    assert.deepStrictEqual(lemmas(french, "fr_en", "veut", "Il m'en veut."), [
      "en vouloir",
      "vouloir",
    ]);
    // Clicked on the elided token, the match covers all of it.
    const result = lookupWord(
      french,
      languageOf("fr_en"),
      "J'en",
      "J'en ai marre.",
    );
    assert.deepStrictEqual(
      result.entries.map((entry) => entry.lemma),
      ["en avoir marre", "en", "je"],
    );
    assert.deepStrictEqual(result.entries[0]!.match, ["J'en ai marre"]);
    // Written apart, as before.
    assert.deepStrictEqual(lemmas(french, "fr_en", "marre", "Il en a marre."), [
      "en avoir marre",
      "marre",
    ]);
    // A phrase that joins its second word with a hyphen needs it so.
    assert.deepStrictEqual(
      lemmas(french, "fr_en", "que", "Est-ce que tu pars ?"),
      ["est-ce que", "que"],
    );
    assert.deepStrictEqual(
      lemmas(french, "fr_en", "que", "C'est ce que je dis."),
      ["que"],
    );
    // Without elision, `j'en` is no `en`.
    assert.deepStrictEqual(lemmas(french, "de_en", "marre", "J'en ai marre."), [
      "marre",
    ]);
  });

  it("leave languages without contractions alone", () => {
    assert.deepStrictEqual(
      lemmas(french, "de_en", "partir", "À partir du siècle suivant."),
      ["partir"],
    );
  });
});

describe("reflexive verbs", () => {
  it("finds a reflexive verb by its forms with the pronoun", () => {
    for (const [word, context] of [
      ["lève", "Je me lève tôt."],
      ["me", "Je me lève tôt."],
      ["lève", "Je ne me lève pas."],
      ["levons", "Nous nous levons."],
      ["lève", "Lève-toi !"],
      ["levé", "Il s'est levé tôt."],
      ["levé", "Je me suis levé tôt."],
    ] as const) {
      assert.deepStrictEqual(
        lemmas(french, "fr_en", word, context)[0],
        "se lever",
        `${word} in ${context}`,
      );
    }
  });

  it("reads me and te as the reflexive's only with their subject", () => {
    for (const [word, context, lemma] of [
      // "he lifts me", "I leave you", "you leave me"
      ["lève", "Il me lève.", "lever"],
      ["laisse", "Je te laisse.", "laisser"],
      ["laisses", "Tu me laisses.", "laisser"],
      ["laisses", "Tu te laisses faire.", "se laisser"],
      // the part after et shares its subject, unless it has its own
      ["lève", "Je mange et me lève.", "se lever"],
      ["lève", "Je mange et il me lève.", "lever"],
      ["lève", "Je mange et ne me lève pas.", "se lever"],
      ["lève", "Il ne me lève pas.", "lever"],
      // an elided je, written onto the next word
      ["lève", "J'en ai marre et me lève.", "se lever"],
      // a negative imperative takes te alone; me is its object
      ["lève", "Ne te lève pas !", "se lever"],
      ["laisse", "Ne me laisse pas.", "laisser"],
      ["disais", "Comme je te disais.", "dire"],
      // me is the infinitive's: a form with me stays together
      ["peux", "Je peux me rappeler.", "pouvoir"],
    ] as const) {
      assert.deepStrictEqual(
        lemmas(french, "fr_en", word, context)[0],
        lemma,
        `${word} in ${context}`,
      );
    }
  });

  it("leaves the plain verb first without its pronoun", () => {
    assert.deepStrictEqual(
      lemmas(french, "fr_en", "lève", "Il lève la main.")[0],
      "lever",
    );
    // `nous` before the verb is its subject
    assert.deepStrictEqual(
      lemmas(french, "fr_en", "levons", "Nous levons la main.")[0],
      "lever",
    );
  });

  it("labels the plain verb where the reflexive opens with se, elided too", () => {
    const labelled = (word: string, context: string) =>
      lookupWord(french, languageOf("fr_en"), word, context).entries.flatMap(
        (entry) =>
          entry.labels?.includes("impersonal se") === true ? [entry.lemma] : [],
      );
    assert.deepStrictEqual(labelled("lève", "Il se lève tôt."), ["lever"]);
    assert.deepStrictEqual(labelled("levé", "Il s'est levé tôt."), ["lever"]);
    assert.deepStrictEqual(labelled("levé", "Je me suis levé tôt."), []);
  });

  it("finds a reflexive written onto its elided pronoun with its subject", () => {
    assert.deepStrictEqual(
      lemmas(french, "fr_en", "m'habille", "Je m'habille.")[0],
      "s'habiller",
    );
    // "he dresses me"
    assert.deepStrictEqual(
      lemmas(french, "fr_en", "m'habille", "Il m'habille.")[0],
      "habiller",
    );
  });
});

describe("noun phrases", () => {
  it("match with a word in a form the phrase's forms lack", () => {
    for (const word of ["moyens", "transports"]) {
      assert.deepStrictEqual(
        lemmas(french, "fr_en", word, "Les moyens de transports.")[0],
        "moyen de transport",
      );
    }
  });

  it("need a noun among the words in another form", () => {
    // `majeure` is the adjective's form: `la majeure` is no `la majeur`.
    assert.notInclude(
      lemmas(french, "fr_en", "majeure", "Il remplit la majeure partie."),
      "la majeur",
    );
  });
});
