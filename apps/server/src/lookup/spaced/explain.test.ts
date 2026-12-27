import { assert, describe, it } from "@effect/vitest";
import { lookupWord } from "../lookup.ts";
import { dictionary, languageOf } from "../testing/dictionary.ts";

const german = dictionary([
  ["nicht", "INTJ", [], ["right?"]],
  ["nicht", "ADV", [], ["not"]],
  ["kommen", "VERB", ["komme"], ["to come"]],
  ["ich", "PRON", [], ["I"]],
  ["denn", "ADV", [], ["then"]],
  ["denn", "CCONJ", [], ["because"]],
]);

const explained = (word: string, sentence: string) => {
  const reasons: Array<string> = [];
  const found = lookupWord(
    german,
    languageOf("de_en"),
    word,
    sentence,
    undefined,
    (reason) => reasons.push(reason),
  );
  return { reasons, found };
};

describe("a lookup that is explained", () => {
  it("says what a step changed and why", () => {
    assert.deepStrictEqual(explained("nicht", "Ich komme nicht.").reasons, [
      'by itself: nicht INTJ "right?"',
      'onlyAtEnd: opens on nicht ADV "not", not on nicht INTJ "right?", as the INTJ is said only at the end of a clause',
      'so it opens on nicht ADV "not"',
    ]);
  });

  it("names the pattern of a rule that held, and what fits it", () => {
    const [, why] = explained("denn", "Er bleibt, denn ich komme.").reasons;
    assert.strictEqual(
      why,
      'wordRules: opens on denn CCONJ "because", not on denn ADV "then", as "denn" fits `, denn`',
    );
  });

  it("says nothing of steps that changed nothing", () => {
    assert.deepStrictEqual(explained("Ich", "Ich komme nicht.").reasons, [
      'by itself: ich PRON "I"',
      'so it opens on ich PRON "I"',
    ]);
  });

  it("has the same answer as one that isn't", () => {
    for (const word of ["Ich", "komme", "nicht"]) {
      assert.deepStrictEqual(
        explained(word, "Ich komme nicht.").found,
        lookupWord(german, languageOf("de_en"), word, "Ich komme nicht."),
      );
    }
  });
});
