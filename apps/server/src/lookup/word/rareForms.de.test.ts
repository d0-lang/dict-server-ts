import { assert, describe, it } from "@effect/vitest";
import { dictionary, lemmas, type Word } from "../testing/dictionary.ts";

const verb = (
  lemma: string,
  grammar: Readonly<Record<string, string>>,
): Word => [
  lemma,
  "VERB",
  Object.keys(grammar),
  [`[${lemma}]`],
  "verb",
  undefined,
  undefined,
  Object.fromEntries(
    Object.entries(grammar).filter(([, label]) => label !== ""),
  ),
];

const german = dictionary([
  // The commoner verb first, as the importer's word counts have them.
  verb("fahren", { führt: "=cond", führe: "=cond", fuhr: "=past" }),
  verb("führen", { führt: "", führe: "" }),
  verb("fortfahren", { fortführt: "=cond", fortführe: "=cond" }),
  verb("fortführen", { fortführt: "", fortführe: "" }),
  verb("gelingen", { gelangt: "=past" }),
  verb("gelangen", { gelangt: "=or past ptcp" }),
  verb("sehen", { säht: "=cond" }),
]);
const first = (word: string, context = "") =>
  lemmas(german, "de_en", word, context)[0];

describe("a form two German verbs share", () => {
  it("is the verb whose ordinary form it is, not the one only ihr has it of", () => {
    assert.strictEqual(first("führt"), "führen");
    assert.strictEqual(first("führt", "Der Weg führt nach Berlin."), "führen");
    assert.strictEqual(first("gelangt"), "gelangen");
  });

  it("is that verb with its particle apart too", () => {
    for (const [word, context] of [
      ["führt", "Er führt die Arbeit fort."],
      ["fort", "Er führt die Arbeit fort."],
      ["führe", "Ich führe die Arbeit fort."],
    ] as const) {
      assert.strictEqual(first(word, context), "fortführen", context);
    }
  });

  it("keeps a verb that is alone with the form, and its other forms", () => {
    assert.strictEqual(first("säht"), "sehen");
    assert.strictEqual(first("fuhr"), "fahren");
  });
});
