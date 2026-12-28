import { assert, describe, it } from "@effect/vitest";
import { createDictionaryFile } from "@dict/core/DictionaryDb";
import { FormSource, GRAMMAR_SOURCE_POS } from "@dict/core/schema";
import type { WriterContext } from "./context.ts";
import {
  addGrammarSenses,
  copyEntryPrincipalParts,
  copyGrammarPrincipalParts,
  replaceGrammarWords,
} from "./grammar.ts";

/**
 * A file with `entries` ([id, lemma, pos, sourcePos]), `forms` ([form, id,
 * source]) and the links they came from (`links`: [form, lemma, sourcePos]).
 */
const file = (
  entries: ReadonlyArray<readonly [number, string, string, string]>,
  forms: ReadonlyArray<readonly [string, number, number]>,
  links: ReadonlyArray<readonly [string, string, string]> = [],
) => {
  const db = createDictionaryFile(":memory:");
  db.$client.run(
    "CREATE TEMP TABLE form_of_pending (form TEXT, lemma TEXT, source_pos TEXT)",
  );
  for (const row of links) {
    db.$client.run("INSERT INTO form_of_pending VALUES (?, ?, ?)", [...row]);
  }
  for (const [id, lemma, pos, sourcePos] of entries) {
    db.$client.run(
      "INSERT INTO entries VALUES (?, ?, ?, ?, 0, 0, NULL, NULL, NULL, NULL, NULL)",
      [id, lemma, pos, sourcePos],
    );
  }
  for (const row of forms) {
    db.$client.run(
      "INSERT INTO forms (form, entry_id, source) VALUES (?, ?, ?)",
      [...row],
    );
  }
  return db.$client;
};

const reached = (sqlite: WriterContext["sqlite"], form: string) =>
  sqlite
    .query<{ lemma: string; pos: string }, [string]>(
      "SELECT e.lemma, e.pos FROM forms f JOIN entries e ON e.id = f.entry_id WHERE f.form = ? ORDER BY e.id",
    )
    .all(form)
    .map((row) => `${row.lemma} ${row.pos}`);

const run = (
  sqlite: WriterContext["sqlite"],
  optionalLetters: WriterContext["optionalLetters"] = [],
) =>
  replaceGrammarWords({
    sqlite,
    counts: {},
    optionalLetters,
  } as unknown as WriterContext);

