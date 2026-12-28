import { assert, describe, it } from "@effect/vitest";
import { lookupWord } from "./lookup.ts";
import { dictionary, languageOf } from "./testing/dictionary.ts";

describe("Polish verbs with their key forms", () => {
  const verb = (
    lemma: string,
    gloss: string,
    aspect: string,
    parts: ReadonlyArray<string>,
    forms: ReadonlyArray<string> = [],
  ) =>
    [
      lemma,
      "VERB",
      forms,
      [gloss],
      "verb",
      `Aspect=${aspect}`,
      undefined,
      undefined,
      parts,
    ] as const;
  const db = dictionary([
    verb("wysłać", "to send", "Perf", ["wyślę", "wyślesz"]),
    verb("wysłać", "to line", "Perf", ["wyścielę", "wyścielesz"]),
    verb("bać się", "to be afraid", "Imp", ["boję", "boisz"], ["boję"]),
  ]);
  const heads = (word: string) =>
    lookupWord(db, languageOf("pl_en"), word).entries.map((e) => [
      e.lemma,
      e.senses.map(({ glosses }) => glosses[0]),
    ]);

  it("keeps two verbs of one infinitive apart by their forms", () => {
    assert.deepStrictEqual(heads("wysłać"), [
      ["wysłać (wyślę, wyślesz)", ["to send"]],
      ["wysłać (wyścielę, wyścielesz)", ["to line"]],
    ]);
  });

  it("finds a headword with its forms, a reflexive's too", () => {
    assert.deepStrictEqual(heads("wysłać (wyścielę, wyścielesz)"), [
      ["wysłać (wyścielę, wyścielesz)", ["to line"]],
    ]);
    assert.deepStrictEqual(heads("bać się (boję, boisz)"), [
      ["bać się (boję, boisz)", ["to be afraid"]],
    ]);
  });

  it("links a form's card to the verb that has the form", () => {
    const stac = dictionary([
      verb("stać", "to stand", "Imp", ["stoję", "stoisz"], ["stoi", "stał"]),
      verb(
        "stać",
        "to become",
        "Perf",
        ["stanę", "staniesz"],
        ["stał", "stanie"],
      ),
      ["stoi", "VERB", [], ["stands"], "grammar"],
      ["stał", "VERB", [], ["stood"], "grammar"],
      ["stanie", "NOUN", [], ["standing"], "noun"],
    ]);
    stac.$client.run(
      "UPDATE senses SET see = '[\"stać\"]' WHERE entry_id IN (3, 4, 5)",
    );
    const see = (word: string) =>
      lookupWord(stac, languageOf("pl_en"), word).entries.find(
        ({ lemma }) => lemma === word,
      )?.senses[0]?.see;
    assert.deepStrictEqual(see("stoi"), ["stać (stoję, stoisz)"]);
    // both verbs' past, and a noun spelled like a form of one
    for (const word of ["stał", "stanie"]) {
      assert.deepStrictEqual(see(word), [
        "stać (stoję, stoisz)",
        "stać (stanę, staniesz)",
      ]);
    }
  });
});
