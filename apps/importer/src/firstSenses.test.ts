import { assert, describe, it } from "@effect/vitest";
import { createDictionaryFile } from "@dict/core/DictionaryDb";
import { languageCodes } from "@dict/core/language";
import { FormSource } from "@dict/core/schema";
import { loadFirstSenses, parseFirstSenses } from "./firstSenses.ts";
import type { WriterContext } from "./output/passes/context.ts";
import type { LanguageRules } from "./transform/languages.ts";
import { putFirstSenses } from "./output/passes/firstSenses.ts";

/** A file with `entries`: [lemma, pos, senses]. */
const file = (
  entries: ReadonlyArray<
    readonly [lemma: string, pos: string, senses: ReadonlyArray<string>]
  >,
) => {
  const { $client } = createDictionaryFile(":memory:");
  entries.forEach(([lemma, pos, senses], i) => {
    $client.run(
      "INSERT INTO entries VALUES (?, ?, ?, ?, 0, 0, NULL, NULL, NULL, NULL, NULL)",
      [i + 1, lemma, pos, pos.toLowerCase()],
    );
    $client.run("INSERT INTO forms (form, entry_id, source) VALUES (?, ?, ?)", [
      lemma,
      i + 1,
      FormSource.Lemma,
    ]);
    senses.forEach((gloss, idx) =>
      $client.run(
        "INSERT INTO senses (entry_id, idx, glosses) VALUES (?, ?, ?)",
        [i + 1, idx, JSON.stringify([gloss])],
      ),
    );
  });
  return $client;
};

const run = (
  sqlite: WriterContext["sqlite"],
  text: string,
  prepositionNotes?: LanguageRules["prepositionNotes"],
) => {
  const counts = { firstSensesUnmatched: 0 };
  putFirstSenses(
    { sqlite, counts } as unknown as WriterContext,
    parseFirstSenses(text, "test"),
    { prepositionNotes } as unknown as LanguageRules,
  );
  return {
    unmatched: counts.firstSensesUnmatched,
    senses: sqlite
      .query<{ lemma: string; pos: string; glosses: string }, []>(
        `SELECT e.lemma, e.pos, group_concat(s.glosses ->> 0, ' | ' ORDER BY s.idx) AS glosses
         FROM entries e JOIN senses s ON s.entry_id = e.id
         JOIN forms f ON f.entry_id = e.id AND f.form = e.lemma
         GROUP BY e.id ORDER BY e.id`,
      )
      .all()
      .map((row) => `${row.lemma} ${row.pos}: ${row.glosses}`),
  };
};

describe("firstSenses.tsv", () => {
  it("puts the sense it names first, the others after it in their order", () => {
    const sqlite = file([
      ["fête", "NOUN", ["holidays", "feast", "party", "fair"]],
    ]);
    assert.deepStrictEqual(run(sqlite, "fête\tNOUN\tpart"), {
      unmatched: 0,
      senses: ["fête NOUN: party | holidays | feast | fair"],
    });
  });

  it("puts the entry with the sense in the place of the word's first of that kind", () => {
    const sqlite = file([
      ["pie", "VERB", ["to chirp"]],
      ["pie", "NOUN", ["pie"]],
      ["pie", "NOUN", ["stand", "foot"]],
    ]);
    assert.deepStrictEqual(run(sqlite, "pie\tNOUN\tfoot").senses, [
      "pie VERB: to chirp",
      "pie NOUN: foot | stand",
      "pie NOUN: pie",
    ]);
  });

  it("takes a sense written whole before one that starts so", () => {
    const sqlite = file([["inodoro", "NOUN", ["toilet bowl", "toilet"]]]);
    assert.deepStrictEqual(run(sqlite, "inodoro\tNOUN\ttoilet").senses, [
      "inodoro NOUN: toilet | toilet bowl",
    ]);
  });

  it("finds what a made word means after how it is made", () => {
    const sqlite = file([
      [
        "кращий",
        "ADJ",
        [
          "comparative degree of красивий: beautiful",
          "comparative degree of добрий: better",
        ],
      ],
    ]);
    assert.deepStrictEqual(run(sqlite, "кращий\tADJ\tbetter"), {
      unmatched: 0,
      senses: [
        "кращий ADJ: comparative degree of добрий: better | comparative degree of красивий: beautiful",
      ],
    });
  });

  it("counts a line whose sense is gone", () => {
    const sqlite = file([["pie", "NOUN", ["pie"]]]);
    assert.deepStrictEqual(run(sqlite, "pie\tNOUN\tfoot"), {
      unmatched: 1,
      senses: ["pie NOUN: pie"],
    });
  });

  it("notes the prepositions a sense is meant with, and moves nothing", () => {
    const sqlite = file([
      ["wyjść", "VERB", ["to walk out", "to exceed", "to get married"]],
    ]);
    assert.deepStrictEqual(
      run(
        sqlite,
        "wyjść\tVERB\tto get married\tza+acc\nwyjść\tVERB\tto exceed\tpoza|nad+acc\nwyjść\tVERB\tto exceed\tprzed",
      ),
      {
        unmatched: 0,
        senses: ["wyjść VERB: to walk out | to exceed | to get married"],
      },
    );
    assert.deepStrictEqual(
      sqlite
        .query<{ takes: string | null }, []>(
          "SELECT takes FROM senses ORDER BY idx",
        )
        .all()
        .map(({ takes }) => takes),
      [null, '["poza","nad+acc","przed"]', '["za+acc"]'],
    );
  });

  it("takes a line per preposition besides the word's own, each once", () => {
    const lines = "a\tNOUN\tx\na\tNOUN\ty\tza\na\tNOUN\tz\tna+acc|na+loc";
    assert.strictEqual(parseFirstSenses(lines, "test").length, 3);
    assert.throws(() => parseFirstSenses(`${lines}\na\tNOUN\tw\tza`, "test"));
    assert.throws(() => parseFirstSenses("a\tNOUN\tx\tza + acc", "test"));
  });

  it("refuses a word listed twice, and an unknown part of speech", () => {
    assert.throws(() => parseFirstSenses("a\tNOUN\tx\na\tNOUN\ty", "test"));
    assert.throws(() => parseFirstSenses("a\tNOUNS\tx", "test"));
  });

  it("is well formed for every language", () => {
    for (const code of languageCodes()) loadFirstSenses(code);
  });

  it("finds a sense by its text, not by the note a line added", () => {
    const sqlite = file([["warten", "VERB", ["to wait for", "to wait"]]]);
    const { senses } = run(
      sqlite,
      "warten\tVERB\tto wait\tauf\nwarten\tVERB\tto wait\tmit",
      { prepositions: ["auf", "mit"], optional: [] },
    );
    assert.deepStrictEqual(senses, [
      "warten VERB: to wait for | to wait (with auf, mit)",
    ]);
  });
});
