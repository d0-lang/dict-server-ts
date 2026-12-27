import { assert, describe, it } from "@effect/vitest";
import { languageCodes, readLanguage } from "./language.ts";
import { parseWordPattern } from "./wordRules.ts";

const sets = { modal: ["kann", "muss"], function: ["PRON", "DET"] };
const kinds = (parts: ReadonlyArray<{ readonly kind: string }>) =>
  parts.map(({ kind }) => kind);

describe("a word rule's pattern", () => {
  it("has the word itself, and what stands on either side of it", () => {
    const pattern = parseWordPattern("(nie) (wiem) , czy|gdy …!VERB ,", sets);
    assert.deepStrictEqual(pattern.words, ["czy", "gdy"]);
    // The nearest first.
    assert.deepStrictEqual(kinds(pattern.before), ["clause", "word", "word"]);
    assert.deepStrictEqual(kinds(pattern.after), ["words", "clause"]);
    assert.isUndefined(pattern.question);
  });

  it("names words, tags and beginnings, and a set of any of them", () => {
    const { after } = parseWordPattern("sein ($modal|$function|ab-!und)", sets);
    const [next] = after;
    if (next?.kind !== "word") return assert.fail();
    assert.deepStrictEqual([...next.some!.words], ["kann", "muss"]);
    assert.deepStrictEqual(next.some!.tags, ["PRON", "DET"]);
    assert.deepStrictEqual(next.some!.starts, ["ab"]);
    assert.deepStrictEqual([...next.not!.words], ["und"]);
    const [other] = parseWordPattern("sein (X|x)", sets).after;
    if (other?.kind !== "word") return assert.fail();
    assert.deepStrictEqual(other.some!.tags, ["X"]);
    assert.deepStrictEqual([...other.some!.words], ["x"]);
  });

  it("may ask for a question or for none", () => {
    assert.isTrue(parseWordPattern(", wer ?", sets).question);
    assert.isFalse(parseWordPattern(". wer !?", sets).question);
  });

  it("is refused where it can't be read", () => {
    for (const pattern of [
      "",
      "(zu)",
      "zu gehen",
      "zu ($nothing)",
      "zu (gehen",
      "zu ()",
      "zu (gehen*)",
      "zu (VERB:Infinitive)",
      "zu (VREB)",
      "zu (AUX)",
      "zu .",
      "zu! (VERB)",
      "zu| (VERB)",
      "$modal|DET (VERB)",
      "$function (VERB)",
      "(ich) . zu",
    ]) {
      assert.throws(() => parseWordPattern(pattern, sets));
    }
  });

  it("is read from every language's file", () => {
    const rules = languageCodes().flatMap(
      (code) => readLanguage(code).context.wordRule,
    );
    assert.isAbove(rules.length, 100);
  });
});
