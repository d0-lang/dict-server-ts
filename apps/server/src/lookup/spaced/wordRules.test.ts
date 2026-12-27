import { assert, describe, it } from "@effect/vitest";
import { lookupWord } from "../lookup.ts";
import { dictionary, languageOf } from "../testing/dictionary.ts";

/** `so` is an adverb, and a noun wherever a rule under test holds. */
const words = dictionary([
  ["so", "ADV", [], ["adverb"]],
  ["so", "NOUN", [], ["noun"]],
  ["run", "VERB", ["runs"], ["to run"]],
  ["walk", "VERB", [], ["to walk"]],
  ["walk", "NOUN", [], ["a walk"]],
  ["house", "NOUN", [], ["house"]],
  ["red", "ADJ", ["redder"], ["red"]],
]);

const polish = languageOf("pl_en");

/** Whether `pattern` fits `so` in the sentence, in a language with no other rules. */
const fits = (pattern: string, sentence: string, capitalNouns = false) => {
  const language = {
    ...polish,
    context: {
      ...polish.context,
      capitalNouns,
      sets: {},
      wordRule: [{ when: [pattern], pos: "NOUN", noCase: false }],
    },
  };
  const at = sentence.toLowerCase().search(/\bso\b/u);
  const word = sentence.slice(at, at + 2);
  const [first] = lookupWord(words, language, word, sentence, at).entries;
  return first?.pos === "NOUN";
};

const check = (
  pattern: string,
  holds: ReadonlyArray<string>,
  not: ReadonlyArray<string>,
) => {
  for (const one of holds) assert.isTrue(fits(pattern, one), one);
  for (const one of not) assert.isFalse(fits(pattern, one), one);
};

describe("a word rule's patterns", () => {
  it("know the words right beside it, in its clause", () => {
    check("(a|b) so", ["x a so x", "b so"], ["a x so", "a, so", "so a"]);
    // A line may break inside a sentence.
    check("(a) so (b)", ["a\nso\nb"], []);
    check("so (a)", ["x so a"], ["so, a", "so x a", "so"]);
    check("(a) (b) so (c)", ["a b so c"], ["b so c", "a b so"]);
  });

  it("know any word but one, and no such word or none", () => {
    check("(!a) so", ["b so"], ["a so", "so", "b, so"]);
    check("!a so", ["b so", "so", "a, so"], ["a so"]);
    check("(*) so", ["b so"], ["so", "b, so"]);
  });

  it("know where a clause and a sentence start and end", () => {
    check(", so", ["so a", "a, so b", "a. So b"], ["a so"]);
    check(". so", ["so a", "a. So b"], ["a, so b", "a so"]);
    check("so ,", ["a so", "so, b", "a so. b"], ["so b"]);
    check(", so ,", ["so", "a, so, b"], ["so a", "a so"]);
    check("(a) , so", ["a, so", "x a, so b"], ["a so", "a. So b"]);
  });

  it("know the words between, in the clause or past its commas", () => {
    check("(a) … so", ["a so", "a x y so"], ["a x, y so", "so a"]);
    check(
      "(a) …, so",
      ["a so", "a x so", "a x, y so", "a, so"],
      ["a x. So", "a x\nso", "a\nso", "a\nx so", "so a"],
    );
    check("so …b|c (a)", ["so a", "so b c b a"], ["so x a", "so b, a"]);
    check(", …!b so …!b ,", ["x so x x", "so", "b, so"], ["b x so", "so x b"]);
  });

  it("know what the next word is, by itself", () => {
    check("so (VERB)", ["so runs", "so walk"], ["so house", "so x", "so"]);
    check("so (!VERB)", ["so house", "so x"], ["so runs", "so"]);
    check("so (VERB:Only)", ["so runs"], ["so walk"]);
    check("so (VERB:Inf)", ["so run"], ["so runs", "so house"]);
    check("so (ADJ:Base)", ["so red"], ["so redder"]);
    check("so (VERB:ru-)", ["so runs"], ["so walk", "so rust"]);
    check("so (ho-!VERB)", ["so house", "so hot"], ["so runs"]);
  });

  it("know a noun by its capital, where nouns have one", () => {
    assert.isTrue(fits("so (NOUN)", "a so House", true));
    assert.isFalse(fits("so (NOUN)", "a so house", true));
    assert.isTrue(fits("so (VERB)", "a so run", true));
    assert.isFalse(fits("so (VERB)", "a so Run", true));
  });

  it("know a question", () => {
    check(", so ?", ["so a?", "a, so b?"], ["so a.", "a so?"]);
    check(". so !?", ["so a.", "so"], ["so a?"]);
  });
});
