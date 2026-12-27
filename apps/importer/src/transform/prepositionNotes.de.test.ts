import { assert, describe, it } from "@effect/vitest";
import { readLanguage } from "@dict/core/language";
import { importRules } from "./languages.ts";
import {
  parseObjects,
  prepositionNote,
  withPrepositions,
} from "./prepositionNotes.ts";

const rules = importRules(readLanguage("de"));
const known = rules.prepositionNotes!.prepositions;

describe("the preposition a German sense goes with", () => {
  it("is read from Wiktionary's objects, needed or not", () => {
    assert.deepStrictEqual(parseObjects(":auf(acc)", known), {
      prepositions: ["auf"],
      optional: false,
    });
    assert.deepStrictEqual(parseObjects("acc/:nach(dat)", known), {
      prepositions: ["nach"],
      optional: true,
    });
    assert.deepStrictEqual(
      parseObjects("acc<money> + :an(acc)<to someone>", known)?.optional,
      true,
    );
    assert.isUndefined(parseObjects(":zu(inf)", known));
    assert.isUndefined(parseObjects("dat", known));
  });

  it("is never needed by a noun", () => {
    const sense = {
      info_templates: [{ name: "+obj", args: { "2": ":auf(acc)" } }],
    };
    assert.isTrue(prepositionNote(rules, sense, "NOUN")?.optional);
    assert.isFalse(prepositionNote(rules, sense, "VERB")?.optional);
  });

  it("is said after the gloss once, with others it has", () => {
    const add = (gloss: string, preposition: string, lemma = "warten") =>
      withPrepositions(rules, lemma, gloss, {
        prepositions: [preposition],
        optional: false,
      });
    const once = add("to wait (for)", "auf");
    assert.strictEqual(once, "to wait (for) (with auf)");
    assert.strictEqual(add(once, "auf"), once);
    assert.strictEqual(add(once, "mit"), "to wait (for) (with auf, mit)");
    assert.strictEqual(
      add("to work", "an", "arbeiten"),
      "to work (also with an)",
    );
  });
});
