import { assert, describe, it } from "@effect/vitest";
import { createDictionaryFile } from "@dict/core/DictionaryDb";
import { readLanguage } from "@dict/core/language";
import { FormSource } from "@dict/core/schema";
import { separateSingleItems } from "./singleItems.ts";

describe("separateSingleItems", () => {
  const db = createDictionaryFile(":memory:").$client;
  const table: ReadonlyArray<
    readonly [lemma: string, forms: Readonly<Record<string, string | null>>]
  > = [
    [
      "زُجَاج",
      { زجاج: null, الزجاج: null, زجاجة: null, زجاجتان: null, أكواب: null },
    ],
    [
      "زُجَاجَة",
      {
        زجاجة: null,
        زجاجتان: null,
        زجاجات: null,
        زجاج: null,
        الزجاج: null,
        أكواب: null,
      },
    ],
    ["قِرْد", { قرد: null, قردة: "=plural" }],
    ["قِرْدَة", { قردة: null, قرد: null }],
    // No pair: the woman's table has none of the man's forms.
    ["مُدَرِّس", { مدرس: null, مدرسة: null }],
    ["مُدَرِّسَة", { مدرسة: null }],
  ];
  table.forEach(([lemma, forms], i) => {
    db.run(
      "INSERT INTO entries VALUES (?, ?, 'NOUN', 'noun', 0, 0, NULL, NULL, NULL, NULL, NULL)",
      [i + 1, lemma],
    );
    for (const [form, grammar] of Object.entries(forms)) {
      db.run(
        "INSERT INTO forms (form, entry_id, source, grammar) VALUES (?, ?, ?, ?)",
        [form, i + 1, FormSource.Inflection, grammar],
      );
    }
  });
  const pairs = separateSingleItems(
    { sqlite: db },
    readLanguage("ar").import.singleItems!,
  );
  const words = (form: string) =>
    db
      .query<{ lemma: string }, [string]>(
        "SELECT lemma FROM forms JOIN entries ON id = entry_id WHERE form = ? ORDER BY id",
      )
      .all(form)
      .map(({ lemma }) => lemma);

  it("gives the bottle its forms and the glass its own", () => {
    assert.strictEqual(pairs, 2);
    for (const form of ["زجاجة", "زجاجتان", "زجاجات"]) {
      assert.deepStrictEqual(words(form), ["زُجَاجَة"]);
    }
    for (const form of ["زجاج", "الزجاج"]) {
      assert.deepStrictEqual(words(form), ["زُجَاج"]);
    }
  });

  it("leaves both a plural made otherwise, or spelled like the one item", () => {
    assert.deepStrictEqual(words("أكواب"), ["زُجَاج", "زُجَاجَة"]);
    assert.deepStrictEqual(words("قردة"), ["قِرْد", "قِرْدَة"]);
  });

  it("leaves other nouns with the ending alone", () => {
    assert.deepStrictEqual(words("مدرسة"), ["مُدَرِّس", "مُدَرِّسَة"]);
  });
});
