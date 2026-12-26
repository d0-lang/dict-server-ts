/** In-memory dictionaries for the lookup tests, and the helpers they use. */
import {
  createDictionaryFile,
  type DictionaryDb,
} from "@dict/core/DictionaryDb";
import { type Language, readPairLanguage } from "@dict/core/language";
import { caseClass, lookupKey } from "@dict/core/lookupKey";
import { FormSource, type UdPos } from "@dict/core/schema";
import {
  CONSTRUCTION_SOURCE_POS,
  constructionEntries,
  patternEntries,
  pronounForms,
  readConstructions,
  verbFormEntries,
} from "@dict/core/constructions";
import type { LookupEntry } from "../common/entries.ts";
import { pronounLines } from "../spaced/constructions.ts";
import { lookupWord } from "../lookup.ts";

/** The pair's language record, read once, as the server does at startup. */
const languages = new Map<string, Language>();

export const languageOf = (pair: string): Language => {
  let language = languages.get(pair);
  if (language === undefined) {
    language = readPairLanguage(pair);
    languages.set(pair, language);
  }
  return language;
};

/**
 * A sense: its gloss, and with the parts of speech it is besides its
 * entry's (`senses.also_pos`, JMdict's 番 "number (in a series)": `suffix`),
 * or the prepositions that say it is meant (`senses.takes`: `za+acc`).
 */
export type Sense =
  | string
  | {
      readonly gloss: string;
      readonly alsoPos?: ReadonlyArray<string>;
      readonly takes?: ReadonlyArray<string>;
    };

export type Word = readonly [
  lemma: string,
  pos: UdPos,
  forms?: ReadonlyArray<string>,
  senses?: ReadonlyArray<Sense>,
  sourcePos?: string,
  /** The headword's grammar as a UD feature string, such as `Gender=Masc`. */
  features?: string,
  /** Its reading (`pron.reading`), such as kana for Japanese. */
  reading?: string,
  /** What the lemma and forms are in the grammar (`forms.grammar`), by form. */
  grammar?: Readonly<Record<string, string>>,
  /** The forms learned with the lemma (`entries.principal_parts`): `lieku`, `liku`. */
  principalParts?: ReadonlyArray<string>,
];

/** A dictionary; each sense is one gloss, by default the lemma in brackets. */
/**
 * A grammar-file line that says what the word is in the grammar (`mnie`,
 * `ja:gen, ja:acc`), as the importer writes it.
 */
export const grammarLine = (
  lemma: string,
  pos: UdPos,
  grammar: string,
): Word => [
  lemma,
  pos,
  [],
  [`[${lemma}]`],
  "grammar",
  undefined,
  undefined,
  { [lemma]: grammar },
];

export const dictionary = (words: ReadonlyArray<Word>): DictionaryDb => {
  const db = createDictionaryFile(":memory:");
  words.forEach(
    (
      [
        lemma,
        pos,
        forms = [],
        glosses = [`[${lemma}]`],
        sourcePos = "",
        features,
        reading,
        grammar = {},
        principalParts,
      ],
      i,
    ) => {
      const id = i + 1;
      db.$client.run(
        "INSERT INTO entries VALUES (?, ?, ?, ?, 0, ?, ?, NULL, NULL, NULL, ?)",
        [
          id,
          lemma,
          pos,
          sourcePos,
          caseClass(lemma),
          features ?? null,
          principalParts === undefined ? null : JSON.stringify(principalParts),
        ],
      );
      if (reading !== undefined) {
        db.$client.run(
          "INSERT INTO pronunciations VALUES (?, 0, 'reading', ?)",
          [id, reading],
        );
      }
      glosses.forEach((sense, idx) =>
        db.$client.run(
          "INSERT INTO senses (entry_id, idx, glosses, also_pos, takes) VALUES (?, ?, ?, ?, ?)",
          typeof sense === "string"
            ? [id, idx, JSON.stringify([sense]), null, null]
            : [
                id,
                idx,
                JSON.stringify([sense.gloss]),
                sense.alsoPos === undefined
                  ? null
                  : JSON.stringify(sense.alsoPos),
                sense.takes === undefined ? null : JSON.stringify(sense.takes),
              ],
        ),
      );
      for (const [form, source] of [
        [lemma, FormSource.Lemma],
        ...forms.map((form) => [form, FormSource.Inflection] as const),
      ] as const) {
        db.$client.run(
          "INSERT OR IGNORE INTO forms (form, entry_id, source, grammar) VALUES (?, ?, ?, ?)",
          [lookupKey(form), id, source, grammar[form] ?? null],
        );
      }
    },
  );
  return db;
};

