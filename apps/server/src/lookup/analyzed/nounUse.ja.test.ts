import { assert, describe, it } from "@effect/vitest";
import { lookupWord } from "../lookup.ts";
import { dictionary, languageOf } from "../testing/dictionary.ts";

// Wiktionary's order: the adjective first, then the noun.
const db = dictionary([
  ["危険", "ADJ", [], ["dangerous"]],
  ["危険", "NOUN", [], ["danger"]],
  ["満足", "ADJ", [], ["sufficient"]],
  ["満足", "NOUN", [], ["satisfaction"]],
  ["満足する", "VERB", ["満足した", "満足し"], ["to be satisfied"]],
  ["仕事", "NOUN", [], ["work"]],
  ["伴う", "VERB", [], ["to accompany"]],
  ["馬鹿", "NOUN", [], ["idiot"]],
  ["馬鹿", "ADJ", [], ["stupid"]],
  ["も", "PART", [], ["also"]],
  ["する", "VERB", ["し"], ["to do"]],
  ["だ", "AUX", [], ["is"], "grammar"],
  ["た", "AUX", [], ["past"], "grammar"],
]);

const look = (word: string, context: string) => {
  const { entries, segments } = lookupWord(
    db,
    languageOf("ja_en"),
    word,
    context,
    1,
  );
  return {
    entries: entries.map((entry) => `${entry.lemma} ${entry.pos}`),
    segments: segments?.map(
      (segment) =>
        `${segment.text}: ${(segment.entries ?? []).map((i) => `${entries[i]!.lemma} ${entries[i]!.pos}`).join(", ")}`,
    ),
  };
};

describe("a noun also an adjective, by its use", () => {
  it("shows the noun first where nothing makes it an adjective (危険も)", () => {
    assert.deepStrictEqual(look("危険", "狩には危険も伴う。").entries, [
      "危険 NOUN",
      "危険 ADJ",
    ]);
  });

  it("keeps the order elsewhere (危険な, 危険だ)", () => {
    for (const context of ["危険な仕事だ。", "それは危険だ。"]) {
      assert.deepStrictEqual(look("危険", context).entries, [
        "危険 ADJ",
        "危険 NOUN",
      ]);
    }
  });

  it("puts the noun first among a part's entries, in the part's segment (満足した)", () => {
    const { entries, segments } = look("満足", "一本満足した。");
    assert.deepStrictEqual(entries.slice(0, 3), [
      "満足する VERB",
      "満足 NOUN",
      "満足 ADJ",
    ]);
    assert.deepStrictEqual(segments?.[0], "満足: 満足 NOUN, 満足 ADJ");
  });

  it("shows the adjective first before the copula (馬鹿な)", () => {
    assert.deepStrictEqual(look("馬鹿", "馬鹿なことを言うな。").entries, [
      "馬鹿 ADJ",
      "馬鹿 NOUN",
    ]);
    assert.deepStrictEqual(look("馬鹿", "馬鹿が来た。").entries, [
      "馬鹿 NOUN",
      "馬鹿 ADJ",
    ]);
  });
});
