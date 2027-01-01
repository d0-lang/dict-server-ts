import { assert, describe, it } from "@effect/vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parsePattern, readConstructions } from "./constructions.ts";

const sets = { ne: ["ne", "n'"], neg: ["pas", "plus"] };
const roles = (pattern: string) =>
  parsePattern(pattern, sets).map((part) => part.role);

describe("a construction's pattern", () => {
  it("has words, verbs in any form and what only stands there", () => {
    assert.deepStrictEqual(roles("venir* de [VERB:Inf]"), [
      "word",
      "word",
      "verb",
    ]);
    const [verb, , infinitive] = parsePattern("venir* de [VERB:Inf]", sets);
    assert.deepStrictEqual([...verb!.lemmas], ["venir"]);
    assert.deepStrictEqual(infinitive!.tags, ["VERB:Inf"]);
    assert.deepStrictEqual(roles("plus (ADJ|ADV) que"), [
      "word",
      "around",
      "word",
    ]);
  });

  it("names a part of speech as closely as it likes", () => {
    const [participle] = parsePattern("VERB:Part!VERB:Part:Adj|plus", sets);
    assert.deepStrictEqual(participle!.tags, ["VERB:Part"]);
    assert.deepStrictEqual(participle!.not.tags, ["VERB:Part:Adj"]);
    assert.deepStrictEqual([...participle!.not.words], ["plus"]);
  });

  it("keeps a gap free of the words after !", () => {
    const [ne, pas] = parsePattern("$ne …!$neg pas", sets);
    assert.deepStrictEqual([...ne!.words], ["ne", "n'"]);
    assert.isUndefined(ne!.gap);
    assert.deepStrictEqual([...pas!.gap!.not.words], ["pas", "plus"]);
    const [, za, door] = parsePattern(
      "(go*) …!VERB|try* za [NOUN!NOUN:Ins] !NOUN|w",
      sets,
    );
    assert.deepStrictEqual(za!.gap!.not.tags, ["VERB"]);
    assert.deepStrictEqual([...za!.gap!.not.lemmas], ["try"]);
    assert.deepStrictEqual(door!.not.tags, ["NOUN:Ins"]);
    assert.deepStrictEqual(door!.notBefore!.tags, ["NOUN"]);
    assert.deepStrictEqual([...door!.notBefore!.words], ["w"]);
  });

  it("reads …… as a gap of the whole clause", () => {
    const [, near] = parsePattern("ne … pas", sets);
    assert.isFalse(near!.gap!.whole);
    const [, far] = parsePattern("ne ……!plus pas", sets);
    assert.isTrue(far!.gap!.whole);
    assert.deepStrictEqual([...far!.gap!.not.words], ["plus"]);
  });

  it("says what may not stand before or after it", () => {
    const [ne, pas] = parsePattern("!$neg|w ne pas !NOUN", sets);
    assert.deepStrictEqual([...ne!.notAfter!.words], ["pas", "plus", "w"]);
    assert.deepStrictEqual(pas!.notBefore!.tags, ["NOUN"]);
  });

  it("is refused with an unknown set, without a word, or open at its end", () => {
    for (const pattern of [
      "$nein pas",
      "(plus)",
      "ne …",
      "!pas",
      "ne !",
      "ne …! pas",
      "ne …!VERB!pas plus",
      "ne … !pas",
    ]) {
      assert.throws(() => parsePattern(pattern, sets));
    }
  });

  it("is read from every language's file", () => {
    for (const code of ["fr", "es", "it"]) {
      assert.isAbove(readConstructions(code)!.pattern.length, 0, code);
    }
  });

  it("has an id no other has, whatever its capitals", () => {
    const dir = mkdtempSync(join(tmpdir(), "constructions-"));
    const read = (...ids: ReadonlyArray<string>) => {
      writeFileSync(
        join(dir, "pl", "constructions.toml"),
        ids
          .map(
            (id) =>
              `[[pattern]]\nid = "${id}"\nheadword = "za"\npattern = ["za"]\nglosses = ["for"]\n`,
          )
          .join("\n"),
      );
      return readConstructions("pl", dir);
    };
    mkdirSync(join(dir, "pl"));
    assert.strictEqual(read("za + time", "za + price")!.pattern.length, 2);
    assert.throws(() => read("za + time", "Za + time"), /listed twice/);
    rmSync(dir, { recursive: true });
  });
});
