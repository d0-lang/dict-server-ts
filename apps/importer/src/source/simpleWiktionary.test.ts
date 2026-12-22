import { assert, describe, it } from "@effect/vitest";
import {
  orderPage,
  readSimpleLine,
  simpleWords,
  withoutGrammarWords,
} from "./simpleWiktionary.ts";

const line = (word: string, pos: string, senses: ReadonlyArray<unknown>) =>
  JSON.stringify({ word, pos, lang_code: "en", senses });

const glosses = (text: string) =>
  readSimpleLine(text)?.senses?.map((sense) => sense.glosses?.at(-1));

describe("Simple Wiktionary lines", () => {
  it("reads a definition with its page, example and labels as tags", () => {
    assert.deepStrictEqual(
      readSimpleLine(
        line("ice cream", "noun", [
          {
            glosses: ["A cold, sweet food."],
            raw_tags: ["countable", "old, no longer used"],
            examples: [{ text: "I like ice cream." }, {}],
          },
        ]),
      ),
      {
        word: "ice cream",
        pos: "noun",
        lang_code: "en",
        senses: [
          {
            glosses: ["A cold, sweet food."],
            tags: ["countable", "obsolete"],
            examples: [{ text: "I like ice cream." }],
          },
        ],
        page_url: "https://simple.wiktionary.org/wiki/ice_cream",
      },
    );
  });

  it("leaves out senses that only name another word", () => {
    for (const gloss of [
      "The plural form of cat; more than one (kind of) cat.",
      "The past tense and past participle of have.",
      "The third-person singular form of do.",
      "The comparative form of bad; more bad.",
      "Another way to spell bettor.",
      "Co-ordination is another way of spelling coordination.",
      "English is a surname.",
      "May is a female given name.",
      ":\n This short section needs someone to add to it.",
      ":Template:unsure of",
      "",
    ]) {
      assert.strictEqual(
        readSimpleLine(line("x", "noun", [{ glosses: [gloss] }])),
        undefined,
        gloss,
      );
    }
  });

  it("keeps definitions that only look like those", () => {
    const kept = [
      "May is the fifth (5th) month of the year.",
      "The past is the time before now.",
      "A form of the verb be used to talk about yourself in the past.",
      "The name of a person or thing.",
      "A plural noun is a noun for more than one thing.",
    ];
    assert.deepStrictEqual(
      glosses(
        line(
          "x",
          "noun",
          kept.map((gloss) => ({ glosses: [gloss] })),
        ),
      ),
      kept,
    );
  });

  it("puts marked senses last and drops an unopened bracket", () => {
    assert.deepStrictEqual(
      glosses(
        line("million", "noun", [
          { glosses: ["A lot of money."], raw_tags: ["slang"] },
          { glosses: ["ordinal millionth) The number 1,000,000."] },
        ]),
      ),
      ["The number 1,000,000.", "A lot of money."],
    );
  });

  it("reads no other language, and no broken line", () => {
    assert.strictEqual(readSimpleLine("{"), undefined);
    assert.strictEqual(
      readSimpleLine(
        JSON.stringify({
          word: "x",
          pos: "noun",
          lang_code: "fr",
          senses: [{ glosses: ["A thing."] }],
        }),
      ),
      undefined,
    );
  });
});

describe("orderPage", () => {
  it("puts the parts of speech Simple Wiktionary has first, each group in the page's order", () => {
    const words = simpleWords([
      { word: "reveal", pos: "verb", lang_code: "en" },
    ]);
    const page = ["noun", "adj", "verb"].map((pos) => ({
      word: "reveal",
      pos,
      lang_code: "en",
    }));
    assert.deepStrictEqual(
      orderPage(words, page).map((entry) => entry.pos),
      ["verb", "noun", "adj"],
    );
  });

  it("leaves grammar words to the grammar file, not their nouns", () => {
    const lines = [
      { word: "can", pos: "verb" },
      { word: "can", pos: "noun" },
      { word: "of", pos: "prep" },
      { word: "cat", pos: "noun" },
    ].map((line) => ({ ...line, lang_code: "en" }));
    const kept = withoutGrammarWords(lines, [
      { lemma: "can", pos: "AUX", senses: ["be able to"] },
      { lemma: "of", pos: "ADP", senses: ["belonging to"] },
    ]);
    assert.deepStrictEqual(
      kept.map(({ word, pos }) => `${word} ${pos}`),
      ["can noun", "cat noun"],
    );
  });
});
