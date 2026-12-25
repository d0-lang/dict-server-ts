import type { Database } from "bun:sqlite";
import { lookupKey } from "@dict/core/lookupKey";
import { CaseClass, FormSource } from "@dict/core/schema";

/**
 * Word counts into the finished file (`supplements`: `frequencywords`): each
 * entry's `frequency`, how often its word occurs, with the `form_count` that
 * is spread over. Counts belong to spellings, and spellings are shared (`как` is
 * "how" and the genitive plural of `ка́ка` "poo"), so an entry's frequency is
 * estimated from its forms:
 *
 * - A form is the entry's own when every other entry with it is the same word:
 *   the same headword, and, for the headword's own spelling, the same part of
 *   speech too (the noun `главный` "chief" declines as the adjective, but the
 *   particle `уж` is not the snake `уж`), a grammar-file line that points
 *   at it (`мог` → `мочь`), or one of its reflexives (`reflexiveVerbs`: `cree`
 *   is `creer`'s, though `creerse` has it too). Own forms count whole.
 * - A shared form's count goes to its entries by their evidence: the count of
 *   their own forms, or, for an entry with none that occur, its headword's
 *   count. So
 *   `ка́ка` gets almost none of `как`, and the noun `Ganze` (whose forms are
 *   all forms of `ganz`) most of `ganze`.
 *
 * Entries of several words get none: the counts are of single words.
 */
