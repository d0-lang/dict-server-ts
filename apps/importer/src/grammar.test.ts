import { assert, describe, it } from "@effect/vitest";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import {
  LANGUAGES_DIR,
  languageCodes,
  readLanguage,
} from "@dict/core/language";
import { loadGrammar, parseGrammarFile } from "./grammar.ts";

describe("parseGrammarFile", () => {
  it("reads one entry per line, senses split by a bar", () => {
    assert.deepStrictEqual(
      parseGrammarFile(
        "# comment\n\nim\tADP\tin the | inside the\nSie\tPRON\tyou (formal)\n",
        "t.tsv",
      ),
      [
        { lemma: "im", pos: "ADP", senses: ["in the", "inside the"] },
        { lemma: "Sie", pos: "PRON", senses: ["you (formal)"] },
      ],
    );
  });

  it("reads the words a sense points at after an arrow", () => {
    assert.deepStrictEqual(
      parseGrammarFile(
        "ない\tAUX\tnot\nなかった\tAUX\tpast of ない: didn't → ない | was not\n",
        "t.tsv",
      )[1],
      {
        lemma: "なかった",
        pos: "AUX",
        senses: ["past of ない: didn't", "was not"],
        see: [["ない"], []],
      },
    );
    // A word the file does not list is the dictionary's (`言う`); the
    // import keeps it only if it has an entry (`resolveSee`).
    assert.deepStrictEqual(
      parseGrammarFile("という\tDET\tcalled → 言う", "t.tsv")[0]?.see,
      [["言う"]],
    );
  });

  it("reads other spellings after a slash", () => {
    assert.deepStrictEqual(
      parseGrammarFile("ようとする/うとする\tAUX\ttry to\n", "t.tsv"),
      [
        {
          lemma: "ようとする",
          pos: "AUX",
          senses: ["try to"],
          forms: ["うとする"],
        },
      ],
    );
  });

  it("refuses a + line whose entry a plain line of the word replaces", () => {
    assert.throws(
      () => parseGrammarFile("un\tPRON+\tone\nun\tDET\ta, an", "t.tsv"),
      /un PRON\+ adds to an entry the word's other line replaces/,
    );
    assert.throws(
      () => parseGrammarFile("Weg\tNOUN+\tpath\nweg\tNOUN\tway", "t.tsv"),
      /Weg NOUN\+ adds to an entry the word's other line replaces/,
    );
    // A noun's entry stays, and an ending's line replaces nothing.
    assert.strictEqual(
      parseGrammarFile(
        "spēle\tNOUN+\tgame\nspēle\tPART\twell\nна\tADP+\ton\nна\tX\tto",
        "t.tsv",
      ).length,
      4,
    );
  });

  it("reads a + after the part of speech as adding to Wiktionary's entry", () => {
    assert.deepStrictEqual(
      parseGrammarFile("spēle\tNOUN+\tgame\nuz\tADP\ton", "t.tsv"),
      [
        { lemma: "spēle", pos: "NOUN", senses: ["game"], adds: true },
        { lemma: "uz", pos: "ADP", senses: ["on"] },
      ],
    );
    assert.throws(
      () => parseGrammarFile("в\tADP+\tin\t+acc", "t.tsv"),
      /a \+ line takes no grammar/,
    );
  });

  it("reads what a word is in the grammar, and its tags", () => {
    const [me, him, them, inside] = parseGrammarFile(
      [
        "мне\tPRON\tme\tя: dat, prep",
        "него\tPRON\thim\tон: gen, acc\tafter-prep",
        "им\tPRON\tthem | him\tони: dat; он: ins",
        "в\tADP\tin\t+acc, +prep",
      ].join("\n"),
      "t.tsv",
    );
    assert.deepStrictEqual(me?.readings, [
      { of: "я", case: "dat", tags: [] },
      { of: "я", case: "prep", tags: [] },
    ]);
    assert.deepStrictEqual(him?.readings, [
      { of: "он", case: "gen", tags: ["after-prep"] },
      { of: "он", case: "acc", tags: ["after-prep"] },
    ]);
    assert.deepStrictEqual(
      them?.readings?.map((r) => `${r.of}:${r.case}`),
      ["они:dat", "он:ins"],
    );
    assert.deepStrictEqual(inside?.readings, [
      { takes: "acc", tags: [] },
      { takes: "prep", tags: [] },
    ]);
    assert.throws(
      () => parseGrammarFile("него\tPRON\thim\t\tafter-prep", "t.tsv"),
      /tags without grammar/,
    );
  });

  it("rejects bad lines with their position", () => {
    assert.throws(() => parseGrammarFile("im ADP in the", "t.tsv"), /t\.tsv:1/);
    assert.throws(() => parseGrammarFile("im\tPREP\tin", "t.tsv"), /PREP/);
    assert.throws(
      () => parseGrammarFile("im\tADP\tin\nim\tADP\tinto", "t.tsv"),
      /listed twice/,
    );
  });
});

