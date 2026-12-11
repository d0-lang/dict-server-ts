import { assert, describe, it } from "@effect/vitest";
import { lookupWord } from "../lookup.ts";
import { languageOf, lemmas } from "../testing/dictionary.ts";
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
});
