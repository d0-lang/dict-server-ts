import { assert, describe, it } from "@effect/vitest";
import { lookupWord } from "../lookup.ts";
import { arabic } from "../testing/arabic.ts";
import { languageOf } from "../testing/dictionary.ts";

const first = (word: string, context: string) =>
  lookupWord(arabic, languageOf("ar_en"), word, context).entries[0]?.lemma;

describe("a verb or a noun spelled alike, by the word before", () => {
  it("opens on the verb after a word that comes before verbs only", () => {
    assert.strictEqual(first("شعر", "هذا شعر"), "شَعْر");
    assert.strictEqual(first("شعر", "لم شعر"), "شَعَرَ");
  });

  it("does so with an ending written onto the word, not with a word before it", () => {
    assert.strictEqual(first("شعره", "لم شعره"), "شَعَرَ");
    assert.strictEqual(first("وشعر", "لم وشعر"), "شَعْر");
  });
});
