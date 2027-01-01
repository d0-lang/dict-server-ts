import { assert, describe, it } from "@effect/vitest";
import { lookupWord } from "../lookup.ts";
import { firstCard, languageOf, useCard } from "../testing/dictionary.ts";
import { germanCards } from "../testing/german.ts";

const card = (word: string, context: string) =>
  firstCard(germanCards, "de_en", word, context);
const lemma = (word: string, context: string) => card(word, context)?.lemma;

describe("German construction cards", () => {
  it("takes the dative pronoun before or after the verb", () => {
    assert.deepStrictEqual(card("gefällt", "Wie gefällt dir die Wohnung?"), {
      lemma: "dir gefällt",
      gloss: "you like",
      match: ["gefällt dir"],
    });
    assert.strictEqual(
      lemma("gefallen", "Das hat uns gut gefallen."),
      "uns gefällt",
    );
  });

  it("gives a feeling its own gloss, past ist", () => {
    assert.strictEqual(card("kalt", "Mir ist kalt.")?.gloss, "I'm cold");
    assert.strictEqual(lemma("kalt", "Das Wasser ist kalt."), undefined);
  });

  it("tells how he feels from how he is doing", () => {
    assert.strictEqual(lemma("schlecht", "Ihm ist schlecht."), "ihm schlecht");
    assert.strictEqual(lemma("schlecht", "Es geht ihm schlecht."), "es geht …");
    assert.strictEqual(lemma("geht", "Mir geht es gut."), "es geht …");
  });
});

