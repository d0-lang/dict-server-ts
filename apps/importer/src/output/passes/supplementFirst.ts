import { hasKanji } from "@dict/core/kana";
import { caseClass, lookupKey } from "@dict/core/lookupKey";
import { FormSource, GRAMMAR_SOURCE_POS } from "@dict/core/schema";
import type { SupplementEntry } from "../../source/supplement.ts";
import type { ImportEntry } from "../../transform/types.ts";
import { alsoPosColumn, type EntryStore } from "../store.ts";

/** What `supplementFirst` did, for the import's summary. */
export type SupplementFirstTally = {
  /** Wiktionary entries whose senses the supplement's replaced. */
  replaced: number;
  /** Supplement entries added: a part of speech Wiktionary lacks, or a word spelled like one of its words but read otherwise. */
  added: number;
};

type Row = {
  readonly id: number;
  readonly lemma: string;
  readonly pos: string;
  readonly sourcePos: string;
  readonly readings: string | null;
};

/**
 * Parts of speech left as Wiktionary has them: the supplement leaves a kana
 * word's particles and auxiliaries out (`convert`), and the grammar file
 * replaces Wiktionary's function words.
 */
const FUNCTION_POS = new Set([
  "PART",
  "AUX",
  "ADP",
  "CCONJ",
  "SCONJ",
  "DET",
  "PRON",
]);

const sameSense = (
  a: ImportEntry["senses"][number],
  b: ImportEntry["senses"][number],
) => JSON.stringify(a.glosses) === JSON.stringify(b.glosses);

/** Some sense of `entry` is a な-adjective's too (JMdict's `n, adj-na`). */
const alsoAdjective = (entry: ImportEntry): boolean =>
  entry.senses.some((sense) => sense.alsoPos?.includes("adj") === true);

/**
 * `entry` names something: its first gloss starts with a capital, after a
 * leading "the", a note in brackets or a quote ("Tokyo Bay", "the Big
 * Dipper", "(United States of) America"), not a common noun ("roadside").
 */
