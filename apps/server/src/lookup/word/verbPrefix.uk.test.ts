import { assert, describe, it } from "@effect/vitest";
import { lookupWord } from "../lookup.ts";
import { languageOf } from "../testing/dictionary.ts";
import { ukrainianVerbs } from "../testing/ukrainian.ts";

const read = (word: string) =>
  lookupWord(ukrainianVerbs, languageOf("uk_en"), word);

describe("verbs with a prefix the dictionary has no page for", () => {
  it("shows the verb and the prefix, with a segment each", () => {
    const { entries, segments } = read("Почитав");
    assert.deepStrictEqual(
      entries.map(({ lemma }) => lemma),
      ["чита́ти", "по-"],
    );
    assert.deepStrictEqual(segments, [
      { text: "По", entries: [1] },
      { text: "читав", entries: [0] },
    ]);
  });

  it("reads the present as the future, as the prefix makes it perfective", () => {
    const labels = (word: string) => read(word).entries[0]?.labels;
    assert.deepStrictEqual(labels("читаю"), ["impf", "1st person"]);
    assert.deepStrictEqual(labels("почитаю"), ["pf", "1st person", "future"]);
    assert.deepStrictEqual(labels("почитав"), ["pf", "past"]);
  });

  it("splits no word with an entry, and nothing but verbs", () => {
    assert.strictEqual(read("побачив").entries[0]?.lemma, "поба́чити");
    assert.strictEqual(read("побачив").segments, undefined);
    assert.deepStrictEqual(read("поспіви").entries, []);
  });
});
