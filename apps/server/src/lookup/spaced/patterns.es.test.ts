import { assert, describe, it } from "@effect/vitest";
import { lookupWord } from "../lookup.ts";
import { firstCard, languageOf } from "../testing/dictionary.ts";
import { spanishCards } from "../testing/spanish.ts";

const card = (word: string, context: string) =>
  firstCard(spanishCards, "es_en", word, context)?.lemma;

describe("Spanish constructions", () => {
  it("take the verb's form they ask for", () => {
    assert.strictEqual(card("voy", "Hoy voy a comer."), "ir a + verb");
    assert.isUndefined(card("voy", "Hoy voy a casa."));
    assert.strictEqual(card("está", "Bruno está comiendo."), "estar + -ndo");
  });

  it("say who does it, where the verb does and it is somebody", () => {
    const labels = (word: string, context: string) =>
      lookupWord(spanishCards, languageOf("es_en"), word, context).entries[0]
        ?.labels;
    assert.deepStrictEqual(labels("voy", "Hoy voy a comer."), [
      "construction",
      "who: I",
    ]);
    // "it's going to rain" has no "he"
    assert.deepStrictEqual(labels("va", "Hoy va a comer."), ["construction"]);
  });

  it("cover the negation before their verb, and say so", () => {
    const [first] = lookupWord(
      spanishCards,
      languageOf("es_en"),
      "voy",
      "No voy a comer.",
    ).entries;
    assert.strictEqual(first?.lemma, "ir a + verb");
    assert.deepStrictEqual(first?.labels, [
      "construction",
      "negative",
      "who: I",
    ]);
    assert.deepStrictEqual(first?.match, ["No voy a comer"]);
    // a pause: "No, I'm going to eat."
    assert.deepStrictEqual(
      lookupWord(spanishCards, languageOf("es_en"), "voy", "No, voy a comer.")
        .entries[0]?.labels,
      ["construction", "who: I"],
    );
  });

  it("stand after the verb inside a verb and pronoun in one word", () => {
    const { entries, segments } = lookupWord(
      spanishCards,
      languageOf("es_en"),
      "verlo",
      "Voy a verlo.",
    );
    assert.deepStrictEqual(
      segments?.map(({ text, entries: at }) => [
        text,
        at?.map((i) => entries[i]!.lemma),
      ]),
      [
        ["ver", ["ver", "ir a + verb"]],
        ["lo", ["lo"]],
      ],
    );
  });

  it("open from a word far from the other", () => {
    assert.strictEqual(
      card("Llevo", "Llevo una hora esperando."),
      "llevar + time + -ndo",
    );
    assert.strictEqual(card("nada", "No veo nada."), "no … nada");
  });
});

describe("a reflexive found with its pronoun", () => {
  it("says who does it", () => {
    const [first] = lookupWord(
      spanishCards,
      languageOf("es_en"),
      "vamos",
      "Nos vamos a casa.",
    ).entries;
    assert.strictEqual(first?.lemma, "irse");
    assert.deepStrictEqual(first?.labels, ["who: we"]);
  });
});