/**
 * `db` with the language's construction cards (`languages/<code>/
 * constructions.toml`), written as the importer writes them.
 */
export const withConstructions = (
  db: DictionaryDb,
  code: string,
): DictionaryDb => {
  const file = readConstructions(code);
  if (file === undefined) return db;
  const settings = readPairLanguage(`${code}_en`).formGrammar;
  const slotForm = pronounForms(
    file,
    pronounLines(db, new Set(Object.values(settings?.numbers ?? {}))),
  );
  let id =
    db.$client
      .query<{ id: number }, []>("SELECT max(id) AS id FROM entries")
      .get()?.id ?? 0;
  for (const entry of [
    ...constructionEntries(file, slotForm),
    ...verbFormEntries(file),
    ...patternEntries(file),
  ]) {
    id++;
    db.$client.run(
      "INSERT INTO entries VALUES (?, ?, 'X', ?, 0, ?, NULL, NULL, NULL, NULL, NULL)",
      [id, entry.lemma, CONSTRUCTION_SOURCE_POS, caseClass(entry.lemma)],
    );
    entry.senses.forEach((sense, idx) =>
      db.$client.run(
        "INSERT INTO senses (entry_id, idx, glosses, examples) VALUES (?, ?, ?, ?)",
        [
          id,
          idx,
          JSON.stringify(sense.glosses),
          sense.examples !== undefined ? JSON.stringify(sense.examples) : null,
        ],
      ),
    );
    db.$client.run(
      "INSERT OR IGNORE INTO forms (form, entry_id, source) VALUES (?, ?, ?)",
      [lookupKey(entry.key ?? entry.lemma), id, FormSource.Lemma],
    );
  }
  return db;
};

/**
 * `db` with archaic words' forms that words in use share (`archaic_forms`),
 * as the importer writes them: the form, then the archaic entry's lemma.
 */
export const withArchaicForms = (
  db: DictionaryDb,
  forms: ReadonlyArray<readonly [form: string, lemma: string]>,
): DictionaryDb => {
  for (const [form, lemma] of forms) {
    db.$client.run(
      "INSERT INTO archaic_forms (form, entry_id) SELECT ?, id FROM entries WHERE lemma = ?",
      [lookupKey(form), lemma],
    );
  }
  return db;
};

export const lemmas = (
  db: DictionaryDb,
  pair: string,
  word: string,
  context?: string,
  at?: number,
) =>
  lookupWord(db, languageOf(pair), word, context, at).entries.map(
    (entry) => entry.lemma,
  );

const cardOf = (entry: LookupEntry | undefined) =>
  entry?.match === undefined || entry.pos !== "X"
    ? undefined
    : {
        lemma: entry.lemma,
        gloss: entry.senses[0]!.glosses[0],
        match: entry.match,
      };

/**
 * The construction card shown first for `word` in `context`, with its gloss
 * and match; undefined when the first entry isn't a card.
 */
export const firstCard = (
  db: DictionaryDb,
  pair: string,
  word: string,
  context: string,
) => {
  const [first] = lookupWord(db, languageOf(pair), word, context).entries;
  return cardOf(first);
};

/** The card shown second, after the word's own first entry: one of its uses. */
export const useCard = (
  db: DictionaryDb,
  pair: string,
  word: string,
  context: string,
) => {
  const [first, second] = lookupWord(
    db,
    languageOf(pair),
    word,
    context,
  ).entries;
  return cardOf(first) === undefined ? cardOf(second) : undefined;
};