describe("German constructions of words", () => {
  it("open on what the words mean together", () => {
    assert.strictEqual(
      lemma("mehr", "Er arbeitet nicht mehr hier."),
      "nicht mehr",
    );
    assert.strictEqual(
      lemma("mehr", "Es ist kein Brot mehr da."),
      "kein … mehr",
    );
    assert.isUndefined(lemma("mehr", "Er arbeitet nicht mehr als ich."));
    assert.strictEqual(lemma("um", "Er geht, um Brot zu kaufen."), "um … zu");
    assert.strictEqual(
      lemma("schwer", "Es fällt mir schwer."),
      "schwer fallen",
    );
  });

  it("open on es geht um and es gibt, whatever the form and the order", () => {
    for (const [word, context] of [
      ["ging", "Es ging um Geld."],
      ["geht", "Worum geht es hier?"],
      ["geht", "Ich weiß, dass es um Geld geht."],
    ] as const) {
      assert.strictEqual(lemma(word, context), "es geht um …", context);
    }
    for (const [word, context] of [
      ["gab", "Früher gab es hier Wölfe."],
      ["gegeben", "Das hat es noch nie gegeben."],
      ["gibt", "Ich weiß, dass es hier Wölfe gibt."],
    ] as const) {
      assert.strictEqual(lemma(word, context), "es gibt", context);
    }
    assert.strictEqual(lemma("ging", "Ihm ging es ums Geld."), "es geht um …");
    assert.strictEqual(lemma("gibt", "In Berlin gibt es Brot."), "es gibt");
    for (const [word, context] of [
      ["gibt", "Im Haus gibt es Brot."],
      ["gegeben", "In Berlin hat es Brot gegeben."],
      ["gegeben", "Früher hat es in dem Haus Brot gegeben."],
    ] as const) {
      assert.strictEqual(lemma(word, context), "es gibt", context);
    }
    assert.isUndefined(lemma("gegeben", "Peter hat es dem Kind gegeben."));
    assert.isUndefined(lemma("geht", "Morgen geht es um halb acht los."));
    // "It leaves at eight", "Peter gave it up", "it gives him"
    assert.isUndefined(lemma("geht", "Um acht Uhr geht es los."));
    assert.isUndefined(lemma("geht", "Morgen geht es um acht los."));
    assert.isUndefined(lemma("gab", "Peter gab es auf."));
    // "He gives it back", "she gave it to her", "it gives me energy"
    assert.isUndefined(lemma("gibt", "Er gibt es zurück."));
    assert.isUndefined(lemma("gegeben", "Sie hat es ihr gegeben."));
    assert.isUndefined(lemma("gibt", "Es gibt mir Energie."));
    assert.isUndefined(lemma("geht", "Der Bus geht um acht."));
  });

  it("tell what something is considered from what counts more", () => {
    assert.strictEqual(lemma("gilt", "Er gilt als Experte."), "gelten als");
    assert.strictEqual(
      lemma("gilt", "Er gilt nicht mehr als Experte."),
      "gelten als",
    );
    for (const context of [
      "Er gilt heute nicht mehr als Experte.",
      "Er gilt nicht länger als Experte.",
      "Er gilt früher als Experte.",
    ]) {
      assert.strictEqual(lemma("gilt", context), "gelten als", context);
    }
    assert.isUndefined(lemma("gilt", "Das gilt nicht länger als zwei Jahre."));
    assert.isUndefined(lemma("gilt", "Das gilt mehr als früher."));
    assert.isUndefined(lemma("gilt", "Das gilt länger als früher."));
  });

  it("tell what speaks for it from who speaks", () => {
    assert.strictEqual(
      lemma("spricht", "Das spricht für ihn."),
      "sprechen für",
    );
    assert.isUndefined(
      lemma("spricht", "Er spricht und dankte allen für Brot."),
    );
  });

  it("read werden with a participle as what is done, not with an infinitive", () => {
    assert.strictEqual(lemma("wird", "Das Haus wird gebaut."), "werden");
    assert.isUndefined(lemma("wird", "Er wird ein Haus kaufen."));
  });

  it("see the zu inside a separable verb", () => {
    assert.strictEqual(lemma("um", "Er kam, um Brot abzuholen."), "um … zu");
  });

  it("say after darauf that it points past the comma", () => {
    const at = (context: string) =>
      useCard(germanCards, "de_en", "darauf", context)?.lemma;
    assert.strictEqual(
      at("Ich warte darauf, dass er geht."),
      "da(r)… , dass / zu",
    );
    assert.isUndefined(at("Ich warte darauf."));
  });

  it("read vor as ago before how long, and as itself elsewhere", () => {
    const context = "Er ging vor zwei Jahren.";
    assert.match(card("vor", context)!.gloss!, /^ago/u);
    assert.isUndefined(lemma("vor", "Er ging vor das Haus."));
    // The number was clicked for itself.
    assert.isUndefined(lemma("zwei", context));
  });

  it("put another after still, which it may be too", () => {
    const context = "Ich möchte noch einen Kaffee.";
    assert.isUndefined(lemma("noch", context));
    assert.strictEqual(
      useCard(germanCards, "de_en", "noch", context)?.lemma,
      "noch ein",
    );
  });

  it("read am before a superlative and in ich bin am Arbeiten", () => {
    const gloss = (context: string) => card("am", context)?.gloss;
    const most = "Er läuft am schnellsten.";
    assert.match(gloss(most)!, /^the most/u);
    assert.isUndefined(lemma("schnellsten", most));
    assert.isUndefined(gloss("Er kommt am schnellsten Tag."));
    assert.match(gloss("Ich bin am Arbeiten.")!, /^in the middle/u);
    assert.isUndefined(gloss("Ich bin am Leben."));
    assert.isUndefined(gloss("Er läuft am Haus."));
  });

  it("read lassen with sich and an infinitive as what can be done", () => {
    assert.strictEqual(
      lemma("lässt", "Das lässt sich kaufen."),
      "sich … lassen",
    );
    assert.strictEqual(
      lemma("lässt", "Ob sich das kaufen lässt?"),
      "sich … lassen",
    );
    assert.isUndefined(lemma("lässt", "Sie lässt ihn kaufen."));
    // The verb was clicked for itself.
    assert.isUndefined(lemma("kaufen", "Das lässt sich kaufen."));
  });

  it("take the sure dative of two pronouns, and no noun for a verb", () => {
    assert.strictEqual(lemma("fehlt", "Ihr fehlt mir."), "mir fehlt");
    assert.strictEqual(lemma("fehlt", "Ihr fehlt Brot."), "ihr fehlt");
    assert.strictEqual(
      lemma("schlecht", "Mir ist schlecht vom Gehen."),
      "mir schlecht",
    );
  });

  it("leave nicht nur to what it says", () => {
    assert.strictEqual(
      lemma("muss", "Er muss nicht arbeiten."),
      "nicht müssen",
    );
    assert.isUndefined(lemma("muss", "Er muss nicht nur arbeiten."));
  });

  it("read wurde with a participle spelled as its infinitive", () => {
    assert.strictEqual(lemma("wurde", "Das Haus wurde verlassen."), "werden");
    assert.isUndefined(lemma("wurde", "Es wurde kalt und wir gehen."));
    assert.isUndefined(lemma("wurde", "Er wurde erwachsen."));
    assert.isUndefined(lemma("wurde", "Es wurde schwer zu gehen."));
  });

  it("read werden as what is done to the end of its clause", () => {
    for (const [word, context] of [
      ["wird", "Das Haus wird mit uns in zwei Jahren am Tag gebaut."],
      ["wurde", "Das Haus wurde im 17. Jahrhundert gebaut."],
      ["wurde", "Das Haus wurde in seinem 50. Jahr gebaut."],
      ["wurde", "Das Haus wurde in einem 2. Versuch gebaut."],
      ["wird", "Das Haus wird am 3. und 4. Tag gebaut."],
      ["wird", "Das Haus wird für uns als „Brot“ gebaut."],
      ["wird", "Ich weiß, dass hier ein Haus gebaut wird."],
      ["werden", "Das Haus muss gebaut werden."],
      ["werden", "Das Haus muss bald verlassen werden."],
      ["werden", "Das Haus ist zu schwer, um gebaut zu werden."],
      ["wird", "Das Haus wird von uns bestimmt."],
      ["wird", "„Das Haus wird gebaut“ kaufen wir."],
    ] as const) {
      assert.strictEqual(lemma(word, context), "werden", context);
    }
  });

  it("leave werden to what one becomes, and to what one will do", () => {
    for (const [word, context] of [
      ["wurde", "Er wurde schnell berühmt."],
      ["werden", "Er will berühmt werden."],
      ["wird", "Er wird bestimmt für uns kaufen."],
      ["wird", "Er wird kaufen, was für uns gebaut ist."],
      ["wird", "Er wird das Haus verlassen."],
      ["wird", "Er wird 18. Für uns gebaut."],
      ["wird", "Er wird 18. Tag für Tag gebaut."],
      ["wird", "Das Haus wird als „gebaut“ gehen."],
      ["wird", "Er wird für uns kaufen und das Haus ist gebaut."],
    ] as const) {
      assert.isUndefined(lemma(word, context), context);
    }
  });

  it("read haben with zu after it, or inside its infinitive", () => {
    for (const context of [
      "Ich weiß, was ich zu kaufen habe.",
      "Ich habe ihn abzuholen.",
      "Ich weiß, dass ich ihn abzuholen habe.",
    ]) {
      assert.include(
        lookupWord(
          germanCards,
          languageOf("de_en"),
          "habe",
          context,
        ).entries.map((entry) => entry.lemma),
        "haben … zu",
        context,
      );
    }
  });
});
