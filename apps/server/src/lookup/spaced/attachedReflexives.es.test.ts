import { assert, describe, it } from "@effect/vitest";
import { dictionary, lemmas, type Word } from "../testing/dictionary.ts";

const verb = (
  lemma: string,
  grammar: Readonly<Record<string, string>> = {},
): Word => [
  lemma,
  "VERB",
  Object.keys(grammar),
  [`[${lemma}]`],
  "verb",
  undefined,
  undefined,
  grammar,
];

const db = dictionary([
  verb("ver"),
  verb("verse"),
  verb("sentar"),
  verb("sentarse"),
  verb("querer", { quiero: "=1st person", quieres: "=2nd person" }),
  verb("gustar", { gusta: "=3rd person" }),
  ["no", "ADV"],
  ["me", "PRON"],
  ["te", "PRON"],
]);

describe("a pronoun written onto a verb after another verb", () => {
  it("is the reflexive's where the same person does both", () => {
    const first = (word: string, context: string) =>
      lemmas(db, "es_en", word, context)[0];
    assert.strictEqual(first("sentarme", "Quiero sentarme."), "sentarse");
    assert.strictEqual(first("sentarte", "No quieres sentarte."), "sentarse");
    assert.strictEqual(first("sentarme", "Me gusta sentarme."), "sentarse");
    assert.strictEqual(first("verte", "Quiero verte."), "ver");
    assert.strictEqual(first("verme", "¿Quieres verme?"), "ver");
    // Another clause's verb says nothing.
    assert.strictEqual(first("verme", "No quiero, verme no."), "ver");
  });
});
