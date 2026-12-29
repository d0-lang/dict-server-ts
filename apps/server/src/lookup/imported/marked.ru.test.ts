import { assert, describe, it } from "@effect/vitest";
import { Effect } from "effect";
import { lookupWord } from "../lookup.ts";
import { languageOf } from "../testing/dictionary.ts";
import { cell, imported } from "../testing/imported.ts";

const noun = (
  word: string,
  canonical: string,
  gloss: string,
  forms: ReadonlyArray<object>,
  etymology_number?: number,
) => ({
  word,
  pos: "noun",
  tags: ["inanimate"],
  ...(etymology_number === undefined ? {} : { etymology_number }),
  senses: [{ glosses: [gloss] }],
  forms: [{ form: canonical, tags: ["canonical"] }, ...forms],
});

const LINES = [
  noun("рука", "рука́", "hand", [
    cell("рука́", "nominative", "singular"),
    cell("руки́", "genitive", "singular"),
    cell("руке́", "dative", "singular"),
    cell("ру́ки", "nominative", "plural"),
    cell("ру́ки", "accusative", "inanimate", "plural"),
  ]),
  noun("сад", "сад", "garden", [
    cell("са́ду", "dative", "singular"),
    cell("в саду́", "locative", "singular"),
  ]),
  noun("замок", "за́мок", "castle", [
    cell("за́мок", "nominative", "singular"),
    cell("за́мки", "nominative", "plural"),
  ]),
  noun(
    "замок",
    "замо́к",
    "lock",
    [
      cell("замо́к", "nominative", "singular"),
      cell("замки́", "nominative", "plural"),
    ],
    2,
  ),
  noun("ёлка", "ёлка", "fir tree", [cell("ёлки", "genitive", "singular")]),
  noun("час", "час", "hour", [cell("ча́са", "genitive", "singular")]),
  noun("Иваново", "Иваново", "a city", []),
  { word: "без", pos: "prep", senses: [{ glosses: ["without"] }] },
  { word: "в", pos: "prep", senses: [{ glosses: ["in"] }] },
  {
    word: "мой",
    pos: "adj",
    senses: [{ glosses: ["my"] }],
    forms: [cell("моему́", "dative", "masculine", "singular")],
  },
  {
    word: "по-моему",
    pos: "adv",
    senses: [{ glosses: ["in my opinion"] }],
    forms: [{ form: "по-мо́ему", tags: ["canonical"] }],
  },
];

/** `marked` of `word`, alone or in `context`. */
const marks = (cases: ReadonlyArray<readonly [string, string?]>) =>
  Effect.gen(function* () {
    const db = yield* imported("ru", LINES);
    return cases.map(
      ([word, context]) =>
        lookupWord(db, languageOf("ru_en"), word, context).marked,
    );
  });

describe("how a Russian word is said", () => {
  it.effect("is marked where one way is possible", () =>
    Effect.gen(function* () {
      assert.deepStrictEqual(
        yield* marks([
          ["руке"],
          ["Руке"],
          ["руки"],
          ["руки", "без руки"],
          ["замок"],
          ["замки", "замки"],
        ]),
        ["руке́", "Руке́", undefined, "руки́", undefined, undefined],
      );
    }),
  );

  it.effect("knows a locative the table writes with its preposition", () =>
    Effect.gen(function* () {
      assert.deepStrictEqual(yield* marks([["саду"], ["саду", "в саду"]]), [
        undefined,
        "саду́",
      ]);
    }),
  );

  it.effect("writes the dots of ё, and nothing on a word written in full", () =>
    Effect.gen(function* () {
      assert.deepStrictEqual(
        yield* marks([["елки"], ["Елки"], ["ёлки"], ["сад"], ["руке́"]]),
        ["ёлки", "Ёлки", undefined, undefined, undefined],
      );
    }),
  );

  it.effect("takes a part of a hyphen-joined word from the whole word", () =>
    Effect.gen(function* () {
      assert.deepStrictEqual(
        yield* marks([
          ["моему"],
          ["моему", "к моему саду"],
          ["моему", "По-моему, да."],
          ["по-моему"],
        ]),
        ["моему́", "моему́", "мо́ему", "по-мо́ему"],
      );
    }),
  );

  it.effect(
    "is left out where the dictionary doesn't say, or texts differ",
    () =>
      Effect.gen(function* () {
        assert.deepStrictEqual(yield* marks([["Иваново"], ["часа"]]), [
          undefined,
          undefined,
        ]);
      }),
  );
});
