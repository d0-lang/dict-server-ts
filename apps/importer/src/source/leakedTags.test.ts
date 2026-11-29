import { assert, describe, it } from "@effect/vitest";
import { parseLine, type WiktextractEntry } from "./wiktextract.ts";

/** The tags an extract line keeps, sense by sense. */
const tagsOf = (entry: object) =>
  (
    parseLine(
      JSON.stringify({ word: "x", pos: "noun", lang_code: "de", ...entry }),
      "de",
    ) as WiktextractEntry
  ).senses?.map((sense) => sense.tags);

const sense = { glosses: ["pony"], tags: ["obsolete", "neuter"] };

describe("leaked out-of-use tags", () => {
  it("drops a tag nothing backs (`das Pony`, `merito`)", () => {
    assert.deepStrictEqual(
      tagsOf({
        head_templates: [{ name: "de-noun", args: { "1": "n:m[obsolete]" } }],
        senses: [sense],
      }),
      [["neuter"]],
    );
  });

  it("keeps a tag the sense's label or gloss says", () => {
    const senses = [
      { ...sense, raw_glosses: ["(obsolete) pony"] },
      {
        glosses: ["monial"],
        tags: ["archaic"],
        raw_glosses: ["(now rare) monial"],
      },
      { glosses: ["Archaic spelling of y"], tags: ["archaic"] },
    ];
    assert.deepStrictEqual(
      tagsOf({ senses }),
      senses.map((s) => s.tags),
    );
  });

  it("keeps a tag a term label on the headword line gives", () => {
    assert.deepStrictEqual(
      tagsOf({
        head_templates: [{ name: "tlb", args: { "1": "it", "2": "obsolete" } }],
        senses: [sense],
      }),
      [sense.tags],
    );
  });

  it("keeps a tag a label's category backs, where no sense explains it (`чаяти`)", () => {
    const line = (categories: Array<string>, senses: Array<object>) =>
      tagsOf({ categories, senses });
    assert.deepStrictEqual(
      line(["Ukrainian terms with archaic senses"], [sense]),
      [sense.tags],
    );
    assert.deepStrictEqual(
      line(
        ["Polish terms with obsolete senses"],
        [{ ...sense, raw_glosses: ["(obsolete) pony"] }, sense],
      ),
      [sense.tags, ["neuter"]],
    );
  });

  it("drops a tag only a term label's category backs, as those spill over (`zdeb`)", () => {
    assert.deepStrictEqual(
      tagsOf({ categories: ["Polish obsolete terms"], senses: [sense] }),
      [["neuter"]],
    );
  });

  it("keeps a superseded spelling's tag (`Ausschuß`)", () => {
    const spelling = {
      glosses: [
        "Formerly standard spelling of Ausschuss which was deprecated in the spelling reform",
      ],
      tags: ["alt-of", "archaic"],
    };
    assert.deepStrictEqual(tagsOf({ senses: [spelling] }), [spelling.tags]);
  });
});
