import { assert, describe, it } from "@effect/vitest";
import { lookupWord } from "../lookup.ts";
import { dictionary, languageOf, lemmas } from "../testing/dictionary.ts";
import { french } from "../testing/french.ts";

describe("hyphen affixes", () => {
  it("explain a particle after a hyphen by the grammar file's line", () => {
    assert.deepStrictEqual(
      lemmas(french, "fr_en", "là", "Ces articles-là sont bons."),
      ["-là", "là"],
    );
    // It underlines the word it follows with it, never just itself.
    assert.deepStrictEqual(
      lookupWord(
        french,
        languageOf("fr_en"),
        "là",
        "Ces articles-là sont bons.",
        1,
      ).entries.map((entry) => entry.match),
      [["articles-là"], undefined],
    );
  });
});

describe("hyphen-joined words after an elided word", () => {
  it("read the first part without the elided word", () => {
    for (const word of ["l'après", "midi"]) {
      assert.deepStrictEqual(
        lookupWord(
          french,
          languageOf("fr_en"),
          word,
          "Il dort l'après-midi.",
          1,
        ).entries[0]?.lemma,
        "après-midi",
      );
    }
  });
});

describe("a hyphen-joined word written onto an elided word", () => {
  it("is split as a whole, from either piece", () => {
    for (const word of ["l'après", "midi"]) {
      const { entries, segments } = lookupWord(
        french,
        languageOf("fr_en"),
        word,
        "Il dort l'après-midi.",
        1,
      );
      assert.deepStrictEqual(entries[0]?.match, ["l'après-midi"]);
      assert.deepStrictEqual(
        segments?.map(
          (segment) =>
            `${segment.text}: ${(segment.entries ?? []).map((i) => entries[i]!.lemma)[0]}`,
        ),
        ["l': le", "après-midi: après-midi"],
      );
    }
  });

  it("is split with any joining hyphen", () => {
    const { entries, segments } = lookupWord(
      french,
      languageOf("fr_en"),
      "l'après",
      "Il dort l'après\u2010midi.",
      1,
    );
    assert.deepStrictEqual(entries[0]?.match, ["l'après\u2010midi"]);
    assert.deepStrictEqual(
      segments?.map((segment) => segment.text),
      ["l'", "après\u2010midi"],
    );
  });

  it("keeps each reading of the elided word once", () => {
    const db = dictionary([
      ["le", "DET", ["l'"], ["the"]],
      ["le", "DET", ["l'"], ["the (before a vowel, old)"]],
      ["après", "ADP", [], ["after"]],
      ["midi", "NOUN", [], ["noon"]],
      ["après-midi", "NOUN", [], ["afternoon"]],
    ]);
    for (const word of ["l'après", "midi"]) {
      const { entries, segments } = lookupWord(
        db,
        languageOf("fr_en"),
        word,
        "Il dort l'après-midi.",
        1,
      );
      const elided = segments?.[0]?.entries ?? [];
      assert.deepStrictEqual(
        elided.map((i) => entries[i]!.senses.map((sense) => sense.glosses[0])),
        [["the", "the (before a vowel, old)"]],
      );
    }
  });
});
