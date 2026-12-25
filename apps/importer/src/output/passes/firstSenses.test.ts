import { assert, describe, it } from "@effect/vitest";
import { createDictionaryFile } from "@dict/core/DictionaryDb";
import { putInSenseOrder } from "./firstSenses.ts";
import type { WriterContext } from "./context.ts";

describe("putInSenseOrder", () => {
  it("gives a word's entries the order of the supplement's senses (今)", () => {
    const { $client: sqlite } = createDictionaryFile(":memory:");
    const words = [
      ["今", "ADV", "another; more"],
      ["今", "NOUN", "now"],
      ["空", "NOUN", "sky"],
      ["今", "X", "the present"],
    ] as const;
    words.forEach(([lemma, pos, gloss], i) => {
      sqlite.run(
        "INSERT INTO entries (id, lemma, pos, source_pos, etymology, case_class) VALUES (?, ?, ?, ?, 0, 0)",
        [i + 1, lemma, pos, pos.toLowerCase()],
      );
      sqlite.run(
        "INSERT INTO senses (entry_id, idx, glosses) VALUES (?, 0, ?)",
        [i + 1, JSON.stringify([gloss])],
      );
    });
    // 9 is an entry a later pass took out.
    putInSenseOrder({ sqlite } as WriterContext, [[2, 9, 4, 1]]);
    assert.deepStrictEqual(
      sqlite
        .query(
          "SELECT e.id, e.pos, s.glosses ->> 0 AS gloss FROM entries e JOIN senses s ON s.entry_id = e.id ORDER BY e.id",
        )
        .all(),
      [
        { id: 1, pos: "NOUN", gloss: "now" },
        { id: 2, pos: "X", gloss: "the present" },
        { id: 3, pos: "NOUN", gloss: "sky" },
        { id: 4, pos: "ADV", gloss: "another; more" },
      ],
    );
  });
});
