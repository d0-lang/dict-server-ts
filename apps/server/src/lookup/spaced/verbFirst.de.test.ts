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
});
