import { assert, describe, it } from "@effect/vitest";
import { toSupplement, type JmdictEntry, type JmdictSense } from "./jmdict.ts";

const kanji = (text: string, ...info: ReadonlyArray<string>) => ({
  text,
  info,
  pri: [],
});

const sense = (
  pos: ReadonlyArray<string>,
  glosses: ReadonlyArray<string>,
  misc: ReadonlyArray<string> = [],
): JmdictSense => ({
  pos,
  misc,
  field: [],
  dial: [],
  info: [],
  glosses,
  stagk: [],
  stagr: [],
});

const jmdict = (
  kanjiList: JmdictEntry["kanji"],
  reading: string,
  senses: ReadonlyArray<JmdictSense>,
): JmdictEntry => ({
  seq: "1",
  kanji: kanjiList,
  readings: [{ text: reading, noKanji: false, restr: [], info: [], pri: [] }],
  senses,
});

describe("toSupplement", () => {
  it("marks a word's spellings only for search, found as its forms", () => {
    const [item] = toSupplement(
      jmdict([kanji("壮"), kanji("草", "sK")], "そう", [
        sense(["n"], ["vibrancy"]),
      ]),
    );
    assert.deepStrictEqual(item!.oddSpellings, ["草"]);
    assert.strictEqual(item!.entries[0]!.lemma, "壮");
    assert.deepStrictEqual(item!.entries[0]!.forms, ["草"]);
  });

  it("marks none for a word with no plain kanji: they are its headwords", () => {
    const [item] = toSupplement(
      jmdict([kanji("成る程", "rK"), kanji("成程", "sK")], "なるほど", [
        sense(["int"], ["I see"], ["uk"]),
      ]),
    );
    assert.strictEqual(item!.oddSpellings, undefined);
    assert.strictEqual(item!.entries[0]!.lemma, "成る程");
  });

  it("gives a sense for every reading to each reading's entry (明日)", () => {
    const [item] = toSupplement({
      ...jmdict([kanji("明日")], "あした", [
        sense(["n"], ["tomorrow"]),
        { ...sense(["n"], ["near future"]), stagr: ["あす"] },
      ]),
      readings: ["あした", "あす"].map((text) => ({
        text,
        noKanji: false,
        restr: [],
        info: [],
        pri: [],
      })),
    });
    assert.deepStrictEqual(
      item!.entries.map((entry) => [
        entry.pronunciations[0]!.value,
        entry.senses.map((one) => one.glosses[0]),
      ]),
      [
        ["あした", ["tomorrow"]],
        ["あす", ["tomorrow", "near future"]],
      ],
    );
  });
});
