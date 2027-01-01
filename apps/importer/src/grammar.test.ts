import { assert, describe, it } from "@effect/vitest";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { LANGUAGES_DIR } from "@dict/core/language";
import {
  formGloss,
  loadGrammar,
  parseGrammarFile,
  withCardExamples,
  withLineExamples,
} from "./grammar.ts";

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

  it("takes a preposition twice where each line has other cases", () => {
    const lines = parseGrammarFile(
      "в\tADP\tin\t+prep\nв\tADP\tto\t+acc",
      "t.tsv",
    );
    assert.deepStrictEqual(
      lines.map(({ senses }) => senses),
      [["in"], ["to"]],
    );
    assert.throws(
      () =>
        parseGrammarFile("в\tADP\tin\t+prep, +acc\nв\tADP\tto\t+acc", "t.tsv"),
      /listed twice/,
    );
  });

  it("reads a label with no case after =", () => {
    const [line] = parseGrammarFile("мои\tDET\tmy\t=plural", "t.tsv");
    assert.deepStrictEqual(line?.readings, [{ label: "plural", tags: [] }]);
    assert.throws(
      () => parseGrammarFile("мои\tDET\tmy\t=", "t.tsv"),
      /empty grammar/,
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
  // sense doesn't name, once its examples are out, turns it all into one link.
  it("name every word a sense links to", () => {
    const languages = readdirSync(LANGUAGES_DIR).filter((lang) =>
      existsSync(join(LANGUAGES_DIR, lang, "grammar.tsv")),
    );
    const unnamed = languages.flatMap((lang) =>
      withLineExamples(loadGrammar(lang), lang === "en").flatMap((line) =>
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

describe("grammar-file examples", () => {
  // Each stands beside the meaning, or the popover shows it in the meaning.
  it("come out of every sense that ends with one", () => {
    const languages = readdirSync(LANGUAGES_DIR).filter(
      (lang) =>
        lang !== "en" && existsSync(join(LANGUAGES_DIR, lang, "grammar.tsv")),
    );
    const left = languages.flatMap((lang) =>
      withLineExamples(loadGrammar(lang)).flatMap((line) =>
        line.senses
          .filter(
            (sense, i) =>
              (line.examples?.[i] ?? []).length === 0 &&
              /: [^()]+ \([^()]+\)/u.test(sense),
          )
          .map((sense) => `${lang} ${line.lemma}: ${sense}`),
      ),
    );
    assert.deepStrictEqual(left, []);
  });
});

describe("withLineExamples", () => {
  const split = (sense: string, lemma = "x", ownLanguage = false) => {
    const [line] = withLineExamples(
      [{ lemma, pos: "PART", senses: [sense] }],
      ownLanguage,
    );
    return [line!.senses[0], line!.examples?.[0]];
  };

  it("takes the examples a line ends with out of its gloss", () => {
    assert.deepStrictEqual(
      split("at, in, on: at home (집에), on Monday (월요일에)"),
      [
        "at, in, on",
        [
          { text: "집에", translation: "at home" },
          { text: "월요일에", translation: "on Monday" },
        ],
      ],
    );
    // Only what follows the last colon.
    assert.deepStrictEqual(split("if: a condition: if it rains (비가 오면)"), [
      "if: a condition",
      [{ text: "비가 오면", translation: "if it rains" }],
    ]);
  });

  it("leaves a line without them as it is", () => {
    for (const sense of [
      "thing: turns it into a noun",
      "it (neuter)",
      "is: it (neuter)",
    ]) {
      assert.deepStrictEqual(split(sense), [sense, undefined]);
    }
  });

  it("keeps what a line says after them", () => {
    assert.deepStrictEqual(
      split("you can: can you come? (ты можешь прийти?); a form of мочь"),
      [
        "you can; a form of мочь",
        [{ text: "ты можешь прийти?", translation: "can you come?" }],
      ],
    );
  });

  it("tells an example in the English alphabet from a note by the word", () => {
    for (const [lemma, text] of [
      ["mit", "mit mir"],
      ["d'", "d'une"],
      ["bym", "zrobiłbym"],
      ["conseiller", "je te conseille ce film"],
      ["nach dem Weg fragen", "ich frage nach dem Weg"],
    ] as const) {
      assert.deepStrictEqual(split(`a: b (${text})`, lemma), [
        "a",
        [{ text, translation: "b" }],
      ]);
    }
    // One with the word is enough: French `ce` is `c'` in the first.
    assert.deepStrictEqual(
      split("it, they: it is (c'est), they are (ce sont)", "ce"),
      [
        "it, they",
        [
          { text: "c'est", translation: "it is" },
          { text: "ce sont", translation: "they are" },
        ],
      ],
    );
    for (const [lemma, sense] of [
      ["la", "her, it: a thing (feminine)"],
      ["de", "the: before a noun (definite)"],
      ["vārti", "goal: a score (in football)"],
      ["celui", "the person who (celui qui)"],
    ] as const) {
      assert.deepStrictEqual(split(sense, lemma), [sense, undefined]);
    }
  });

  it("takes examples without a translation in the language itself", () => {
    assert.deepStrictEqual(
      split("have to: must: we have to go", "have", true),
      ["have to: must", [{ text: "we have to go" }]],
    );
    // A part without the word belongs to the next, or to the one before.
    assert.deepStrictEqual(
      split(
        "adds who: the man who called, my sister, who lives in Spain",
        "who",
        true,
      ),
      [
        "adds who",
        [
          { text: "the man who called" },
          { text: "my sister, who lives in Spain" },
        ],
      ],
    );
    assert.deepStrictEqual(split("if: if it rains, we stay", "if", true), [
      "if",
      [{ text: "if it rains, we stay" }],
    ]);
    assert.deepStrictEqual(
      split(
        "until: from two to four, ten to six (5:50, in the evening)",
        "to",
        true,
      ),
      [
        "until",
        [
          { text: "from two to four" },
          { text: "ten to six", translation: "5:50, in the evening" },
        ],
      ],
    );
    assert.deepStrictEqual(split('with "not": certainly', "of course", true), [
      'with "not": certainly',
      undefined,
    ]);
  });

  it("reads a card's glosses the same way", () => {
    assert.deepStrictEqual(
      withCardExamples({
        lemma: "мог бы",
        senses: [{ glosses: ["could: could you help? (не могли бы вы?)"] }],
      }).senses,
      [
        {
          glosses: ["could"],
          examples: [
            { text: "не могли бы вы?", translation: "could you help?" },
          ],
        },
      ],
    );
    // Its verb may be in another form than the headword's.
    assert.deepStrictEqual(
      withCardExamples({
        lemma: "essere",
        senses: [{ glosses: ["is done: it is sold (è venduto)"] }],
      }).senses,
      [
        {
          glosses: ["is done"],
          examples: [{ text: "è venduto", translation: "it is sold" }],
        },
      ],
    );
  });
});

describe("formGloss", () => {
  it("is the form in English, with when it is used", () => {
    for (const [sense, gloss] of [
      ["past of gehen: went", "went"],
      ["could, was able to; a form of мочь", "could, was able to"],
      ["form of aller after que: that he go", "after que: that he go"],
      ["form of être after que, for wishes", "used after que, for wishes"],
      // Too long whole: without what follows a semicolon, then without when.
      [
        "past of fare, in written stories: did, made; with another verb, had it done",
        "in written stories: did, made",
      ],
      [
        "form of لَيْسَ for a feminine noun or for things in the plural: is not, are not",
        "is not, are not",
      ],
    ] as const) {
      assert.strictEqual(formGloss(sense, ["x"]), gloss);
    }
  });

  it("is all the line says of it, and a command's or a plural's too", () => {
    for (const [sense, gloss] of [
      [
        "form of sein: is; has, with verbs of moving or changing",
        "is; has, with verbs of moving or changing",
      ],
      ["command of iść: go", "go"],
      ["plural of dziecko: children", "children"],
      [
        "future of być: I will be; with a verb, I will",
        "I will be; with a verb, I will",
      ],
    ] as const) {
      assert.strictEqual(formGloss(sense, ["x"]), gloss);
    }
  });

  // A card whose word is shown instead of it would lose what is cut.
  it("is the whole line in every file", () => {
    for (const lang of ["de", "es", "fr", "it", "lv", "pl", "ru", "uk"]) {
      for (const { lemma, senses, see } of withLineExamples(
        loadGrammar(lang),
      )) {
        senses.forEach((sense, i) => {
          const links = see?.[i] ?? [];
          const said = sense
            .replace(/^(?:past|future|form|command|plural) of \S+[:,]? ?/u, "")
            .replace(/; (?:a )?(?:past|form) of \S+$/u, "");
          // A line with only examples says nothing of its own (`nade`).
          if (said === sense || said === "" || links.length !== 1) return;
          assert.strictEqual(
            formGloss(sense, links)?.replace(/^used /u, ""),
            said,
            `${lang} ${lemma}`,
          );
        });
      }
    }
  });

  it("is none for a sense that says more, or names no one word", () => {
    assert.isUndefined(formGloss("sieht aus: looks", ["sehen"]));
    assert.isUndefined(formGloss("goes", ["aller"]));
    assert.isUndefined(formGloss("past of gehen: went", []));
    assert.isUndefined(formGloss("form of a: x", ["a", "b"]));
  });
});
