import { assert, describe, it } from "@effect/vitest";
import { Effect } from "effect";
import { lookupWord } from "../lookup.ts";
import { languageOf } from "../testing/dictionary.ts";
import { cell, imported } from "../testing/imported.ts";

const LINES = [
  {
    word: "ти",
    pos: "pron",
    senses: [{ glosses: ["you"] }],
    forms: [cell("тебе́", "genitive"), cell("тобі́", "dative")],
  },
  {
    word: "той",
    pos: "det",
    senses: [{ glosses: ["that"] }],
    forms: [cell("того́", "genitive", "masculine")],
  },
  { word: "у", pos: "prep", senses: [{ glosses: ["at"] }] },
  { word: "до", pos: "prep", senses: [{ glosses: ["to"] }] },
  {
    word: "бачити",
    pos: "verb",
    senses: [{ glosses: ["to see"] }],
    forms: [
      { form: "ба́чити", tags: ["canonical"] },
      cell("ба́чу", "first-person", "singular", "present"),
    ],
  },
];

describe("how a Ukrainian word is said", () => {
  it.effect("moves the stress of a pronoun after a preposition", () =>
    Effect.gen(function* () {
      const db = yield* imported("uk", LINES);
      const marked = (word: string, context?: string) =>
        lookupWord(db, languageOf("uk_en"), word, context).marked;
      assert.strictEqual(marked("бачу"), "ба́чу");
      assert.strictEqual(marked("тебе", "бачу тебе"), "тебе́");
      assert.strictEqual(marked("тебе", "у тебе"), "те́бе");
      // The word alone doesn't say which it is.
      assert.isUndefined(marked("тебе"));
      // `до то́го`, but `до того́ часу`.
      assert.isUndefined(marked("того", "до того"));
    }),
  );
});
