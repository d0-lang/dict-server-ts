import { assert, describe, it } from "@effect/vitest";
import { lookupWord } from "../lookup.ts";
import { languageOf } from "../testing/dictionary.ts";
import { ukrainianVerbs } from "../testing/ukrainian.ts";

const first = (word: string) =>
  lookupWord(ukrainianVerbs, languageOf("uk_en"), word).entries[0]?.lemma;

describe("words in their other spelling", () => {
  it("swaps у and в at the start of a word, by the sounds around it", () => {
    assert.strictEqual(first("увечері"), "вве́чері");
    assert.strictEqual(first("Увечері"), "вве́чері");
  });

  it("reads -сь as -ся at the end", () => {
    assert.strictEqual(first("прогулялась"), "прогуля́тися");
  });

  it("reads Latin i as the letter it looks like, throughout the word", () => {
    assert.strictEqual(first("вiд"), "від");
    assert.strictEqual(first("вiдповiсти"), "відповісти́");
  });
});