describe("replaceGrammarWords", () => {
  it("keeps the entry a line sends the reader to, whatever its stress marks", () => {
    const sqlite = file(
      [
        [1, "ма́ю", "VERB", GRAMMAR_SOURCE_POS],
        [2, "ма́ти", "VERB", "verb"],
      ],
      [
        ["маю", 1, FormSource.Lemma],
        ["маю", 2, FormSource.Inflection],
      ],
    );
    sqlite.run(
      "INSERT INTO senses (entry_id, idx, glosses, see) VALUES (1, 0, '[]', '[\"мати\"]')",
    );
    run(sqlite);
    assert.deepStrictEqual(reached(sqlite, "маю"), ["ма́ю VERB", "ма́ти VERB"]);
  });

  it("drops a listed word's form-of links to the lines of another listed word", () => {
    const sqlite = file(
      [
        [1, "de", "ADP", GRAMMAR_SOURCE_POS],
        [2, "des", "DET", GRAMMAR_SOURCE_POS],
        [3, "un", "DET", GRAMMAR_SOURCE_POS],
        [4, "une", "NOUN", "noun"],
        [5, "dé", "NOUN", "noun"],
      ],
      [
        ["de", 1, FormSource.Lemma],
        ["des", 2, FormSource.Lemma],
        ["un", 3, FormSource.Lemma],
        // Wiktionary: `des` is a form of `de` and `un`, and the plural of `dé`.
        ["des", 1, FormSource.FormOf],
        ["des", 3, FormSource.FormOf],
        ["des", 5, FormSource.Inflection],
        // `de` is unlisted as a form here, so `du` keeps its link to `de`.
        ["du", 1, FormSource.FormOf],
      ],
    );
    run(sqlite);
    assert.deepStrictEqual(reached(sqlite, "des"), ["des DET", "dé NOUN"]);
    assert.deepStrictEqual(reached(sqlite, "du"), ["de ADP"]);
  });

  it("drops the other listed word's own entries that only the link's fallback reached", () => {
    const sqlite = file(
      [
        [1, "la", "DET", GRAMMAR_SOURCE_POS],
        [2, "l'", "DET", GRAMMAR_SOURCE_POS],
        [3, "un", "DET", GRAMMAR_SOURCE_POS],
        [4, "une", "DET", GRAMMAR_SOURCE_POS],
        [5, "la", "NOUN", "noun"],
        [6, "un", "NUM", "num"],
      ],
      [
        ["la", 1, FormSource.Lemma],
        ["l'", 2, FormSource.Lemma],
        ["un", 3, FormSource.Lemma],
        ["une", 4, FormSource.Lemma],
        ["la", 5, FormSource.Lemma],
        ["un", 6, FormSource.Lemma],
        // The article `l'` links to `la`, which has no article entry.
        ["l'", 5, FormSource.FormOf],
        // The numeral `une` links to the numeral `un`.
        ["une", 6, FormSource.FormOf],
      ],
      [
        ["l'", "la", "article"],
        ["une", "un", "num"],
      ],
    );
    run(sqlite);
    assert.deepStrictEqual(reached(sqlite, "l'"), ["l' DET"]);
    assert.deepStrictEqual(reached(sqlite, "une"), ["une DET", "un NUM"]);
  });

  it("replaces Wiktionary's contraction entry of a listed word", () => {
    const sqlite = file(
      [
        [1, "n'", "PART", GRAMMAR_SOURCE_POS],
        [2, "a", "AUX", GRAMMAR_SOURCE_POS],
        [3, "n'", "X", "contraction"],
        [4, "a", "X", "character"],
      ],
      [
        ["n'", 1, FormSource.Lemma],
        ["a", 2, FormSource.Lemma],
        ["n'", 3, FormSource.Lemma],
        ["a", 4, FormSource.Lemma],
      ],
    );
    run(sqlite);
    assert.deepStrictEqual(reached(sqlite, "n'"), ["n' PART"]);
    // Other `X` entries stay: `a` is also the letter.
    assert.deepStrictEqual(reached(sqlite, "a"), ["a AUX", "a X"]);
  });

  it("keeps the verbs a content line points at, and drops its other ones", () => {
    const sqlite = file(
      [
        [1, "va", "VERB", GRAMMAR_SOURCE_POS],
        [2, "aller", "VERB", "verb"],
        [3, "vader", "VERB", "verb"],
        [4, "va", "INTJ", "intj"],
        [5, "aller se faire voir", "VERB", "verb"],
      ],
      [
        ["va", 1, FormSource.Lemma],
        ["va", 2, FormSource.Inflection],
        ["va", 3, FormSource.Inflection],
        ["va", 4, FormSource.Lemma],
        ["va", 5, FormSource.Inflection],
      ],
    );
    sqlite.run(
      `INSERT INTO senses (entry_id, idx, glosses, see) VALUES (1, 0, '["goes"]', '["aller"]')`,
    );
    run(sqlite);
    assert.deepStrictEqual(reached(sqlite, "va"), [
      "va VERB",
      "aller VERB",
      "va INTJ",
      // A phrase made from the verb stays too (Polish `mieć się` for `mam`).
      "aller se faire voir VERB",
    ]);
  });

  it("keeps a link that spells the other word without its optional letters", () => {
    // Russian texts write `всё` as `все`, which the file lists too.
    const sqlite = file(
      [
        [1, "все", "PRON", GRAMMAR_SOURCE_POS],
        [2, "всё", "PRON", GRAMMAR_SOURCE_POS],
        [3, "весь", "DET", GRAMMAR_SOURCE_POS],
      ],
      [
        ["все", 1, FormSource.Lemma],
        ["всё", 2, FormSource.Lemma],
        ["весь", 3, FormSource.Lemma],
        ["все", 2, FormSource.FormOf],
        ["все", 3, FormSource.FormOf],
      ],
    );
    run(sqlite, [["ё", "е"]]);
    assert.deepStrictEqual(reached(sqlite, "все"), ["все PRON", "всё PRON"]);
  });
});