export const addFrequencies = (
  sqlite: Database,
  counts: ReadonlyMap<string, number>,
  reflexiveVerbs: ReadonlyMap<number, string> = new Map(),
): void => {
  const count = (key: string) => counts.get(key) ?? 0;

  type Entry = { id: number; key: string; pos: string; lower: boolean };
  const entries = new Map<number, Entry>();
  // Headwords some lowercase entry has.
  const lowercase = new Set<string>();
  for (const row of sqlite
    .query<{ id: number; lemma: string; pos: string; caseClass: number }, []>(
      "SELECT id, lemma, pos, case_class AS caseClass FROM entries",
    )
    .all()) {
    const key = lookupKey(row.lemma);
    if (key.includes(" ")) continue;
    const lower = row.caseClass === CaseClass.Lower;
    entries.set(row.id, { id: row.id, key, pos: row.pos, lower });
    if (lower) lowercase.add(key);
  }

  // The words each entry's senses point at (`→ мочь`).
  const sees = new Map<number, Set<string>>();
  for (const row of sqlite
    .query<{ id: number; see: string }, []>(
      "SELECT entry_id AS id, see FROM senses WHERE see IS NOT NULL",
    )
    .all()) {
    if (!entries.has(row.id)) continue;
    let set = sees.get(row.id);
    if (set === undefined) sees.set(row.id, (set = new Set()));
    for (const word of JSON.parse(row.see) as ReadonlyArray<string>) {
      set.add(lookupKey(word));
    }
  }

  // The forms lookups reach entries by (not an abbreviation without its
  // period, nor a form another entry shows).
  const byForm = new Map<string, Array<number>>();
  const byEntry = new Map<number, Array<string>>();
  // Those the entry's own table lists, not an entry elsewhere ("obsolete
  // spelling of thing").
  const listed = new Map<number, Set<string>>();
  for (const row of sqlite
    .query<{ form: string; id: number; source: FormSource }, []>(
      `SELECT form, entry_id AS id, source FROM forms
       WHERE source NOT IN (${FormSource.Abbreviation}, ${FormSource.Spelled})`,
    )
    .all()) {
    if (!entries.has(row.id)) continue;
    let ids = byForm.get(row.form);
    if (ids === undefined) byForm.set(row.form, (ids = []));
    ids.push(row.id);
    let forms = byEntry.get(row.id);
    if (forms === undefined) byEntry.set(row.id, (forms = []));
    forms.push(row.form);
    if (row.source !== FormSource.Inflection) continue;
    let table = listed.get(row.id);
    if (table === undefined) listed.set(row.id, (table = new Set()));
    table.add(row.form);
  }

  const isOwn = (entry: Entry, form: string) =>
    byForm.get(form)!.every((id) => {
      if (id === entry.id) return true;
      const other = entries.get(id)!;
      if (sees.get(id)?.has(entry.key)) return true;
      if (reflexiveVerbs.get(id) === entry.key) return true;
      return (
        other.key === entry.key &&
        (form !== entry.key || other.pos === entry.pos)
      );
    });

  // Each entry's own forms' count, and, where that is evidence of how
  // common it is, in `own`.
  const ownCounts = new Map<number, number>();
  const own = new Map<number, number>();
  const shared = new Map<number, ReadonlyArray<string>>();
  // Entries whose table lists only forms other entries have too: what they
  // have to themselves is old spellings (the noun `thing` has only `thynge`
  // and the like, and shares `things`).
  const oldSpellings = new Set<number>();
  // Entries with a form to themselves, even one that never occurs.
  const ownForm = new Set<number>();
  for (const entry of entries.values()) {
    let ownCount = 0;
    const rest: Array<string> = [];
    for (const form of byEntry.get(entry.id) ?? []) {
      if (isOwn(entry, form)) {
        ownForm.add(entry.id);
        ownCount += count(form);
      } else {
        rest.push(form);
      }
    }
    // Its own forms speak for it when they occur and are most of its forms:
    // the particle `уж` has only the old spelling `ужъ` to itself, and the
    // adverb `bien` only the rare `biensísimo`, but the snake `уж` has all
    // its cases.
    ownCounts.set(entry.id, ownCount);
    const ownForms = (byEntry.get(entry.id)?.length ?? 0) - rest.length;
    const table = listed.get(entry.id);
    const tableIsShared =
      table !== undefined &&
      rest.filter((f) => table.has(f)).length === table.size;
    if (ownCount > 0 && ownForms > rest.length) own.set(entry.id, ownCount);
    if (tableIsShared) oldSpellings.add(entry.id);
    shared.set(entry.id, rest);
  }
  // An entry's evidence for its share of a shared form: its own forms'
  // count, else its headword's (+1, so a form no entry has evidence for is
  // split evenly). The counts are lowercased, so a capitalised headword a
  // lowercase word also has counts that word (the name `Jung` is `jung`).
  // Old spellings are no evidence against another word: by them `thing` would
  // go to `ting`, an entry it is a spelling of too.
  const evidence = (id: number, form: string) => {
    const entry = entries.get(id)!;
    const headword =
      entry.lower || !lowercase.has(entry.key) ? count(entry.key) : 0;
    const ownCount =
      oldSpellings.has(id) &&
      form === entry.key &&
      byForm.get(form)!.some((other) => entries.get(other)!.key !== form)
        ? undefined
        : own.get(id);
    return (ownCount ?? headword) + 1;
  };

  const update = sqlite.prepare<void, [number, number | null, number]>(
    "UPDATE entries SET frequency = ?, form_count = ? WHERE id = ?",
  );
  const totals = new Map<string, number>();
  const total = (form: string) => {
    let sum = totals.get(form);
    if (sum === undefined) {
      sum = byForm.get(form)!.reduce((s, id) => s + evidence(id, form), 0);
      totals.set(form, sum);
    }
    return sum;
  };
  sqlite.transaction(() => {
    for (const entry of entries.values()) {
      let frequency = ownCounts.get(entry.id)!;
      for (const form of shared.get(entry.id)!) {
        frequency += (count(form) * evidence(entry.id, form)) / total(form);
      }
      // A word with no form of its own has only a guess (the golf `par`
      // is the preposition `par` to the counts): no form count.
      update.run(
        Math.round(frequency),
        ownForm.has(entry.id) ? (byEntry.get(entry.id) ?? []).length : null,
        entry.id,
      );
    }
  })();
};
