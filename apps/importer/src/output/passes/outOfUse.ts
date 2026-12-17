import { formatFeatures, parseFeatures } from "@dict/core/features";
import { lookupKey } from "@dict/core/lookupKey";
import { FormSource } from "@dict/core/schema";
import type { ImportEntry } from "../../transform/types.ts";
import type { EntryStore } from "../store.ts";
import type { Later } from "./context.ts";

/**
 * Entries of senses a word no longer has (historical, archaic, obsolete):
 * written only for words nothing else answers, and giving up the forms
 * other entries have.
 */

/** Write the historical entries of words that ended up with no other entry. */
export const restoreHistoricalEntries = (
  store: EntryStore,
  historicalEntries: ReadonlyArray<ImportEntry>,
) => {
  const { sqlite, hasEntry, writeEntry, counts } = store;
  sqlite.transaction(() => {
    const missing = historicalEntries.filter(
      (entry) => !hasEntry(lookupKey(entry.lemma)),
    );
    for (const entry of missing) writeEntry(entry);
    counts.historicalEntries = missing.length;
  })();
};

/** The lines of one entry: what `writeEntry` merges, before `Style=Arch`. */
const lineKey = (entry: ImportEntry) =>
  `${entry.lemma}\u0000${entry.sourcePos}\u0000${entry.etymology}\u0000${entry.features ?? ""}`;

/**
 * An archaic entry's grammar, with `Style=Arch` (`tuszyć` "to hope"), unless
 * an obsolete line of the same entry (`obsolete`) makes it an obsolete one.
 */
const archaic = (
  entry: ImportEntry,
  obsolete: ReadonlySet<string>,
): ImportEntry =>
  entry.archaicOnly === true && !obsolete.has(lineKey(entry))
    ? {
        ...entry,
        features: formatFeatures({
          ...parseFeatures(entry.features),
          Style: ["Arch"],
        }),
      }
    : entry;

/**
 * Write the out-of-use entries that are no part of another entry, whose
 * living senses replace their old ones. Not a reflexive whose bare verb has
 * an entry, nor an archaic phrase or reflexive, which sentences would newly
 * match, nor a word the importer spells itself. A line not written still gives its word's entry its table: one
 * word's lines may hold its forms on the old one (`administrować`). An
 * archaic entry is labelled so (`Style=Arch`).
 */
export const writeOutOfUseEntries = (store: EntryStore, later: Later) => {
  const { sqlite, hasEntry, writeEntry, idOf, lastId, counts } = store;
  const { suffixReflexives, spelledWords, outOfUseEntries } = later;
  sqlite.transaction(() => {
    const written: Array<ImportEntry> = [];
    const tables: Array<ImportEntry> = [];
    // Words the importer spells itself (`sākties`, `zupiņa`), written later.
    const spelled = new Set(
      [
        ...suffixReflexives,
        ...spelledWords.filter((entry) => entry.formsOnly !== true),
      ].map((entry) => lookupKey(entry.lemma)),
    );
    const obsolete = new Set(
      outOfUseEntries
        .filter((entry) => entry.archaicOnly !== true)
        .map(lineKey),
    );
    // Sorted before any is written, so lines of one old word stay together.
    for (const entry of outOfUseEntries) {
      const verb = entry.reflexiveOf;
      if (idOf(entry) !== undefined) tables.push(entry);
      else if (verb !== undefined && hasEntry(lookupKey(verb))) {
        // The verb's own line: none of the reflexive's forms with its pronoun.
        const { reflexiveForms: _forms, reflexiveOf: _of, ...plain } = entry;
        const bare = { ...plain, lemma: verb };
        if (idOf(bare) !== undefined) tables.push(bare);
      } else if (
        !spelled.has(lookupKey(entry.lemma)) &&
        !(entry.archaicOnly === true && entry.lemma.includes(" "))
      ) {
        written.push(archaic(entry, obsolete));
      }
    }
    const last = lastId();
    for (const entry of written) writeEntry(entry);
    const insert = sqlite.prepare(
      `INSERT INTO out_of_use VALUES (?1, ?2)
       ON CONFLICT (id) DO UPDATE SET archaic = min(archaic, ?2)`,
    );
    for (const entry of written) {
      insert.run(idOf(entry)!, entry.archaicOnly === true ? 1 : 0);
    }
    counts.outOfUseEntries = lastId() - last;
    for (const entry of tables) {
      writeEntry({ ...entry, senses: [], derived: [] });
    }
  })();
};

