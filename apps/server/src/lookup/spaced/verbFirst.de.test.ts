import { assert, describe, it } from "@effect/vitest";
import { dictionary, lemmas, type Word } from "../testing/dictionary.ts";

/** A verb with a form and its label (`forms.grammar`). */
const verb = (lemma: string, form: string, label: string): Word => [
  lemma,
  "VERB",
  [form],
  undefined,
  "verb",
  undefined,
  undefined,
  { [form]: label },
];

const german = dictionary([
  ["Hast", "NOUN"],
  ["haben", "AUX", ["hast", "habe", "hat"]],
  ["du", "PRON"],
  ["gelernt", "ADJ"],
  verb("lernen", "gelernt", "=past ptcp"),
  verb("hören", "gehört", "=past ptcp"),
  verb("gehören", "gehört", "=or past ptcp"),
  ["werden", "AUX", ["wird"]],
  ["überrascht", "ADJ", ["überraschte"]],
  [
    "überraschen",
    "VERB",
    ["überrascht", "überraschte"],
    undefined,
    "verb",
    undefined,
    undefined,
    { überrascht: "=or past ptcp" },
  ],
  ["Leute", "NOUN"],
  ["sein", "DET"],
  ["sein", "VERB", ["war"]],
  ["besser", "ADJ"],
  ["bessern", "VERB", ["besser"]],
  ["Klang", "NOUN"],
  ["klingen", "VERB", ["klang"]],
  ["dass", "SCONJ"],
  ["mich", "PRON"],
  ["zu", "ADP"],
  ["von", "ADP"],
  ["sehr", "ADV"],
  ["warum", "ADV"],
  ["müde", "ADJ"],
]);
const first = (word: string, context: string) =>
  lemmas(german, "de_en", word, context)[0];

describe("a verb before what is spelled alike", () => {
  it("opens a clause before its subject", () => {
    assert.strictEqual(first("Hast", "Hast du Zeit?"), "haben");
    assert.strictEqual(first("Hast", "Hast macht müde."), "Hast");
  });

  it("is a participle where haben makes a tense with it", () => {
    assert.strictEqual(first("gelernt", "Hast du das gelernt?"), "lernen");
    assert.strictEqual(first("gelernt", "Das ist gelernt."), "gelernt");
  });

  it("is no participle where its clause has no auxiliary", () => {
    assert.strictEqual(first("gehört", "Ich habe das gehört."), "hören");
    assert.strictEqual(first("gehört", "Das wird oft gehört."), "hören");
    assert.strictEqual(first("gehört", "Das Buch gehört mir."), "gehören");
  });

  it("is no adjective where its clause has no other verb", () => {
    for (const sentence of [
      "Das überrascht mich.",
      "Tom sagt, dass mich das überrascht.",
      "Tom sagt, warum mich das überrascht.",
      "Wenn du kommst, überrascht mich das.",
    ]) {
      assert.strictEqual(first("überrascht", sentence), "überraschen");
    }
  });

  it("is the adjective, declined, before its noun", () => {
    assert.strictEqual(
      first("überraschte", "Das überraschte mich."),
      "überraschen",
    );
    assert.strictEqual(
      first("überraschte", "Zehn überraschte Leute!"),
      "überrascht",
    );
    assert.strictEqual(
      first("überraschte", "Zehn überraschte und müde Leute!"),
      "überrascht",
    );
  });

  it("is an adjective of its own where the verb has another participle", () => {
    assert.strictEqual(first("besser", "Mir schon viel besser."), "besser");
  });

  it("is the adjective beside another verb, one a comma cut off too", () => {
    for (const sentence of [
      "Tom war überrascht.",
      "Tom klang überrascht.",
      "Schön, überrascht zu sein.",
      "Ich war, ganz ehrlich, sehr überrascht.",
      "Tom war, ganz ehrlich, überrascht von mir.",
      "Überrascht?",
    ]) {
      assert.strictEqual(first("überrascht", sentence), "überrascht");
    }
  });
});
