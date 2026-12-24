import { assert, describe, it } from "@effect/vitest";
import { readLanguage } from "@dict/core/language";
import { importRules } from "./languages.ts";
import { transformEntry } from "./transform.ts";

const links = (
  code: string,
  word: string,
  lemma: string,
  senses: ReadonlyArray<readonly [gloss: string, ...tags: Array<string>]>,
) =>
  transformEntry(importRules(readLanguage(code)), {
    word,
    pos: "verb",
    lang_code: code,
    senses: senses.map(([gloss, ...tags]) => ({
      glosses: [gloss],
      raw_glosses: [gloss],
      tags: ["form-of", ...tags],
      form_of: [{ word: lemma }],
    })),
  }).formOf;

const readings = (...args: Parameters<typeof links>) =>
  links(...args).map((link) => link.reading);

describe("a page that says what form it is", () => {
  it("labels the form by its senses' tags", () => {
    assert.deepStrictEqual(
      readings("it", "voglio", "volere", [
        [
          "first-person singular present indicative of volere",
          ...["first-person", "indicative", "present", "singular"],
        ],
      ]),
      ["=1st person"],
    );
    // A subjunctive that is another form too says nothing, as in a table.
    assert.deepStrictEqual(
      readings("it", "suoni", "suonare", [
        [
          "second-person singular present indicative of suonare",
          ...["second-person", "indicative", "present", "singular"],
        ],
        [
          "third-person singular present subjunctive of suonare",
          ...["third-person", "subjunctive", "present", "singular"],
        ],
      ]),
      ["=2nd person"],
    );
  });

  it("labels it by its gloss where a rule reads it", () => {
    assert.deepStrictEqual(
      readings("es", "dame", "dar", [
        [
          "second-person singular voseo imperative of dar combined with me",
          ...["imperative", "second-person", "singular"],
        ],
      ]),
      ["=command"],
    );
  });

  it("reaches the word a rule reads in its gloss before the tagged one", () => {
    const [ho] = links("it", "ho", "avere and", [
      [
        "first-person singular present indicative of avere and (obsolete) havere",
        ...["first-person", "indicative", "present", "singular"],
      ],
    ]);
    assert.strictEqual(ho?.lemma, "avere");
    assert.strictEqual(ho?.reading, "=1st person");
  });
});
