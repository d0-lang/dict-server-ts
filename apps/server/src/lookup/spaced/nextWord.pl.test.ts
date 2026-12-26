import { assert, describe, it } from "@effect/vitest";
import { lookupWord } from "../lookup.ts";
import { languageOf } from "../testing/dictionary.ts";
import { polish } from "../testing/polish.ts";

const first = (word: string, context: string) =>
  lookupWord(polish, languageOf("pl_en"), word, context).entries[0]?.senses[0]!
    .glosses[0];

describe("words spelled alike, by where they stand", () => {
  it("reads czy as a question, whether, or or", () => {
    assert.strictEqual(first("czy", "Czy ma dom?"), "asks");
    assert.strictEqual(first("czy", "Tom nie wie, czy ma dom."), "whether");
    assert.strictEqual(first("czy", "To dobrze, czy ma dom."), "whether");
    assert.strictEqual(first("czy", "To dom czy stół?"), "or");
  });

  it("reads tak as yes only where it stands alone", () => {
    assert.strictEqual(first("tak", "Tak, ma dom."), "yes");
    assert.strictEqual(first("tak", "Tak dobrze."), "so");
  });

  it("reads je as eats where its clause has no other verb", () => {
    assert.strictEqual(first("je", "Tom je dobrze."), "to eat");
    assert.strictEqual(first("je", "Tom nie wie, że je chcę."), "them");
  });

  it("reads może as maybe where no infinitive follows", () => {
    assert.strictEqual(first("może", "Może Tom przyjdzie."), "maybe");
    assert.strictEqual(first("może", "Tom może jutro przyjść."), "can");
    assert.strictEqual(first("może", "Tom może."), "can");
    assert.strictEqual(first("może", "Tom nie może dziś."), "can");
    // `bać` is only in the dictionary with its particle.
    assert.strictEqual(first("może", "Tom może bać się."), "can");
  });
});

describe("nie written onto a word", () => {
  it("shows the word first, then the negation", () => {
    const { entries, segments } = lookupWord(
      polish,
      languageOf("pl_en"),
      "nieuczesane",
    );
    assert.strictEqual(entries[0]?.lemma, "uczesany");
    assert.deepStrictEqual(
      segments?.map(({ text }) => text),
      ["nie", "uczesane"],
    );
  });
});
