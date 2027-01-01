import { assert, describe, it } from "@effect/vitest";
import { createDictionaryFile } from "@dict/core/DictionaryDb";
import { FormSource } from "@dict/core/schema";
import type { WriterContext } from "./context.ts";
import { dropMistakenLinks } from "./mistakenLinks.ts";

type Word = readonly [lemma: string, pos: string, forms: ReadonlyArray<string>];
type Link = readonly [form: string, lemma: string, pos: string];

/** The links left of `links`, in a file with `words`. */
const left = (words: ReadonlyArray<Word>, links: ReadonlyArray<Link>) => {
  const sqlite = createDictionaryFile(":memory:").$client;
  words.forEach(([lemma, pos, forms], id) => {
    sqlite.run(
      "INSERT INTO entries (id, lemma, pos, source_pos, etymology, case_class) VALUES (?, ?, ?, ?, 0, 0)",
      [id, lemma, pos.toUpperCase(), pos],
    );
    const insert = (form: string, source: number) =>
      sqlite.run(
        "INSERT INTO forms (form, entry_id, source) VALUES (?, ?, ?)",
        [form, id, source],
      );
    insert(lemma, FormSource.Lemma);
    for (const form of forms) insert(form, FormSource.Inflection);
  });
  sqlite.run(
    "CREATE TEMP TABLE form_of_pending (form TEXT, lemma TEXT, source_pos TEXT, pointer INTEGER, marked INTEGER)",
  );
  for (const link of links) {
    sqlite.run("INSERT INTO form_of_pending VALUES (?, ?, ?, 0, 0)", [...link]);
  }
  const dropped = dropMistakenLinks({ sqlite } as WriterContext);
  const rest = sqlite
    .query<{ link: string }, []>(
      "SELECT form || ' -> ' || lemma AS link FROM form_of_pending",
    )
    .all()
    .map(({ link }) => link);
  assert.strictEqual(dropped, links.length - rest.length);
  return rest;
};

describe("a link copied from another word's page", () => {
  it("is dropped where the named word has that form of its own", () => {
    assert.deepStrictEqual(
      left(
        [
          ["wachstumsrate", "noun", ["wachstumsraten"]],
          ["inflationsrate", "noun", ["inflationsraten"]],
        ],
        [
          ["wachstumsraten", "inflationsrate", "noun"],
          ["inflationsraten", "inflationsrate", "noun"],
        ],
      ),
      ["inflationsraten -> inflationsrate"],
    );
  });

  it("is dropped for both forms of one page", () => {
    assert.deepStrictEqual(
      left(
        [
          ["fatigué", "adj", ["fatiguée", "fatigués", "fatiguées"]],
          ["parlé", "adj", ["parlée", "parlés", "parlées"]],
        ],
        [
          ["fatiguée", "parlé", "verb"],
          ["fatiguées", "parlé", "verb"],
          ["parlée", "parlé", "verb"],
          ["parlées", "parlé", "verb"],
        ],
      ),
      ["parlée -> parlé", "parlées -> parlé"],
    );
  });
});

describe("a link is kept", () => {
  const keeps = (
    what: string,
    words: ReadonlyArray<Word>,
    links: ReadonlyArray<Link>,
  ) =>
    it(what, () => {
      assert.deepStrictEqual(
        left(words, links),
        links.map(([form, lemma]) => `${form} -> ${lemma}`),
      );
    });

  keeps(
    "to a word without that form",
    [
      ["meist", "adj", ["meiste"]],
      ["viel", "adj", ["mehr"]],
    ],
    [["meiste", "viel", "adj"]],
  );
  keeps(
    "from a form of no other word",
    [["aller", "verb", ["allons"]]],
    [["vais", "aller", "verb"]],
  );
  keeps(
    "to a word with the same first letter",
    [
      ["wyląg", "noun", ["wylągu"]],
      ["wylęg", "noun", ["wylęgu"]],
    ],
    [["wylęgu", "wyląg", "noun"]],
  );
  keeps(
    "where a prefix is the difference (`gedachte`, of `gedacht`)",
    [
      ["gedenken", "verb", ["gedachte"]],
      ["denken", "verb", ["dachte"]],
    ],
    [["gedachte", "denken", "verb"]],
  );
  keeps(
    "between two spellings of one word",
    [
      ["chauffeur", "noun", ["chauffeure"]],
      ["schofför", "noun", ["schofföre"]],
    ],
    [
      ["chauffeur", "schofför", "noun"],
      ["chauffeure", "schofför", "noun"],
    ],
  );
  keeps(
    "where more forms of the word name the other",
    [
      ["smuovere", "verb", ["smosse", "smossi", "smosso"]],
      ["commuovere", "verb", ["commosse", "commossi", "commosso"]],
    ],
    [
      ["smosse", "commuovere", "verb"],
      ["smossi", "commuovere", "verb"],
      ["smosso", "commuovere", "verb"],
    ],
  );
});
