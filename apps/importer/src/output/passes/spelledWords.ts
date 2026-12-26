import { formatFeatures, parseFeatures } from "@dict/core/features";
import { lookupKey } from "@dict/core/lookupKey";
import { CaseClass, FormSource } from "@dict/core/schema";
import type { ImportEntry } from "../../transform/types.ts";
import type { EntryStore } from "../store.ts";
import type { Later } from "./context.ts";

/**
 * Words the importer spells itself, written after the dump where the word
 * has no entry: reflexives spelled with a suffix (`sākties`) and words
 * spelled from another (`derivedWords`: `runāšana`). The passes share what
 * they took from their bases, so they are made together. A `+` line of the
 * grammar file (`addingLines`) is no entry of the word yet: it adds to the one
 * made here.
 */
export const spelledWordPasses = (
  store: EntryStore,
  later: Later,
  addingLines: ReadonlyArray<number>,
) => {
  const {
    sqlite,
    counts,
    insertSense,
    insertForm,
    writeEntry,
    hasForm,
    conjugating,
    derivedByEntry,
  } = store;
  const { suffixReflexives, spelledWords } = later;
  /** What the forms of both say (`formReadings`), each once. */
  const mergedReadings = (
    first: ImportEntry,
    entry: ImportEntry,
  ): Pick<ImportEntry, "formReadings"> => {
    const readings = [
      ...(first.formReadings ?? []),
      ...(entry.formReadings ?? []),
    ];
    return readings.length === 0
      ? {}
      : {
          formReadings: [
            ...new Map(
              readings.map((one) => [JSON.stringify(one), one]),
            ).values(),
          ],
        };
  };

  /**
   * Spelled entries one per `keyOf`, with the forms of all: a verb split over
   * several dump lines gives one candidate per line, each with its own table
   * rows. Candidates of another base (`from`) are left out.
   */
  const mergedByKey = (
    entries: ReadonlyArray<ImportEntry>,
    keyOf: (entry: ImportEntry) => string,
  ): ReadonlyArray<readonly [string, ImportEntry]> => {
    const byLemma = new Map<string, ImportEntry>();
    for (const entry of entries) {
      const key = keyOf(entry);
      const first = byLemma.get(key);
      if (first === undefined) {
        byLemma.set(key, entry);
        continue;
      }
      const from = first.spelledFrom;
      if (from?.base !== entry.spelledFrom?.base) continue;
      byLemma.set(key, {
        ...first,
        forms: [...new Set([...first.forms, ...entry.forms])],
        ...mergedReadings(first, entry),
        sharedForms: [
          ...new Set([
            ...(first.sharedForms ?? []),
            ...(entry.sharedForms ?? []),
          ]),
        ],
        ...(from === undefined
          ? {}
          : {
              spelledFrom: {
                ...from,
                plain: [...from.plain, ...entry.spelledFrom!.plain],
                declined: [
                  ...new Set([
                    ...(from.declined ?? []),
                    ...(entry.spelledFrom!.declined ?? []),
                  ]),
                ],
              },
            }),
      });
    }
    return [...byLemma];
  };

  /** Reflexives' forms that other words may have too (`keepsShared`). */
  const sharedForms: Array<{ lemma: string; form: string }> = [];

  /**
   * Reflexives spelled from a verb's table (`sākties`, "reflexive of sākt"),
   * for verbs the dump has no reflexive entry for (it has `smieties`), with
   * the forms no other word has (`beigas` "the end" stays the noun's). Before
   * the derived meanings are copied, which fill in the verb's meaning.
   */
  const writeSuffixReflexives = sqlite.transaction(() => {
    for (const [key, entry] of mergedByKey(suffixReflexives, (e) =>
      lookupKey(e.lemma),
    )) {
      if (hasWord(key)) continue;
      // Shared forms wait for the spelled words: one the reflexive had by
      // then would keep its participle from the form.
      const shared = new Set(entry.sharedForms ?? []);
      writeEntry({
        ...entry,
        forms: entry.forms.filter(
          (form) => !shared.has(form) && !hasForm(form),
        ),
      });
      for (const form of shared) {
        sharedForms.push({ lemma: entry.lemma, form });
      }
      counts.suffixReflexives++;
    }
  });

  /** The entries a spelled word's base is: its lemma, with the rule's part of speech. */
  const baseIds = (base: string, pos: string): ReadonlyArray<number> =>
    sqlite
      .query<{ id: number }, [string, number, string]>(
        `SELECT e.id FROM forms f JOIN entries e ON e.id = f.entry_id
         WHERE f.form = ? AND f.source = ? AND e.pos = ?`,
      )
      .all(lookupKey(base), FormSource.Lemma, pos)
      .map((row) => row.id);
  // A name (`Kaķītis`, a lake) is another word: it keeps no word spelled in
  // lower case (`kaķītis` "kitten") from being written, nor from its forms.
  const adding = new Set(addingLines);
  const hasWord = (key: string): boolean =>
    sqlite
      .query<{ id: number }, [string, number, number]>(
        `SELECT e.id FROM forms f JOIN entries e ON e.id = f.entry_id
         WHERE f.form = ? AND f.source = ? AND e.case_class = ?
           AND e.id NOT IN (SELECT id FROM out_of_use)`,
      )
      .all(key, FormSource.Lemma, CaseClass.Lower)
      .some(({ id }) => !adding.has(id));
  /** Whether an entry other than `ids` has the form. */
  const hasFormBesides = (form: string, ids: ReadonlyArray<number>): boolean =>
    sqlite
      .query<{ id: number }, [string, number]>(
        `SELECT f.entry_id AS id FROM forms f JOIN entries e ON e.id = f.entry_id
         WHERE f.form = ? AND e.case_class = ?
           AND e.id NOT IN (SELECT id FROM out_of_use)`,
      )
      .all(form, CaseClass.Lower)
      .some((row) => !ids.includes(row.id));
  /**
   * Whether a word of this part of speech and with this feature has the form,
   * or a page links it to one (`form_of_pending`, which adds its forms later).
   */
  const isFormOf = (
    form: string,
    { pos, feature }: { readonly pos: string; readonly feature: string },
  ): boolean =>
    sqlite
      .query<{ features: string | null }, [string, string]>(
        `SELECT e.features FROM forms f JOIN entries e ON e.id = f.entry_id
         WHERE f.form = ?1 AND e.pos = ?2
         UNION ALL
         SELECT e.features FROM form_of_pending p
         JOIN forms f ON f.form = p.lemma AND f.source = ${FormSource.Lemma}
         JOIN entries e ON e.id = f.entry_id
         WHERE p.form = ?1 AND e.pos = ?2`,
      )
      .all(form, pos)
      .some(({ features }) => features?.split("|").includes(feature));
  const ownEntries = sqlite.query<
    { id: number; pos: string; features: string | null; glosses: string },
    [string, number]
  >(
    `SELECT e.id, e.pos, e.features, group_concat(s.glosses, ' ') AS glosses
     FROM forms f JOIN entries e ON e.id = f.entry_id
     JOIN senses s ON s.entry_id = e.id
     WHERE f.form = ? AND f.source = ? GROUP BY e.id`,
  );
  const setFeatures = sqlite.prepare(
    "UPDATE entries SET features = ? WHERE id = ?",
  );
  const deleteSenses = sqlite.prepare("DELETE FROM senses WHERE entry_id = ?");
  const sensesOf = sqlite.query<
    { glosses: string; see: string | null },
    [number]
  >("SELECT glosses, see FROM senses WHERE entry_id = ? ORDER BY idx");
  /** Forms spelled words take from their bases, marked once every link has added its forms. */
  const taken: Array<{
    form: string;
    ids: ReadonlyArray<number>;
    plain: ReadonlyArray<string>;
  }> = [];

  /**
   * The dump's own entry for a spelled word, if its glosses name the base
   * (`domādams` "… participle of domāt"): it gets the rule's label, the
   * rule's short sense in place of those glosses (a meaning of its own stays:
   * `esošs` "current"), and the rule's forms, and takes them from the base.
   */
  const relabel = (entry: ImportEntry, key: string) => {
    const from = entry.spelledFrom!;
    if (from.features === undefined) return;
    const names = new RegExp(
      `(participle|verbal noun|noun)\\b.* of ${from.base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^\\p{L}]|$)`,
      "u",
    );
    for (const own of ownEntries.all(key, FormSource.Lemma)) {
      // Beside its gender, unless it has these already.
      const has = parseFeatures(own.features);
      const add = parseFeatures(from.features);
      if (Object.keys(add).every((name) => name in has)) continue;
      if (!names.test(own.glosses)) continue;
      // A verb that conjugates is a word of its own (`ceļot` "to travel",
      // also `celt`'s -ot form): it isn't labelled as one of them.
      if (own.pos === "VERB" && conjugating.has(key)) continue;
      setFeatures.run(formatFeatures({ ...add, ...has })!, own.id);
      const short = entry.senses.map(({ glosses, see }) => ({
        glosses: JSON.stringify(glosses),
        see: see.length > 0 ? JSON.stringify(see) : null,
      }));
      const rows = sensesOf.all(own.id);
      const first = rows.findIndex((row) => names.test(row.glosses));
      const kept = rows.flatMap((row, i) => {
        if (i === first) return short;
        return names.test(row.glosses) ? [] : [row];
      });
      deleteSenses.run(own.id);
      kept.forEach((row, idx) => {
        insertSense.run(own.id, idx, row.glosses, row.see);
      });
      counts.senses += kept.length - rows.length;
      const senses = derivedByEntry.get(own.id) ?? new Map();
      for (const row of rows) {
        if (names.test(row.glosses)) {
          senses.delete((JSON.parse(row.glosses) as Array<string>)[0]!);
        }
      }
      for (const sense of entry.derived) senses.set(sense.gloss, sense);
      derivedByEntry.set(own.id, senses);
      const bases = baseIds(from.base, from.pos);
      const forms = entry.forms.filter(
        (form) => !hasFormBesides(form, [...bases, own.id]),
      );
      for (const form of forms) {
        insertForm.run(form, own.id, FormSource.Inflection);
      }
      const declined = (from.declined ?? []).filter(
        (form) => !hasFormBesides(form, [...bases, own.id]),
      );
      for (const form of [key, ...forms, ...declined]) {
        taken.push({ form, ids: bases, plain: from.plain });
      }
    }
  };

  /**
   * Words spelled from another (`derivedWords`: `runāšana` "verbal noun of
   * runāt"), after the reflexives, which may be their bases (`sākšanās` of
   * `sākties`). Each is written with the forms no word but its base has, and
   * takes them from the base, whose entry would otherwise show beside it, as
   * it takes its declined forms (`declinedEndings`), which it isn't written
   * with.
   */
  const writeDerivedWords = sqlite.transaction(() => {
    for (const [key, entry] of mergedByKey(spelledWords, (e) =>
      e.formsOnly === true ? e.forms[0]! : lookupKey(e.lemma),
    )) {
      const from = entry.spelledFrom!;
      if (entry.formsOnly !== true && hasWord(key)) {
        relabel(entry, key);
        continue;
      }
      if (from.unlessFormOf && isFormOf(key, from.unlessFormOf)) continue;
      const bases = baseIds(from.base, from.pos);
      const forms = entry.forms.filter((form) => !hasFormBesides(form, bases));
      if (entry.formsOnly === true && forms.length === 0) continue;
      writeEntry({ ...entry, forms });
      // Its declined forms are found from its lemma (`declinedEndings`),
      // once the base gives up those it has, where no other word has them:
      // a word found as it is is never looked up by its ending.
      const declined = (from.declined ?? []).filter(
        (form) => !hasFormBesides(form, bases),
      );
      for (const form of [key, ...forms, ...declined]) {
        taken.push({ form, ids: bases, plain: from.plain });
      }
      counts.derivedWords++;
    }
  });

  /**
   * The forms reflexives get whatever else has them (`gribētos` "would like",
   * also a case of `gribēts`), once the spelled words have theirs.
   */
  const addSharedForms = sqlite.transaction(() => {
    for (const { lemma, form } of sharedForms) {
      for (const id of baseIds(lemma, "VERB")) {
        insertForm.run(form, id, FormSource.Inflection);
      }
    }
  });

  const markSpelled = sqlite.prepare(
    `UPDATE forms SET source = ${FormSource.Spelled}
     WHERE form = ? AND entry_id = ? AND source != ${FormSource.Lemma}`,
  );
  /**
   * Mark the forms spelled words took from their bases, after every pass that
   * adds forms (a dump page for `jāiet`, "debitive of iet", links it to its
   * verb): lookups skip them, phrase matching keeps them. A plain form of the
   * base (`izveidotu` "would create") stays.
   */
  const markTakenForms = sqlite.transaction(() => {
    for (const { form, ids, plain } of taken) {
      if (plain.includes(form)) continue;
      for (const id of ids) markSpelled.run(form, id);
    }
  });

  return {
    writeSuffixReflexives,
    writeDerivedWords,
    addSharedForms,
    markTakenForms,
  };
};
