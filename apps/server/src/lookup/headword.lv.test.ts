import { assert, describe, it } from "@effect/vitest";
import { lookupWord } from "./lookup.ts";
import { dictionary, languageOf } from "./testing/dictionary.ts";
import { latvian } from "./testing/latvian.ts";

const labels = (word: string) =>
  lookupWord(latvian, languageOf("lv_en"), word).entries.map((e) => [
    e.lemma,
    e.labels,
  ]);

describe("Latvian headwords", () => {
  it("labels a spelled word with what it is, before its gender", () => {
    assert.deepStrictEqual(labels("zupiņu"), [["zupiņa", ["dim", "f"]]]);
    assert.deepStrictEqual(labels("palikušas"), [["palicis", ["-is"]]]);
    assert.deepStrictEqual(labels("runāšanas"), [["runāšana", ["vn", "f"]]]);
  });
});

describe("Latvian declensions and conjugations", () => {
  const db = dictionary([
    ["galds", "NOUN", [], ["table"], "noun", "Gender=Masc|NounClass=Decl1"],
    ["sirds", "NOUN", [], ["heart"], "noun", "Gender=Fem|NounClass=Decl6"],
    ["akmens", "NOUN", [], ["stone"], "noun", "Gender=Masc|NounClass=Decl2"],
    ["brālis", "NOUN", [], ["brother"], "noun", "Gender=Masc|NounClass=Decl2"],
    ["puika", "NOUN", [], ["boy"], "noun", "Gender=Masc|NounClass=Decl4"],
    [
      "ļaudis",
      "NOUN",
      [],
      ["people"],
      "noun",
      "Gender=Masc|NounClass=Decl6|Number=Ptan",
    ],
    ["kanu", "NOUN", [], ["canoe"], "noun", "Gender=Masc|NounClass=Indecl"],
    [
      "tikšanās",
      "NOUN",
      [],
      ["meeting"],
      "noun",
      "Gender=Fem|NounClass=ReflDecl",
    ],
    ["māja", "NOUN", [], ["house"], "noun", "Gender=Fem"],
    ["runāt", "VERB", [], ["to speak"], "verb", "VerbClass=Conj2"],
    ["vērtēt", "VERB", [], ["to rate"], "verb", "VerbClass=Conj2"],
    ["redzēt", "VERB", [], ["to see"], "verb", "VerbClass=Conj3"],
    [
      "likt",
      "VERB",
      [],
      ["to put"],
      "verb",
      "VerbClass=Conj1",
      undefined,
      undefined,
      ["lieku", "liku"],
    ],
  ]);
  const head = (pair: string, word: string) =>
    lookupWord(db, languageOf(pair), word).entries.map((e) => [
      e.lemma,
      e.labels ?? [],
    ]);

  it("labels a noun only where its ending doesn't tell its declension or gender", () => {
    assert.deepStrictEqual(head("lv_en", "galds"), [["galds", []]]);
    assert.deepStrictEqual(head("lv_en", "sirds"), [["sirds", ["6th decl"]]]);
    assert.deepStrictEqual(head("lv_en", "akmens"), [["akmens", ["2nd decl"]]]);
    assert.deepStrictEqual(head("lv_en", "brālis"), [["brālis", []]]);
    assert.deepStrictEqual(head("lv_en", "puika"), [["puika", ["m"]]]);
    assert.deepStrictEqual(head("lv_en", "ļaudis"), [
      ["ļaudis", ["6th decl", "m", "pl"]],
    ]);
    assert.deepStrictEqual(head("lv_en", "kanu"), [["kanu", ["indecl", "m"]]]);
    assert.deepStrictEqual(head("lv_en", "tikšanās"), [
      ["tikšanās", ["refl noun"]],
    ]);
    // Without a declension, the gender shows as before.
    assert.deepStrictEqual(head("lv_en", "māja"), [["māja", ["f"]]]);
  });

  it("labels a verb's conjugation where its ending shares two, and shows a 1st-conjugation verb's present and past", () => {
    assert.deepStrictEqual(head("lv_en", "runāt"), [["runāt", ["2nd conj"]]]);
    assert.deepStrictEqual(head("lv_en", "redzēt"), [["redzēt", ["3rd conj"]]]);
    assert.deepStrictEqual(head("lv_en", "likt"), [["likt (lieku, liku)", []]]);
  });

  it("names a verb with its present and past where a sense points at it, and finds it so", () => {
    const pointing = dictionary([
      ["iesēt", "VERB", [], ["[sow in]"], "verb", "VerbClass=Conj1"],
      [
        "likt",
        "VERB",
        [],
        ["to put"],
        "verb",
        "VerbClass=Conj1",
        undefined,
        undefined,
        ["lieku", "liku"],
      ],
    ]);
    pointing.$client.run("UPDATE senses SET see = ? WHERE entry_id = 1", [
      JSON.stringify(["likt"]),
    ]);
    const lv = languageOf("lv_en");
    assert.deepStrictEqual(
      lookupWord(pointing, lv, "iesēt").entries[0]?.senses,
      [{ glosses: ["[sow in]"], see: ["likt (lieku, liku)"] }],
    );
    assert.deepStrictEqual(
      lookupWord(pointing, lv, "likt (lieku, liku)").entries.map(
        (e) => e.lemma,
      ),
      ["likt (lieku, liku)"],
    );
  });

  it("spells them as Latvian dictionaries do in lv_lv", () => {
    assert.deepStrictEqual(head("lv_lv", "ļaudis"), [
      ["ļaudis", ["6. dekl.", "v.", "dsk."]],
    ]);
    assert.deepStrictEqual(head("lv_lv", "vērtēt"), [["vērtēt", ["2. konj."]]]);
  });
});