export const namesSomething = (entry: ImportEntry): boolean => {
  const gloss = entry.senses[0]?.glosses[0] ?? "";
  const bare = gloss.replace(/^(\([^)]*\)\s*|["'“‘]|the\s+)+/i, "").trimStart();
  return /^\p{Lu}/u.test(bare);
};

const readingOf = (entry: ImportEntry): string =>
  entry.pronunciations.find((p) => p.kind === "reading")?.value ?? entry.lemma;

/**
 * The supplement (JMdict) as the main source (`import.supplementFirst`):
 * for a word both have, by spelling and reading, the supplement's senses
 * replace Wiktionary's. Wiktionary's entry keeps its headword (ありがとう,
 * not 有り難う), forms, pronunciations, grammar and page; the supplement's
 * page is added. A part of speech only the supplement gives the word is a
 * new entry under that headword; one only Wiktionary gives stays as it is
 * (names, suffixes, a kana page's verb: dropping them lost more than it
 * cut), and so do function words, which the grammar file replaces. A word
 * spelled like one of Wiktionary's but read otherwise (上手 read うわて) is
 * added too. Returns the supplement's items it took no word of, for
 * `writeSupplement`. An item whose licence keeps it apart (`apart`:
 * KRDict) is never taken here, whatever the language sets.
 *
 * Where several of the supplement's entries are one Wiktionary word, the
 * most common (`priority`) takes it, and an entry no list has adds nothing
 * to a part of speech another took: ない is 無い "nonexistent", not the
 * suffix of 切ない "emphatic suffix", whichever JMdict lists first.
 *
 * `orders` are the entries each word of an item got, in the order of the
 * item's senses, for `putInSenseOrder`.
 */
export const supplementFirst = (
  store: EntryStore,
  supplement: ReadonlyArray<SupplementEntry>,
): {
  readonly rest: ReadonlyArray<SupplementEntry>;
  readonly tally: SupplementFirstTally;
  readonly orders: ReadonlyArray<ReadonlyArray<number>>;
} => {
  const { sqlite } = store;
  const tally: SupplementFirstTally = { replaced: 0, added: 0 };
  const lemmaRows = sqlite.query<Row, [string]>(
    `SELECT e.id, e.lemma, e.pos, e.source_pos AS sourcePos,
       (SELECT group_concat(p.value, char(9)) FROM pronunciations p
        WHERE p.entry_id = e.id AND p.kind = 'reading') AS readings
     FROM forms f JOIN entries e ON e.id = f.entry_id
     WHERE f.form = ? AND f.source = ${FormSource.Lemma}
       AND e.source_pos <> '${GRAMMAR_SOURCE_POS}'
       AND e.id NOT IN (SELECT id FROM out_of_use)
     ORDER BY e.id`,
  );
  const deleteSenses = sqlite.prepare("DELETE FROM senses WHERE entry_id = ?");
  const insertSense = sqlite.prepare(
    "INSERT INTO senses (entry_id, idx, glosses, also_pos) VALUES (?, ?, ?, ?)",
  );
  const reaches = sqlite.query<{ n: number }, [number, string]>(
    "SELECT count(*) AS n FROM forms WHERE entry_id = ? AND form = ?",
  );
  const readingsOf = sqlite.query<{ idx: number; value: string }, [number]>(
    "SELECT idx, value FROM pronunciations WHERE entry_id = ? AND kind = 'reading' ORDER BY idx",
  );
  const deleteProns = sqlite.prepare(
    "DELETE FROM pronunciations WHERE entry_id = ?",
  );
  const copyProns = sqlite.prepare(
    `INSERT INTO pronunciations (entry_id, idx, kind, value)
     SELECT ?1, idx, kind, value FROM pronunciations WHERE entry_id = ?2`,
  );

  // Wiktionary's entries a supplement item took or added, which no other
  // may take, and the reading of the word that took each.
  const taken = new Map<number, SupplementEntry>();
  const takenAs = new Map<number, string>();

  /**
   * Wiktionary's entry `id` read first as the word that took it, and no
   * longer as `dropped`: a page of two words spelled alike is one entry
   * read both ways (四時: しじ "the four seasons", よじ "four o'clock"),
   * and each word is read its own way. Its IPA and audio go: nothing says
   * which reading each is of (道's `[do̞ː]` is どう's, not みち's), and none
   * is better than another word's.
   */
  const reorderReadings = (id: number, first: string, dropped?: string) => {
    const read = readingsOf.all(id).map((r) => r.value);
    if (!read.includes(first)) return;
    const kept = read.filter((r) => r !== dropped);
    const ordered = [
      ...kept.filter((r) => r === first),
      ...kept.filter((r) => r !== first),
    ];
    if (ordered.every((r, i) => r === read[i]) && kept.length === read.length) {
      return;
    }
    store.counts.pronunciations -= deleteProns.run(id).changes;
    ordered.forEach((value, i) =>
      store.insertPron.run(id, i, "reading", value),
    );
    store.counts.pronunciations += ordered.length;
  };

  /**
   * Row `row` with the senses of `entry`. A row the sources tag otherwise
   * (度's Wiktionary suffix ど, which takes JMdict's counter "counter for
   * occurrences", both `X`) keeps its part of speech, and each sense is
   * the entry's too.
   */
  const setSenses = (row: Row, entry: ImportEntry) => {
    const { id } = row;
    store.counts.senses -= deleteSenses.run(id).changes;
    entry.senses.forEach((sense, i) =>
      insertSense.run(
        id,
        i,
        JSON.stringify(sense.glosses),
        alsoPosColumn(
          row.sourcePos === entry.sourcePos
            ? sense.alsoPos
            : [...new Set([entry.sourcePos, ...(sense.alsoPos ?? [])])].filter(
                (p) => p !== row.sourcePos,
              ),
        ),
      ),
    );
    store.counts.senses += entry.senses.length;
    store.addPages(id, [entry.page]);
  };
  /**
   * A supplement entry of its own, under `lemma`, for `item`; with the
   * pronunciations of `prons`, an entry of its word read only as it is.
   */
  const insert = (
    item: SupplementEntry,
    entry: ImportEntry,
    lemma: string,
    prons?: number,
  ) => {
    const id = store.nextId();
    store.insertEntry.run(
      id,
      lemma,
      entry.pos,
      entry.sourcePos,
      entry.etymology,
      caseClass(lemma),
      entry.features ?? null,
      JSON.stringify([entry.page]),
    );
    entry.senses.forEach((sense, i) =>
      insertSense.run(
        id,
        i,
        JSON.stringify(sense.glosses),
        alsoPosColumn(sense.alsoPos),
      ),
    );
    store.counts.senses += entry.senses.length;
    if (prons !== undefined) {
      store.counts.pronunciations += copyProns.run(id, prons).changes;
    } else {
      entry.pronunciations.forEach((p, i) =>
        store.insertPron.run(id, i, p.kind, p.value),
      );
      store.counts.pronunciations += entry.pronunciations.length;
    }
    store.insertForm.run(lookupKey(lemma), id, FormSource.Lemma);
    for (const form of [lookupKey(entry.lemma), ...entry.forms]) {
      store.insertForm.run(form, id, FormSource.Inflection);
    }
    store.counts.entries++;
    tally.added++;
    taken.set(id, item);
    takenAs.set(id, readingOf(entry));
    return id;
  };

  const copyEntry = sqlite.prepare(
    `INSERT INTO entries (id, lemma, pos, source_pos, etymology, case_class, features, pages, principal_parts)
     SELECT ?1, lemma, pos, source_pos, etymology, case_class, features, pages, principal_parts
     FROM entries WHERE id = ?2`,
  );
  const copySenses = sqlite.prepare(
    `INSERT INTO senses (entry_id, idx, glosses, see, examples, also_pos)
     SELECT ?1, idx, glosses, see, examples, also_pos FROM senses WHERE entry_id = ?2`,
  );
  const copyForms = sqlite.prepare(
    `INSERT INTO forms (form, entry_id, source, grammar)
     SELECT form, ?1, source, grammar FROM forms WHERE entry_id = ?2`,
  );
  const setPos = sqlite.prepare(
    "UPDATE entries SET pos = ?, source_pos = ?, features = ? WHERE id = ?",
  );

  /**
   * Wiktionary's name `row` read as `entry`, a common noun (道端
   * "roadside", the surname): the noun takes the row, where the word ranks
   * among those spelled so, and the name moves to a copy after them.
   */
  const moveName = (
    row: Row,
    entry: ImportEntry,
    item: SupplementEntry,
  ): Row => {
    const id = store.nextId();
    copyEntry.run(id, row.id);
    store.counts.senses += copySenses.run(id, row.id).changes;
    store.counts.pronunciations += copyProns.run(id, row.id).changes;
    copyForms.run(id, row.id);
    store.counts.entries++;
    taken.set(id, item);
    setPos.run(entry.pos, entry.sourcePos, entry.features ?? null, row.id);
    return { ...row, pos: entry.pos, sourcePos: entry.sourcePos };
  };

  // The items that write each kanji spelling plainly, not only for search
  // or wrongly (`oddSpellings`).
  const plainly = new Map<string, Set<SupplementEntry>>();
  for (const item of supplement) {
    for (const entry of item.entries) {
      for (const key of [lookupKey(entry.lemma), ...entry.forms]) {
        if (!hasKanji(key) || item.oddSpellings?.includes(key) === true) {
          continue;
        }
        plainly.set(key, (plainly.get(key) ?? new Set()).add(item));
      }
    }
  }
  /**
   * Spelling `key` of `item` is another word's headword: only for search or
   * written wrongly here (草 of 壮 そう), and plainly another entry's (草
   * くさ). A spelling no other entry writes stays the word's (成程, the only
   * kanji of なるほど; 蛸焼き of たこ焼き).
   */
  const othersHeadword = (item: SupplementEntry, key: string) =>
    item.oddSpellings?.includes(key) === true &&
    [...(plainly.get(key) ?? [])].some((other) => other !== item);

  /** Wiktionary entries an entry of the supplement is: spelled and read alike. */
  const wordOf = (item: SupplementEntry, entry: ImportEntry) => {
    const reading = readingOf(entry);
    const spellings = [lookupKey(entry.lemma), ...entry.forms];
    // Its headwords: an odd spelling of another word's finds it (as a form)
    // but is no Wiktionary word of its own (壮 そう takes no 草 read そう).
    const headwords = spellings.filter((key) => !othersHeadword(item, key));
    const rows = new Map<number, Row>();
    const take = (row: Row) => {
      const read = row.readings?.split("\t") ?? [];
      const same =
        read.length > 0
          ? read.includes(reading)
          : lookupKey(row.lemma) === lookupKey(reading);
      if (same) rows.set(row.id, row);
    };
    for (const key of headwords) lemmaRows.all(key).forEach(take);
    // A word written in kana as a rule may be Wiktionary's under its kana
    // (ありがとう, with 有り難う), and so may one whose first sense is when
    // Wiktionary has no page of any of its spellings (ない, with 無い): when
    // that entry has one of its spellings, not every word read so (なる is
    // 成る's, not 生る's). A kanji word Wiktionary has stays there (間 read
    // あいだ), and so does one written in kanji (当て is no あて).
    const kanaPage =
      item.kana === true ||
      (item.kanaFirst === true &&
        headwords.every((key) => lemmaRows.all(key).length === 0));
    if (kanaPage && !spellings.includes(lookupKey(reading))) {
      for (const row of lemmaRows.all(lookupKey(reading))) {
        if (spellings.some((key) => reaches.get(row.id, key)!.n > 0)) take(row);
      }
    }
    return [...rows.values()];
  };

  const used = new Set<SupplementEntry>();
  const orders: Array<ReadonlyArray<number>> = [];
  // The most common first, so it takes the word (sort is stable: then in
  // the file's order).
  const byPriority = supplement
    .filter((item) => item.apart !== true)
    .sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));
  sqlite.transaction(() => {
    for (const item of byPriority) {
      // The item's words: its entries by reading.
      const byReading = new Map<string, Array<ImportEntry>>();
      for (const entry of item.entries) {
        const reading = readingOf(entry);
        byReading.set(reading, [...(byReading.get(reading) ?? []), entry]);
      }
      let tookAny = false;
      for (const entries of byReading.values()) {
        // Each spelling cluster's rows, and the word: all of them.
        const rowsOf = new Map<ImportEntry, ReadonlyArray<Row>>();
        const rows = new Map<number, Row>();
        for (const entry of entries) {
          const own = wordOf(item, entry);
          rowsOf.set(entry, own);
          for (const row of own) rows.set(row.id, row);
        }
        const word = [...rows.values()];
        if (word.length === 0) {
          // Spelled in kanji like a Wiktionary word but read otherwise: its
          // own word (様 read さま "Mr", by 様 read よう "way"), and so is one
          // with another word's spelling only for search (壮, with 草): any
          // Wiktionary form would keep it out of `writeSupplement`. A kana
          // word Wiktionary spells otherwise stays its (じゃ for じゃあ).
          const spelled = entries.some((entry) =>
            [lookupKey(entry.lemma), ...entry.forms].some(
              (key) => hasKanji(key) && lemmaRows.all(key).length > 0,
            ),
          );
          if (spelled) {
            for (const entry of entries) insert(item, entry, entry.lemma);
            tookAny = true;
          }
          continue;
        }
        tookAny = true;
        // Entries another's shared row already placed.
        const done = new Set<ImportEntry>();
        // The word's entries by headword, in the order of its senses.
        const placed = new Map<string, Array<number>>();
        const place = (lemma: string, id: number) =>
          placed.set(lemma, [...(placed.get(lemma) ?? []), id]);
        for (const entry of entries) {
          if (done.has(entry)) continue;
          // Only rows its own spellings reach (a sense of 甲字 alone is
          // no sense of 乙字); function words stay Wiktionary's.
          const mine = rowsOf.get(entry)!;
          const free = mine.filter(
            (row) => !taken.has(row.id) && !FUNCTION_POS.has(row.pos),
          );
          if (
            FUNCTION_POS.has(entry.pos) &&
            mine.some((row) => row.pos === entry.pos)
          ) {
            continue;
          }
          // The row of the same part of speech, as the sources tag it
          // (`本` the counter, not `本` the prefix: both `X`).
          const found =
            free.find(
              (row) =>
                row.pos === entry.pos && row.sourcePos === entry.sourcePos,
            ) ??
            free.find((row) => row.pos === entry.pos) ??
            (entry.pos === "NOUN"
              ? // A noun that is also a な-adjective, where Wiktionary has
                // only the adjective (ナンセンス): the same word, unless an
                // adjective of the item reaches that row too.
                ((alsoAdjective(entry)
                  ? free.find(
                      (row) =>
                        row.pos === "ADJ" &&
                        !entries.some(
                          (other) =>
                            other.pos === "ADJ" &&
                            rowsOf.get(other)!.some((r) => r.id === row.id),
                        ),
                    )
                  : undefined) ??
                // The supplement has no names: its noun is Wiktionary's
                // name (東京 "Tokyo"), or takes its place (道端 "roadside").
                free.find((row) => row.pos === "PROPN"))
              : undefined);
          if (found !== undefined) {
            // A row the word's other spellings (clusters) reach too
            // (あれこれ, with 彼是 and 彼此) takes the senses all of them
            // have, and each its others as an entry of its own spellings.
            const sharers = entries.filter(
              (other) =>
                other === entry ||
                (other.lemma !== entry.lemma &&
                  other.pos === entry.pos &&
                  rowsOf.get(other)!.some((row) => row.id === found.id)),
            );
            const common = entry.senses.filter((sense) =>
              sharers.every((other) =>
                other.senses.some((o) => sameSense(o, sense)),
              ),
            );
            // A name with no sense the spellings share stays a name.
            const own =
              found.pos === "PROPN" &&
              !namesSomething(entry) &&
              common.length > 0
                ? moveName(found, entry, item)
                : found;
            if (common.length > 0) setSenses(own, { ...entry, senses: common });
            // A loanword's kanji find Wiktionary's katakana word (以色列).
            for (const form of item.rareKanji ?? []) {
              store.insertForm.run(form, own.id, FormSource.Inflection);
            }
            taken.set(own.id, item);
            if (common.length > 0) place(own.lemma, own.id);
            takenAs.set(own.id, readingOf(entry));
            reorderReadings(own.id, readingOf(entry));
            tally.replaced++;
            for (const other of sharers) {
              done.add(other);
              const extra = other.senses.filter(
                (sense) => !common.some((c) => sameSense(c, sense)),
              );
              if (extra.length > 0) {
                insert(item, { ...other, senses: extra }, other.lemma);
              }
            }
            continue;
          }
          // Another word that took a row read so too.
          const others = mine.filter(
            (row) =>
              row.pos === entry.pos &&
              taken.has(row.id) &&
              taken.get(row.id) !== item,
          );
          if (
            item.priority === undefined &&
            others.some((row) => takenAs.get(row.id) === readingOf(entry))
          ) {
            // A rarer word read so: the common one has the senses.
            continue;
          }
          // A word read otherwise than the one that took the row is a word
          // of its own, and the row is no longer read so (四時 read しじ
          // "the four seasons", by 四時 read よじ "four o'clock").
          for (const row of others) {
            const first = takenAs.get(row.id);
            if (first !== undefined && first !== readingOf(entry)) {
              reorderReadings(row.id, first, readingOf(entry));
            }
          }
          // Under its word's headword, with the pronunciations of an entry
          // read only as it is (上手 read うわて takes none of じょうず's).
          const head = mine[0];
          if (head === undefined) {
            place(entry.lemma, insert(item, entry, entry.lemma));
          } else {
            const reading = readingOf(entry);
            const same = mine.find((row) =>
              (row.readings?.split("\t") ?? [reading]).every(
                (r) => r === reading,
              ),
            );
            place(head.lemma, insert(item, entry, head.lemma, same?.id));
          }
        }
        for (const ids of placed.values()) if (ids.length > 1) orders.push(ids);
      }
      if (tookAny) used.add(item);
    }
  })();
  // In the file's order, as the supplement writes them.
  const rest = supplement.filter((item) => !used.has(item));
  return { rest, tally, orders };
};