describe("replaceGrammarWords on a word's other forms", () => {
  it("drops the entry a line replaces from every form the line has", () => {
    const sqlite = file(
      [
        [1, "pats", "PRON", GRAMMAR_SOURCE_POS],
        [2, "pats", "PRON", "pron"],
        [3, "pats", "NOUN", "noun"],
        [4, "paša", "NOUN", "noun"],
      ],
      [
        ["pats", 1, FormSource.Lemma],
        ["paša", 1, FormSource.Inflection],
        ["pats", 2, FormSource.Lemma],
        ["paša", 2, FormSource.Inflection],
        ["pašais", 2, FormSource.Inflection],
        ["pats", 3, FormSource.Lemma],
        ["paša", 3, FormSource.Inflection],
        ["paša", 4, FormSource.Lemma],
      ],
    );
    run(sqlite);
    assert.deepStrictEqual(reached(sqlite, "pats"), ["pats PRON", "pats NOUN"]);
    // Another part of speech and another word stay.
    assert.deepStrictEqual(reached(sqlite, "paša"), [
      "pats PRON",
      "pats NOUN",
      "paša NOUN",
    ]);
    // A form the line lacks still finds Wiktionary's entry.
    assert.deepStrictEqual(reached(sqlite, "pašais"), ["pats PRON"]);
  });
});

describe("addGrammarSenses", () => {
  const senses = (sqlite: WriterContext["sqlite"], id: number) =>
    sqlite
      .query<{ idx: number; glosses: string }, [number]>(
        "SELECT idx, glosses FROM senses WHERE entry_id = ? ORDER BY idx",
      )
      .all(id)
      .map((row) => `${row.idx} ${JSON.parse(row.glosses).join("; ")}`);

  it("puts a + line's senses first on Wiktionary's entry, else leaves the line", () => {
    const sqlite = file(
      [
        [1, "spēle", "NOUN", GRAMMAR_SOURCE_POS],
        [2, "zona", "NOUN", GRAMMAR_SOURCE_POS],
        [3, "spēle", "VERB", "verb"],
        [4, "spēle", "NOUN", "noun"],
      ],
      [
        ["spēle", 1, FormSource.Lemma],
        ["spēlīte", 1, FormSource.Inflection],
        ["zona", 2, FormSource.Lemma],
        ["spēle", 3, FormSource.Lemma],
        ["spēle", 4, FormSource.Lemma],
        ["spēles", 4, FormSource.Inflection],
      ],
    );
    for (const [id, idx, gloss] of [
      [1, 0, "game"],
      [1, 1, "sport"],
      [2, 0, "zone"],
      [4, 0, "play"],
      [4, 1, "acting"],
      [4, 2, "match"],
    ] as const) {
      sqlite.run(
        "INSERT INTO senses (entry_id, idx, glosses) VALUES (?, ?, ?)",
        [id, idx, JSON.stringify([gloss])],
      );
    }
    const counts = { entries: 4, grammarEntries: 2, grammarUnmatched: 0 };
    addGrammarSenses({ sqlite, counts } as unknown as WriterContext, [1, 2]);
    assert.deepStrictEqual(senses(sqlite, 4), [
      "0 game",
      "1 sport",
      "2 play",
      "3 acting",
      "4 match",
    ]);
    assert.deepStrictEqual(senses(sqlite, 1), []);
    assert.deepStrictEqual(reached(sqlite, "spēle"), [
      "spēle VERB",
      "spēle NOUN",
    ]);
    assert.deepStrictEqual(reached(sqlite, "spēlīte"), ["spēle NOUN"]);
    // Wiktionary has no `zona`.
    assert.deepStrictEqual(reached(sqlite, "zona"), ["zona NOUN"]);
    assert.deepStrictEqual(counts, {
      entries: 3,
      grammarEntries: 1,
      grammarUnmatched: 1,
    });
  });
});

