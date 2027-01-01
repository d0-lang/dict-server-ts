import { assert, describe, it } from "@effect/vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { languageOf } from "../testing/dictionary.ts";
import { german } from "../testing/german.ts";
import { clickedIs, sentenceOf } from "./sentence.ts";

const read = (word: string, context: string) =>
  sentenceOf({ db: german, language: languageOf("de_en"), word, context });

const keys = (words: ReadonlyArray<{ readonly key: string }>) =>
  words.map(({ key }) => key);

describe("a word of a sentence", () => {
  const { words } = read("Zeit", "Hast du, Tom, heute Zeit? Ich gehe.");
  const [hast, du, tom, heute, zeit, ich] = words;

  it("has neighbours in its own clause", () => {
    assert.strictEqual(hast!.after, du);
    assert.isUndefined(du!.after);
    assert.isUndefined(tom!.before);
    assert.strictEqual(du!.next, tom);
    assert.deepStrictEqual(keys(zeit!.wordsBefore), ["heute"]);
    assert.deepStrictEqual(keys(heute!.clause), ["heute", "zeit"]);
  });

  it("knows where it stands", () => {
    assert.isTrue(tom!.opensClause && tom!.endsClause && tom!.afterComma);
    assert.isTrue(heute!.opensClause && !heute!.opensSentence);
    assert.isTrue(ich!.opensSentence && !ich!.afterComma);
    assert.isTrue(hast!.inQuestion && zeit!.inQuestion && !ich!.inQuestion);
    assert.isTrue(zeit!.capitalInside && !hast!.capitalInside);
  });

  it("ends a part of its clause before a conjunction", () => {
    const [, kommt, und] = read("er", "Er kommt und geht.").words;
    assert.isTrue(kommt!.endsPart(new Set(["und"])));
    assert.isFalse(kommt!.endsClause);
    assert.strictEqual(kommt!.after, und);
  });
});

describe("the clicked word", () => {
  it("is every copy of it, when the client doesn't say which", () => {
    const opens = ({ opensClause }: { readonly opensClause: boolean }) =>
      opensClause;
    assert.isTrue(clickedIs(read("ich", "Ich gehe, ich komme."), opens));
    assert.isFalse(clickedIs(read("ich", "Ich gehe und ich komme."), opens));
    assert.isFalse(clickedIs(read("du", "Ich gehe."), opens));
  });
});

/**
 * What a rule needs to know of the sentence it asks a `Word`. Only
 * `sentence.ts` cuts the sentence and looks for the end of a clause, so that
 * every rule means the same by it; `phraseIndex.ts` reads stored phrases.
 */
describe("the rules", () => {
  it("leave cutting the sentence to sentence.ts", () => {
    const allowed = ["sentence.ts", "phrases/phraseIndex.ts"];
    const byHand =
      /\b(?:breakBefore|commaBefore|capitalisedInside)\b|\b(?:tokenize|positionsOf)\(/;
    const files = readdirSync(import.meta.dirname, {
      recursive: true,
      encoding: "utf8",
    }).filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts"));
    const wrong = files.filter(
      (file) =>
        !allowed.includes(file) &&
        byHand.test(readFileSync(join(import.meta.dirname, file), "utf8")),
    );
    assert.deepStrictEqual(wrong, []);
  });

  it("goes on past the period of an ordinal", () => {
    const { words } = sentenceOf({
      db: german,
      language: languageOf("de_en"),
      word: "Kommt",
      context: "Kommt er am 3. Mai?",
    });
    const mai = words.at(-1)!;
    assert.isTrue(words[0]!.inQuestion);
    assert.isTrue(!mai.opensSentence && mai.capitalInside);
  });
});