/**
 * Once every form is in: out-of-use entries keep only those nothing else
 * has. Polish `na` shows only the preposition, not the obsolete
 * interjection, and `zwei` not the obsolete `zween`. In a spaced language an
 * archaic entry's go to `archaic_forms`, which only a lookup of the form
 * reads, after the living words (`tuszę` is `tusza`, then archaic `tuszyć`
 * "to hope"); an obsolete one's don't.
 *
 * An obsolete entry of a spaced language that keeps a form of its own marks
 * the shared ones `Spelled`, so phrase matching reads them as before
 * (`души не чаю` is `чаять`'s, though `чаю` is also tea's). Else they are
 * deleted: an analyzer's lookups read every row, and an archaic entry, new
 * to the file, mustn't match sentences (`sposób … się` as `sposobić się`).
 */
export const yieldToOtherEntries = (store: EntryStore, analyzed: boolean) => {
  const { sqlite } = store;
  sqlite.transaction(() => {
    sqlite.run(`CREATE TEMP TABLE shared AS
      SELECT own.form AS form, own.entry_id AS entry_id, out_of_use.archaic AS archaic
      FROM out_of_use CROSS JOIN forms own ON own.entry_id = out_of_use.id
      WHERE EXISTS (
        SELECT 1 FROM forms other
        WHERE other.form = own.form
          AND other.entry_id NOT IN (SELECT id FROM out_of_use)
      )`);
    sqlite.run("CREATE INDEX temp.shared_rows ON shared (entry_id, form)");
    if (!analyzed) {
      sqlite.run(
        `INSERT OR IGNORE INTO archaic_forms (form, entry_id)
         SELECT form, entry_id FROM shared WHERE archaic = 1`,
      );
      sqlite.run(
        `UPDATE forms SET source = ${FormSource.Spelled}
         WHERE (form, entry_id) IN (
           SELECT form, entry_id FROM shared
           WHERE archaic = 0 AND EXISTS (
             SELECT 1 FROM forms f
             WHERE f.entry_id = shared.entry_id AND NOT EXISTS (
               SELECT 1 FROM shared s
               WHERE s.form = f.form AND s.entry_id = f.entry_id
             )
           )
         )`,
      );
    }
    sqlite.run(
      `DELETE FROM forms WHERE source <> ${FormSource.Spelled}
         AND (form, entry_id) IN (SELECT form, entry_id FROM shared)`,
    );
    sqlite.run("DROP TABLE shared");
  })();
};

/**
 * Out-of-use entries give up again what the spellings added last (`ёлка` ->
 * `елка`, an abbreviation without its period) made another entry's, or
 * their own of another's: an archaic one's to `archaic_forms`, as
 * `yieldToOtherEntries` says.
 */
export const takeSharedSpellings = (store: EntryStore, analyzed: boolean) => {
  const { sqlite } = store;
  sqlite.run(`CREATE TEMP TABLE taken AS
    SELECT own.form AS form, own.entry_id AS entry_id, own.grammar AS grammar,
      out_of_use.archaic AS archaic
    FROM out_of_use CROSS JOIN forms own ON own.entry_id = out_of_use.id
    WHERE own.source <> ${FormSource.Spelled}
      AND EXISTS (
        SELECT 1 FROM forms other
        WHERE other.form = own.form
          AND other.entry_id NOT IN (SELECT id FROM out_of_use)
      )`);
  if (!analyzed) {
    sqlite.run(
      `INSERT OR IGNORE INTO archaic_forms (form, entry_id, grammar)
       SELECT form, entry_id, grammar FROM taken WHERE archaic = 1`,
    );
  }
  sqlite.run(
    "DELETE FROM forms WHERE (form, entry_id) IN (SELECT form, entry_id FROM taken)",
  );
  sqlite.run("DROP TABLE taken");
};

/**
 * Last: `archaic_forms` keeps the rows of archaic entries that are still in
 * the file, reached by a form of their own (`tuszyć` by `tuszyć`), and not
 * the forms these reach anyway, nor a word in use spelled so: `luego` is not
 * also archaic `logar`, `Wetter` not `wett`, and a grammar-file word not
 * Russian's archaic `оне́` "they", which Wiktionary's shared pronoun table
 * gives `я` and `меня`. Each form is also found with its optional letters
 * written plainly, as `addLetterVariants` does for `forms` (`пёк`, `пек`).
 */
export const keepReachedArchaicForms = (
  store: EntryStore,
  optionalLetters: ReadonlyArray<readonly [string, string]>,
) => {
  const { sqlite } = store;
  for (const [letter, plain] of optionalLetters) {
    sqlite.run(
      `INSERT OR IGNORE INTO archaic_forms (form, entry_id, grammar)
       SELECT replace(form, ?1, ?2), entry_id, grammar FROM archaic_forms
       WHERE instr(form, ?1) > 0`,
      [letter, plain],
    );
  }
  sqlite.run(
    `DELETE FROM archaic_forms
     WHERE entry_id NOT IN (SELECT id FROM entries)
       OR (form, entry_id) IN (SELECT form, entry_id FROM forms)
       OR form IN (SELECT form FROM forms WHERE source = ${FormSource.Lemma})`,
  );
};