describe("loadGrammar", () => {
  it("parses the files in the repo", () => {
    for (const lang of ["de", "pl", "ja"]) {
      assert.isAbove(loadGrammar(lang).length, 50, lang);
    }
    assert.deepStrictEqual(loadGrammar("xx"), []);
  });
});

/** Words of `text` as the extension splits them for `see` links (`linkSense`). */
const linkWords = (text: string): ReadonlyArray<string> =>
  text
    .normalize("NFC")
    .toLowerCase()
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter((word) => word !== "");

/** True if `target`'s words appear in `sense` one after another. */
const names = (sense: string, target: string): boolean => {
  const words = linkWords(sense);
  const run = linkWords(target);
  return words.some((_, i) => run.every((word, k) => words[i + k] === word));
};

describe("grammar-file links", () => {
  // The extension links a `see` word where the sense names it; a word the
  // sense doesn't name turns the whole sense into one link.
  it("name every word a sense links to", () => {
    const languages = readdirSync(LANGUAGES_DIR).filter((lang) =>
      existsSync(join(LANGUAGES_DIR, lang, "grammar.tsv")),
    );
    const unnamed = languages.flatMap((lang) =>
      loadGrammar(lang).flatMap((line) =>
        line.senses.flatMap((sense, i) =>
          (line.see?.[i] ?? [])
            .filter((target) => !names(sense, target))
            .map((target) => `${lang} ${line.lemma}: ${target} in "${sense}"`),
        ),
      ),
    );
    assert.deepStrictEqual(unnamed, []);
  });
});

describe("the senses context.firstSenses names", () => {
  // A line reworded without its rule would silently turn the rule off. A word
  // without a line, and a phrase (`venir de`), take Wiktionary's senses, which
  // no test here can read.
  it("begin a sense of each of the rule's words that has a line", () => {
    const unknown = languageCodes()
      .map((code) => readLanguage(code))
      .filter(({ context }) => context.firstSenses.length > 0)
      .flatMap(({ code, context: { firstSenses: rules } }) => {
        const senses = Map.groupBy(loadGrammar(code), (entry) => entry.lemma);
        const says = (word: string, sense: string) =>
          senses
            .get(word)
            ?.some((entry) =>
              entry.senses.some((one) => one.startsWith(sense)),
            );
        return rules.flatMap(({ words, sense }) => {
          const same = rules
            .filter((rule) => rule.sense === sense)
            .flatMap((rule) => rule.words);
          const wiktionarys =
            same.some((word) => !senses.has(word)) &&
            !same.some((word) => says(word, sense));
          return wiktionarys
            ? []
            : words
                .filter((word) => says(word, sense) === false)
                .map((word) => `${code} ${word}: ${sense}`);
        });
      });
    assert.deepStrictEqual(unknown, []);
  });
});
