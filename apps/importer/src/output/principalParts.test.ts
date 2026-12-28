import { assert, describe, it } from "@effect/vitest";
import { createDictionaryFile } from "@dict/core/DictionaryDb";
import { caseClass } from "@dict/core/lookupKey";
import { FormSource, GRAMMAR_SOURCE_POS } from "@dict/core/schema";
import { dropCommonPrincipalParts } from "./principalParts.ts";

describe("dropCommonPrincipalParts", () => {
  /** [lemma, frequency, principal part, source_pos, form, by default that part] */
  type Verb = readonly [string, number | null, string, string?, string?];

  /** The lemmas that keep their forms when the `common` commonest lose them. */
  const kept = (
    verbs: ReadonlyArray<Verb>,
    common: number,
    counts: Readonly<Record<string, number>> = {},
  ) => {
    const { $client: sqlite } = createDictionaryFile(":memory:");
    verbs.forEach(
      ([lemma, frequency, part, sourcePos = "verb", form = part], i) => {
        sqlite.run(
          `INSERT INTO entries (id, lemma, pos, source_pos, etymology, case_class, frequency, principal_parts)
         VALUES (?, ?, 'VERB', ?, 0, ?, ?, ?)`,
          [i, lemma, sourcePos, caseClass(lemma), frequency, `["${part}"]`],
        );
        sqlite.run(
          "INSERT INTO forms (form, entry_id, source) VALUES (?, ?, ?)",
          [form, i, FormSource.Inflection],
        );
      },
    );
    dropCommonPrincipalParts(
      sqlite,
      [
        {
          pos: "VERB",
          features: {},
          rows: [],
          regular: [],
          common,
          except: [],
        },
      ],
      new Map(Object.entries(counts)),
    );
    return sqlite
      .query<{ lemma: string }, []>(
        "SELECT lemma FROM entries WHERE principal_parts IS NOT NULL ORDER BY id",
      )
      .all()
      .map(({ lemma }) => lemma);
  };

  it("takes the forms from the commonest words, whichever entry of them", () => {
    const verbs: ReadonlyArray<Verb> = [
      ["писа́ть", 900, "пишу"],
      ["взять", 800, "возьму"],
      ["взять", 5, "возьму"],
      ["скрести́", 40, "скребу"],
    ];
    assert.deepStrictEqual(kept(verbs, 2), ["скрести́"]);
    assert.strictEqual(kept(verbs, 0).length, 4);
    // fewer verbs than that: all are common
    assert.deepStrictEqual(kept(verbs, 9), []);
  });

  it("keeps them on two verbs of one infinitive, which they tell apart", () => {
    assert.deepStrictEqual(
      kept(
        [
          ["stać", 900, "stoję"],
          ["stać", 800, "stanę"],
          ["pisać", 700, "piszę"],
        ],
        3,
      ),
      ["stać", "stać"],
    );
  });

  it("counts a verb of two words by its forms", () => {
    const verbs: ReadonlyArray<Verb> = [
      ["pisać", 900, "piszę"],
      ["skrobać", 40, "skrobię"],
      ["bać się", null, "boję"],
      ["pocić się", null, "pocę"],
    ];
    assert.deepStrictEqual(kept(verbs, 1, { boję: 5000, pocę: 7 }), [
      "skrobać",
      "pocić się",
    ]);
  });

  it("goes by the word's own entry, not a grammar line's", () => {
    assert.deepStrictEqual(
      kept(
        [
          ["скрести́", 40, "скребу"],
          ["скрести́", 9000, "скребу", GRAMMAR_SOURCE_POS],
          ["писа́ть", 900, "пишу"],
        ],
        1,
      ),
      ["скрести́", "скрести́"],
    );
  });

  it("counts a word of several once, whichever entry has its forms", () => {
    const verbs: ReadonlyArray<Verb> = [
      ["pisać", 900, "piszę"],
      ["znaleźć się", null, "znajdę"],
      ["znaleźć się", null, "znajdę", "verb", "się"],
    ];
    assert.deepStrictEqual(kept(verbs, 1, { znajdę: 5000 }), []);
  });
});
