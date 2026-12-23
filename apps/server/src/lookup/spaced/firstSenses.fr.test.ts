import { assert, describe, it } from "@effect/vitest";
import { lookupWord } from "../lookup.ts";
import { dictionary, languageOf } from "../testing/dictionary.ts";

const db = dictionary([
  [
    "vais",
    "VERB",
    [],
    ["form of aller: I go", "going to, before a verb"],
    "grammar",
  ],
  ["plus", "ADV", [], ["more", "no longer, with ne"], "grammar"],
  ["je", "PRON", [], ["I"]],
  ["ne", "PART", ["n'"], ["not"]],
  ["il", "PRON", [], ["he"]],
  ["partir", "VERB", [], ["to leave"]],
  ["à", "ADP", [], ["to"]],
  ["Paris", "PROPN", [], ["Paris"]],
  ["travailler", "VERB", ["travaille"], ["to work"]],
]);

const first = (word: string, context: string) =>
  lookupWord(db, languageOf("fr_en"), word, context).entries[0]!.senses[0]!
    .glosses[0];

describe("the words around a word say which sense comes first", () => {
  it("opens aller on 'going to' before an infinitive", () => {
    const rule = languageOf("fr_en").context.firstSenses.find((one) =>
      one.words.includes("vais"),
    )!;
    const gloss = first("vais", "Je vais partir.");
    assert.isTrue(gloss!.startsWith(rule.sense), gloss);
    assert.strictEqual(
      first("vais", "Je vais à Paris."),
      "form of aller: I go",
    );
  });
});
