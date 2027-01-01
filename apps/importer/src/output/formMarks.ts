import type { Database } from "bun:sqlite";
import { lookupKey } from "@dict/core/lookupKey";
import {
  type FormMarks,
  formatMarks,
  marksOf,
  parseMarks,
  UNKNOWN_MARKS,
  withDots,
} from "@dict/core/marks";
import { FormSource, GRAMMAR_SOURCE_POS } from "@dict/core/schema";
import type { MarkedReading } from "../transform/formGrammar.ts";
import type { TransformResult } from "../transform/types.ts";

type MarkedFormRow = {
  readonly form: string;
  readonly id: number;
  readonly source: FormSource;
  readonly lemma: string;
  readonly sourcePos: string;
};

type Ways = Map<string, Array<FormMarks>>;

const add = (ways: Ways, key: string, { marks, reading }: MarkedReading) => {
  const list = ways.get(key) ?? [];
  list.push({ marks, readings: reading === undefined ? [] : [reading] });
  ways.set(key, list);
};

/** The cases in `grammar`, without labels of forms that have none (`=pass ptcp`). */
const casesOf = (grammar: string | null): ReadonlyArray<string> =>
  grammar?.split(", ").filter((reading) => !reading.startsWith("=")) ?? [];

/**
 * `forms.marks` (`import.markedForms`): how each form is said, collected from
 * the dump's lines and written once every form is in place, before their
 * spelling variants copy it.
 */
export const makeFormMarks = (sqlite: Database) => {
  /** entry id -> form -> how the entry's own lines write it */
  const ofEntries = new Map<number, Ways>();
  /** form and part of speech -> how the form's own page writes it */
  const ofLinks: Ways = new Map();
  /** form -> how any line writes it */
  const ofForms: Ways = new Map();

  const addToEntry = (id: number, marked: ReadonlyArray<MarkedReading>) => {
    if (marked.length === 0) return;
    const ways = ofEntries.get(id) ?? new Map();
    for (const one of marked) {
      add(ways, one.form, one);
      if (one.marks !== UNKNOWN_MARKS) {
        add(ofForms, one.form, { form: one.form, marks: one.marks });
      }
    }
    ofEntries.set(id, ways);
  };

  /** The forms of entry `from` are `to`'s now, with the ways its lines write them. */
  const move = (from: number, to: number) => {
    const moved = ofEntries.get(from);
    if (moved === undefined || from === to) return;
    const ways = ofEntries.get(to) ?? new Map();
    for (const [form, list] of moved) {
      ways.set(form, [...(ways.get(form) ?? []), ...list]);
    }
    ofEntries.set(to, ways);
    ofEntries.delete(from);
  };

  const addToLinks = ({
    sourcePos,
    marked,
  }: NonNullable<TransformResult["linkMarks"]>) => {
    for (const one of marked) {
      if (one.marks === UNKNOWN_MARKS) continue;
      add(ofLinks, `${one.form}\u0000${sourcePos}`, one);
      add(ofForms, one.form, { form: one.form, marks: one.marks });
    }
  };

  /**
   * A form's marks, from the first of these that has them:
   *
   * 1. the entry's own table, and for its headword that as shown (`рука́`);
   * 2. for the headword written without its optional letters (`еще` of
   *    `ещё`), the headword;
   * 3. for a form its own page links here, that page, but not where the form
   *    is only a plain spelling of another the entry has (`шел` of `шёл`),
   *    which gives it its marks (`markVariants`);
   * 4. for a line of the grammar file, whose forms may be written plainly
   *    (`моего`), any line, if all write it alike.
   */
  const write = (optionalLetters: ReadonlyArray<readonly [string, string]>) => {
    const plain = (word: string) =>
      optionalLetters.reduce((w, [from, to]) => w.replaceAll(from, to), word);
    const update = sqlite.prepare(
      "UPDATE forms SET marks = ?3 WHERE form = ?1 AND entry_id = ?2",
    );
    const rows = sqlite
      .query<MarkedFormRow, []>(
        `SELECT f.form, f.entry_id AS id, f.source, e.lemma, e.source_pos AS sourcePos
         FROM forms f JOIN entries e ON e.id = f.entry_id
         WHERE instr(f.form, ' ') = 0`,
      )
      .all();
    const plainSpellings = new Set(
      rows.flatMap(({ form, id }) =>
        plain(form) === form ? [] : [`${id}\u0000${plain(form)}`],
      ),
    );
    const waysOf = (row: MarkedFormRow): ReadonlyArray<FormMarks> => {
      const { form, id, source, lemma, sourcePos } = row;
      const key = lookupKey(lemma);
      const headword = marksOf(lemma);
      const shown =
        headword === undefined ? [] : [{ marks: headword, readings: [] }];
      const own = [
        ...(ofEntries.get(id)?.get(form) ?? []),
        ...(key === form ? shown : []),
      ];
      const known = own.filter(({ marks }) => marks !== UNKNOWN_MARKS);
      if (known.length > 0) {
        // One that names no case is said of them all.
        return known.some(({ readings }) => readings.length === 0)
          ? known
          : own;
      }
      if (key !== form && plain(key) === form) {
        return shown.map((way) => ({
          ...way,
          marks: withDots(way.marks, key),
        }));
      }
      const linked = ofLinks.get(`${form}\u0000${sourcePos}`);
      if (source === FormSource.FormOf && linked !== undefined) {
        return plainSpellings.has(`${id}\u0000${form}`) ? [] : linked;
      }
      if (sourcePos === GRAMMAR_SOURCE_POS) {
        const any = ofForms.get(form) ?? [];
        if (new Set(any.map(({ marks }) => marks)).size === 1) return any;
      }
      const alone = marksOf(form);
      return alone === undefined ? [] : [{ marks: alone, readings: [] }];
    };
    for (const row of rows) {
      const ways = waysOf(row);
      if (ways.length > 0) update.run(row.form, row.id, formatMarks(ways));
    }
  };

  return { addToEntry, addToLinks, move, write };
};

