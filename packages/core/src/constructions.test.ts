import { assert, describe, it } from "@effect/vitest";
import { parsePattern, readConstructions } from "./constructions.ts";

const sets = { ne: ["ne", "n'"], neg: ["pas", "plus"] };
const roles = (pattern: string) =>
  parsePattern(pattern, sets).map((part) => part.role);

describe("a construction's pattern", () => {
  it("has words, verbs in any form and what only stands there", () => {
    assert.deepStrictEqual(roles("venir* de [VERB:Inf]"), [
      "word",
      "word",
      "verb",
    ]);
    const [verb, , infinitive] = parsePattern("venir* de [VERB:Inf]", sets);
    assert.deepStrictEqual([...verb!.lemmas], ["venir"]);
    assert.deepStrictEqual(infinitive!.tags, ["VERB:Inf"]);
    assert.deepStrictEqual(roles("plus (ADJ|ADV) que"), [
      "word",
      "around",
      "word",
    ]);
  });

  it("keeps a gap free of the words after !", () => {
    const [ne, pas] = parsePattern("$ne …!$neg pas", sets);
    assert.deepStrictEqual([...ne!.words], ["ne", "n'"]);
    assert.isUndefined(ne!.gap);
    assert.deepStrictEqual([...pas!.gap!.not], ["pas", "plus"]);
  });

  it("is refused with an unknown set, without a word, or open at its end", () => {
    for (const pattern of ["$nein pas", "(plus)", "ne …"]) {
      assert.throws(() => parsePattern(pattern, sets));
    }
  });

  it("is read from every language's file", () => {
    for (const code of ["fr", "es", "it"]) {
      assert.isAbove(readConstructions(code)!.pattern.length, 0, code);
    }
  });
});