describe("copyGrammarPrincipalParts", () => {
  it("gives a grammar line its word's principal parts, where the word has one set", () => {
    const sqlite = file(
      [
        [1, "piekrist", "VERB", GRAMMAR_SOURCE_POS],
        [2, "piekrist", "VERB", "verb"],
        [3, "tikt", "VERB", GRAMMAR_SOURCE_POS],
        [4, "tikt", "VERB", "verb"],
        [5, "tikt", "VERB", "verb"],
        [6, "поно́сить", "VERB", GRAMMAR_SOURCE_POS],
        [7, "поносить", "VERB", GRAMMAR_SOURCE_POS],
        [8, "поноси́ть", "VERB", "verb"],
      ],
      [
        ["piekrist", 1, FormSource.Lemma],
        ["piekrist", 2, FormSource.Lemma],
        ["tikt", 3, FormSource.Lemma],
        ["tikt", 4, FormSource.Lemma],
        ["tikt", 5, FormSource.Lemma],
        ["поносить", 6, FormSource.Lemma],
        ["поносить", 7, FormSource.Lemma],
        ["поносить", 8, FormSource.Lemma],
      ],
    );
    const parts = (id: number, value: ReadonlyArray<string>) =>
      sqlite.run("UPDATE entries SET principal_parts = ? WHERE id = ?", [
        JSON.stringify(value),
        id,
      ]);
    parts(2, ["piekrītu", "piekritu"]);
    parts(4, ["tieku", "tiku"]);
    parts(5, ["tīku", "tiku"]);
    parts(8, ["поношу́", "поно́сишь"]);
    copyGrammarPrincipalParts({ sqlite } as unknown as WriterContext);
    const of = (id: number) =>
      sqlite
        .query<{ parts: string | null }, [number]>(
          "SELECT principal_parts AS parts FROM entries WHERE id = ?",
        )
        .get(id)?.parts;
    assert.strictEqual(of(1), JSON.stringify(["piekrītu", "piekritu"]));
    // two words, two sets: the line is neither's
    assert.strictEqual(of(3), null);
    // a word stressed elsewhere is another one; a line without a mark fits
    assert.strictEqual(of(6), null);
    assert.strictEqual(of(7), JSON.stringify(["поношу́", "поно́сишь"]));
  });
});

describe("copyEntryPrincipalParts", () => {
  const partsAfter = (
    entries: ReadonlyArray<[number, string, string | null]>,
    reflexives: ReadonlyArray<[number, string]> = [],
  ) => {
    const sqlite = file(
      entries.map(([id, lemma]) => [id, lemma, "VERB", "verb"]),
      [],
    );
    for (const [id, , parts] of entries) {
      sqlite.run("UPDATE entries SET principal_parts = ? WHERE id = ?", [
        parts,
        id,
      ]);
    }
    const ctx = { sqlite } as unknown as WriterContext;
    copyEntryPrincipalParts(ctx, new Map(reflexives));
    return sqlite
      .query<{ parts: string | null }, []>(
        "SELECT principal_parts AS parts FROM entries ORDER BY id",
      )
      .all()
      .map(({ parts }) => parts);
  };
  const stane = '["stanę","staniesz"]';

  it("gives an entry without a table the forms of the word's other one", () => {
    assert.deepStrictEqual(
      partsAfter([
        [1, "stać", stane],
        [2, "stać", null],
      ]),
      [stane, stane],
    );
  });

  it("gives none where the word has two sets, one of them regular", () => {
    assert.deepStrictEqual(
      partsAfter([
        [1, "тыкать", '["тычу","тычешь"]'],
        [2, "тыкать", "[]"],
        [3, "тыкать", null],
      ]),
      ['["тычу","тычешь"]', "[]", null],
    );
  });

  it("gives none from a verb stressed elsewhere", () => {
    const ponoshu = '["поношу́","поно́сишь"]';
    assert.deepStrictEqual(
      partsAfter([
        [1, "поноси́ть", ponoshu],
        [2, "поно́сить", null],
      ]),
      [ponoshu, null],
    );
  });

  it("gives a verb its reflexive's, where only that has a table", () => {
    const znajde = '["znajdę","znajdziesz","znalazł"]';
    assert.deepStrictEqual(
      partsAfter(
        [
          [1, "znaleźć", null],
          [2, "znaleźć się", znajde],
        ],
        [[2, "znaleźć"]],
      ),
      [znajde, znajde],
    );
  });
});