/**
 * The marks of a form written with `plain` for `letter` (`еще` for `ещё`),
 * which has its dots besides. A row that is both (`жены`, `gen sg`, and
 * `жёны`, `nom pl`, of one word) is said in either way, and where the plain
 * one's stress is unknown, that is one of the ways.
 */
export const markVariants = (
  sqlite: Database,
  letter: string,
  plain: string,
) => {
  const rows = sqlite
    .query<
      {
        full: string;
        form: string;
        id: number;
        marks: string;
        own: string | null;
        fullGrammar: string | null;
        grammar: string | null;
      },
      [string, string]
    >(
      `SELECT o.form AS full, f.form, f.entry_id AS id, o.marks, f.marks AS own,
         o.grammar AS fullGrammar, f.grammar
       FROM forms o JOIN forms f
         ON f.form = replace(o.form, ?1, ?2) AND f.entry_id = o.entry_id
       WHERE instr(o.form, ?1) > 0 AND o.marks IS NOT NULL`,
    )
    .all(letter, plain);
  const merged = new Map<
    string,
    {
      form: string;
      id: number;
      ways: Array<FormMarks>;
      /** What the plain form is when its stress is unknown, without what the other is. */
      unknown: Set<string>;
    }
  >();
  // Read before the variant takes the other's grammar.
  const waysOf = (text: string, grammar: string | null) =>
    parseMarks(text).map((way) =>
      way.readings.length > 0 || grammar === null
        ? way
        : { ...way, readings: grammar.split(", ") },
    );
  for (const { full, form, id, marks, own, fullGrammar, grammar } of rows) {
    const key = `${id}\u0000${form}`;
    const target = merged.get(key) ?? {
      form,
      id,
      ways: own === null ? [] : waysOf(own, grammar),
      unknown: new Set(own === null ? casesOf(grammar) : []),
    };
    for (const reading of casesOf(fullGrammar)) {
      target.unknown.delete(reading);
    }
    for (const way of waysOf(marks, fullGrammar)) {
      target.ways.push({ ...way, marks: withDots(way.marks, full) });
    }
    merged.set(key, target);
  }
  const update = sqlite.prepare(
    "UPDATE forms SET marks = ?3 WHERE form = ?1 AND entry_id = ?2",
  );
  for (const { form, id, ways, unknown } of merged.values()) {
    if (unknown.size > 0) {
      ways.push({ marks: UNKNOWN_MARKS, readings: [...unknown] });
    }
    update.run(form, id, formatMarks(ways));
  }
};
