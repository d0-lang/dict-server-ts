import { assert, describe, it } from "@effect/vitest";
import { pairLabels } from "./labels.ts";
import { lookupWord } from "./lookup.ts";
import { dictionary, languageOf } from "./testing/dictionary.ts";

const noun = (lemma: string, features: string) =>
  [lemma, "NOUN", [], [lemma], "noun", features] as const;

const fem = [
  "casa",
  "agua",
  "hambre",
  "área",
  "ansia",
  "aula",
  "arma de fuego",
  "arena",
  "habitación",
  "actriz",
  "amiga",
  "hache",
  "árbitra",
  "alta",
  "alta costura",
  "ADE",
];
const spanish = dictionary([
  ...fem.map((lemma) => noun(lemma, "Gender=Fem")),
  noun("libro", "Gender=Masc"),
  noun("árbol", "Gender=Masc"),
  noun("estudiante", "Gender=Masc,Fem"),
  noun("árabe", "Gender=Masc,Fem"),
  noun("gafas", "Gender=Fem|Number=Ptan"),
  noun("la vida", "Gender=Fem"),
  noun("una de cal y otra de arena", "Gender=Fem"),
]);

const headword = (word: string) => {
  const [entry] = lookupWord(spanish, languageOf("es_en"), word).entries;
  return [entry?.lemma, ...(entry?.labels ?? [])].join(" ");
};

describe("Spanish headwords", () => {
  it("puts el or la into the lemma, which shows the gender", () => {
    assert.strictEqual(headword("libro"), "el libro");
    assert.strictEqual(headword("árbol"), "el árbol");
    assert.strictEqual(headword("casa"), "la casa");
    assert.strictEqual(headword("estudiante"), "el/la estudiante");
  });

  it("writes el before a feminine noun's stressed a, and keeps the label", () => {
    assert.strictEqual(headword("agua"), "el agua f");
    assert.strictEqual(headword("hambre"), "el hambre f");
    assert.strictEqual(headword("área"), "el área f");
    assert.strictEqual(headword("ansia"), "el ansia f");
    assert.strictEqual(headword("aula"), "el aula f");
    assert.strictEqual(headword("alta"), "el alta f");
    assert.strictEqual(headword("arma de fuego"), "el arma de fuego f");
  });

  it("keeps la before an a that isn't stressed", () => {
    assert.strictEqual(headword("arena"), "la arena");
    assert.strictEqual(headword("habitación"), "la habitación");
    assert.strictEqual(headword("actriz"), "la actriz");
    assert.strictEqual(headword("amiga"), "la amiga");
  });

  it("keeps la for letters, women, initials and adjectives", () => {
    assert.strictEqual(headword("hache"), "la hache");
    assert.strictEqual(headword("árbitra"), "la árbitra");
    assert.strictEqual(headword("árabe"), "el/la árabe");
    assert.strictEqual(headword("ADE"), "la ADE");
    assert.strictEqual(headword("alta costura"), "la alta costura");
  });

  it("adds none to a plural-only noun or a lemma that starts with one", () => {
    assert.strictEqual(headword("gafas"), "gafas f pl");
    assert.strictEqual(headword("la vida"), "la vida f");
    assert.strictEqual(
      headword("una de cal y otra de arena"),
      "una de cal y otra de arena f",
    );
  });

  it("finds a headword by its article", () => {
    assert.strictEqual(headword("la casa"), "la casa");
    assert.strictEqual(headword("el agua"), "el agua f");
    assert.strictEqual(headword("el/la árabe"), "el/la árabe");
  });

  it("explains the gender labels", () => {
    const labels = pairLabels(spanish, languageOf("es_en"));
    assert.containsAllKeys(labels, ["m", "f", "pl"]);
  });
});
