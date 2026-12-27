import { assert, describe, it } from "@effect/vitest";
import { dictionary, lemmas, type Word } from "../testing/dictionary.ts";

/** A verb with a form and its label (`forms.grammar`). */
const verb = (
  lemma: string,
  form: string,
  label: string,
  others: ReadonlyArray<string> = [],
): Word => [
  lemma,
  "VERB",
  [form, ...others],
  undefined,
  "verb",
  undefined,
  undefined,
  { [form]: label },
];

const german = dictionary([
  ["haben", "AUX", ["hast", "habe", "hat"]],
  ["werden", "AUX", ["wird", "wurde"]],
  ["sein", "DET"],
  ["sein", "VERB", ["war", "ist"]],
  ["können", "VERB", ["kann"]],
  ["Klang", "NOUN"],
  ["klingen", "VERB", ["klang"]],
  ["Schöne", "NOUN"],
  ["schön", "ADJ", ["schöne"]],
  ["schönen", "VERB", ["schöne"]],
  ["rennen", "VERB", ["rannte"]],
  ["gelernt", "ADJ"],
  verb("lernen", "gelernt", "=past ptcp"),
  verb("hören", "gehört", "=past ptcp"),
  verb("gehören", "gehört", "=or past ptcp"),
  ["überrascht", "ADJ", ["überraschte"]],
  verb("überraschen", "überrascht", "=or past ptcp", ["überraschte"]),
  ["besser", "ADJ"],
  ["bessern", "VERB", ["besser"]],
  ["kompliziert", "ADJ"],
  verb("komplizieren", "kompliziert", "=or past ptcp"),
  ...[
    "ich",
    "du",
    "er",
    "es",
    "mich",
    "ihn",
    "wer",
    "was",
    "etwas",
    "nichts",
  ].map((word): Word => [word, "PRON"]),
  ...["das", "die", "dem"].flatMap((word): Word[] => [
    [word, "DET"],
    [word, "PRON"],
  ]),
  ["mein", "DET"],
  ["Vater", "NOUN"],
  ["Musik", "NOUN"],
  ["Leute", "NOUN"],
  ["Käse", "NOUN"],
  ["Brot", "NOUN"],
  ["Tom", "PROPN"],
  ["dass", "CCONJ"],
  ["wenn", "SCONJ"],
  ["und", "CCONJ"],
  ["mit", "ADP"],
  ["von", "ADP"],
  ["in", "ADP"],
  ["zu", "ADP"],
  ["sehr", "ADV"],
  ["total", "ADV"],
  ["warum", "ADV"],
  ["auch", "ADV"],
  ["nur", "ADV"],
  ["müde", "ADJ"],
  ["ehrlich", "ADJ"],
]);
const first = (word: string, context: string) =>
  lemmas(german, "de_en", word, context)[0];

describe("a participle that is an adjective too (context.participle)", () => {
  it("is the verb where haben makes a tense with it", () => {
    assert.strictEqual(first("gelernt", "Hast du das gelernt?"), "lernen");
    assert.strictEqual(
      first("gelernt", "Hast du das gelernt und gehört?"),
      "lernen",
    );
    assert.strictEqual(first("gelernt", "Das ist gelernt."), "gelernt");
  });

  it("is of another verb where its clause has no auxiliary", () => {
    assert.strictEqual(first("gehört", "Ich habe das gehört."), "hören");
    assert.strictEqual(first("gehört", "Das wird oft gehört."), "hören");
    assert.strictEqual(first("gehört", "Das Buch gehört mir."), "gehören");
  });

  it.each([
    "Das überrascht mich.",
    "Mary überrascht mich.",
    "Und das überrascht mich.",
    "Überrascht dich das?",
    "Wenn du kommst, überrascht mich das.",
    "Das überrascht.",
    "Es überrascht.",
    "Tom ist müde, und das überrascht.",
    "Tom überrascht mit Musik.",
    "Die schöne Musik überrascht mich.",
    "Musik überrascht Tom und mich.",
    // At the end of a clause that a word joins.
    "Tom sagt, dass mich das überrascht.",
    "Es ist gut, auch wenn es überrascht.",
    "Tom sagt, warum mich das überrascht.",
    "Tom sagt, was Mary überrascht.",
    "Leute, die nur mich überrascht, und Tom.",
    "Der Mann, mit dem er Tom überrascht, ist müde.",
    // Before a clause of its own.
    "Mein Vater überrascht, was er kann.",
    "Musik überrascht, wenn du kommst.",
    // `und` ends the clause.
    "Tom sagt, was mich überrascht und warum.",
  ])("is the verb where its clause has no other: %s", (sentence) => {
    const word = sentence.includes("Überrascht") ? "Überrascht" : "überrascht";
    assert.strictEqual(first(word, sentence), "überraschen");
  });

  it.each([
    // Another verb of the clause.
    "Tom war überrascht.",
    "Tom klang überrascht von mir.",
    "Klang er überrascht von mir?",
    "Er kann, wie gesagt, überrascht sein.",
    "Schön, überrascht zu sein.",
    "Schön, von Tom überrascht zu sein.",
    // Cut off by a comma, or a sentence of its own.
    "Überrascht?",
    "Überrascht von mir.",
    "Ich war, ganz ehrlich, sehr überrascht.",
    "Ich war müde, auch sehr überrascht.",
    "Sehr überrascht, dass du müde bist.",
    "Tom war, ganz ehrlich, etwas überrascht.",
    "Tom war, ganz ehrlich, überrascht von mir.",
    "Tom war, ganz ehrlich, total überrascht von mir.",
    "Tom war müde, überrascht und ehrlich.",
    "Tom war müde, in ihn überrascht.",
    "Ich war müde, ich total überrascht.",
    "Ich war müde, mein Vater überrascht.",
    "Tom war, mit Käse und Brot überrascht, sehr müde.",
    "Mit Käse überrascht, rannte er.",
    "Das Brot überrascht, rannte er.",
    "Musik überrascht, nichts gelernt.",
    "Musik überrascht.",
  ])("is the adjective: %s", (sentence) => {
    const word = sentence.startsWith("Überrascht")
      ? "Überrascht"
      : "überrascht";
    assert.strictEqual(first(word, sentence), "überrascht");
  });

  it("is the adjective after zu", () => {
    assert.strictEqual(
      first("kompliziert", "Das zu kompliziert."),
      "kompliziert",
    );
  });

  it("is the adjective, declined, before its noun", () => {
    assert.strictEqual(
      first("überraschte", "Das überraschte mich."),
      "überraschen",
    );
    assert.strictEqual(
      first("überraschte", "Das überraschte und Tom auch."),
      "überraschen",
    );
    for (const sentence of [
      "Das überraschte und müde Kind!",
      "Zehn überraschte Leute!",
      "Zehn überraschte und müde Leute!",
    ]) {
      assert.strictEqual(first("überraschte", sentence), "überrascht");
    }
    // Undeclined, it can't be the noun's.
    assert.strictEqual(
      first("überrascht", "Das überrascht Leute."),
      "überraschen",
    );
  });

  it("is an adjective of its own where the verb has another participle", () => {
    assert.strictEqual(first("besser", "Mir schon viel besser."), "besser");
    assert.strictEqual(first("besser", "Das besser mich."), "besser");
  });
});
