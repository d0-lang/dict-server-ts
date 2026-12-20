import { assert, describe, it } from "@effect/vitest";
import { createDictionaryFile } from "@dict/core/DictionaryDb";
import { FormSource } from "@dict/core/schema";
import type { WriterContext } from "./context.ts";
import { addParticipleForms } from "./participles.ts";

const ADOPTER = 1;
const PLAIRE = 3;
const ARRIVER = 6;

/**
 * `adopter` (table: `adopté`), the noun `adopté` with its plural, `plaire`
 * (`plu`) and `plus`, an adverb and a noun, and `arriver` with the noun
 * `arrivée`.
 */
const file = () => {
  const db = createDictionaryFile(":memory:");
  const entries: ReadonlyArray<readonly [number, string, string]> = [
    [ADOPTER, "adopter", "VERB"],
    [2, "adopté", "NOUN"],
    [PLAIRE, "plaire", "VERB"],
    [4, "plus", "ADV"],
    [5, "plus", "NOUN"],
    [ARRIVER, "arriver", "VERB"],
    [7, "arrivée", "NOUN"],
  ];
  for (const [id, lemma, pos] of entries) {
    db.$client.run(
      "INSERT INTO entries VALUES (?, ?, ?, ?, 0, 0, NULL, NULL, NULL, NULL, NULL)",
      [id, lemma, pos, pos.toLowerCase()],
    );
  }
  const forms: ReadonlyArray<readonly [string, number, number]> = [
    ["adopter", ADOPTER, FormSource.Lemma],
    ["adopté", ADOPTER, FormSource.Inflection],
    ["adopté", 2, FormSource.Lemma],
    ["adoptés", 2, FormSource.Inflection],
    ["plaire", PLAIRE, FormSource.Lemma],
    ["plu", PLAIRE, FormSource.Inflection],
    ["plus", 4, FormSource.Lemma],
    ["plus", 5, FormSource.Lemma],
    ["arriver", ARRIVER, FormSource.Lemma],
    ["arrivé", ARRIVER, FormSource.Inflection],
    ["arrivée", 7, FormSource.Lemma],
  ];
  for (const row of forms) {
    db.$client.run(
      "INSERT INTO forms (form, entry_id, source) VALUES (?, ?, ?)",
      [...row],
    );
  }
  // The writer's table of out-of-use entries, empty here.
  db.$client.run("CREATE TEMP TABLE out_of_use (id INTEGER PRIMARY KEY)");
  return db.$client;
};

const run = (shared: boolean, outOfUse: ReadonlyArray<number> = []) => {
  const sqlite = file();
  for (const id of outOfUse) {
    sqlite.run("INSERT INTO out_of_use VALUES (?)", [id]);
  }
  addParticipleForms({
    sqlite,
    counts: {},
    participleForms: [
      { form: "adoptés", entryId: ADOPTER },
      { form: "adoptées", entryId: ADOPTER },
      { form: "plus", entryId: PLAIRE },
      { form: "arrivée", entryId: ARRIVER },
    ],
    participlesSharedWithOwn: shared,
  } as unknown as WriterContext);
  return (form: string) =>
    sqlite
      .query<{ id: number }, [string]>(
        "SELECT entry_id AS id FROM forms WHERE form = ? ORDER BY entry_id",
      )
      .all(form)
      .map((row) => row.id);
};

describe("addParticipleForms", () => {
  it("isn't blocked by an out-of-use entry", () => {
    const forms = run(false, [2]);
    assert.deepStrictEqual(forms("adoptés"), [ADOPTER, 2]);
    // a living entry still blocks
    assert.deepStrictEqual(forms("plus"), [4, 5]);
    assert.deepStrictEqual(run(false)("adoptés"), [2]);
  });

  it("adds a declined form only where no other entry has it", () => {
    const reached = run(false);
    assert.deepStrictEqual(reached("adoptées"), [ADOPTER]);
    assert.deepStrictEqual(reached("adoptés"), [2]);
    assert.deepStrictEqual(reached("plus"), [4, 5]);
    assert.deepStrictEqual(reached("arrivée"), [7]);
  });

  it("lets the participle's own noun share it, not another word", () => {
    const reached = run(true);
    assert.deepStrictEqual(reached("adoptés"), [ADOPTER, 2]);
    assert.deepStrictEqual(reached("plus"), [4, 5]);
  });

  it("lets a noun spelled like the declined participle share it", () => {
    const reached = run(true);
    assert.deepStrictEqual(reached("arrivée"), [ARRIVER, 7]);
  });
});
