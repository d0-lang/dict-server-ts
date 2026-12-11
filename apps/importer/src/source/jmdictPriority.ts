import type { JmdictEntry } from "./jmdict.ts";

/**
 * How common a JMdict spelling is, from its priority tags (`ke_pri`,
 * `re_pri`), as a count for `entries.frequency`, so lookups rank Japanese
 * words read alike by it (`byWordFrequency`): 掛かる (`ichi1`) before 斯かる
 * (none), 時 before 斎. Only the general word lists count: `ichi`, `spec`
 * and `gai` (`1` the first part of a list, `2` the next). The newspaper
 * tags (`news`, `nfXX`) put a newspaper's words first (同市 "the same city"
 * before 動詞 "verb", 辞意 "intent to resign" before 爺).
 *
 * Lookups move a word up only when it is `CLEARLY_MORE_COMMON` (5 times) than
 * the one before it, so the two counts (2 and 1) only put a listed word
 * before one no list has; listed words keep the dump's order.
 */
const countOfTag = (tag: string): number | undefined => {
  if (/^(ichi|spec|gai)1$/.test(tag)) return 2;
  if (/^(ichi|spec|gai)2$/.test(tag)) return 1;
  return undefined;
};

/** A spelling's count from its tags; undefined without any. */
export const priorityCount = (
  tags: ReadonlyArray<string>,
): number | undefined => {
  const counts = tags.flatMap((t) => {
    const count = countOfTag(t);
    return count === undefined ? [] : [count];
  });
  return counts.length === 0 ? undefined : Math.max(...counts);
};

/** A spelling's count, and the reading it holds for. */
export type Priority = {
  readonly readings: ReadonlyArray<string>;
  readonly count: number;
};

/**
 * The counts an entry gives its spellings: each kanji spelling with tags,
 * read as each of its readings (`re_restr`) that has tags too, counted as
 * the rarer of the two (海路 is common, read うなじ it is not); and each
 * reading with tags, as the spelling of a kana word, when the entry is one
 * or is written in kana as a rule.
 */
export const addPriorities = (
  entry: JmdictEntry,
  into: Map<string, Array<Priority>>,
): void => {
  const add = (spelling: string, priority: Priority) => {
    const list = into.get(spelling);
    if (list === undefined) into.set(spelling, [priority]);
    else list.push(priority);
  };
  for (const kanji of entry.kanji) {
    const count = priorityCount(kanji.pri);
    if (count === undefined) continue;
    for (const reading of entry.readings) {
      if (reading.noKanji) continue;
      if (reading.restr.length > 0 && !reading.restr.includes(kanji.text)) {
        continue;
      }
      const read = priorityCount(reading.pri);
      if (read === undefined) continue;
      add(kanji.text, {
        readings: [reading.text],
        count: Math.min(count, read),
      });
    }
  }
  // A reading counts as a kana word's spelling only when the entry is one
  // (no kanji, or a reading without them), or is written in kana as a rule:
  // 付く's つく says nothing of the noun つく ("rafter").
  const kana =
    entry.kanji.length === 0 ||
    entry.senses.filter((s) => s.misc.includes("uk")).length * 2 >
      entry.senses.length;
  for (const reading of entry.readings) {
    if (!kana && !reading.noKanji) continue;
    const count = priorityCount(reading.pri);
    if (count === undefined) continue;
    add(reading.text, { readings: [reading.text], count });
  }
};

/**
 * The count of a headword read `reading` (or any reading, without one): the
 * highest of its spelling's entries that hold for that reading, so 上手 read
 * じょうず takes that entry's tags, not うわて's.
 */
export const countOf = (
  priorities: ReadonlyMap<string, ReadonlyArray<Priority>>,
  lemma: string,
  reading: string | undefined,
): number | undefined => {
  const counts = (priorities.get(lemma) ?? []).flatMap((p) =>
    reading === undefined || p.readings.includes(reading) ? [p.count] : [],
  );
  return counts.length === 0 ? undefined : Math.max(...counts);
};

/**
 * Whether JMdict writes a kanji spelling's word in kana as a rule, by
 * reading: most of the senses that hold for it are marked `uk` (掛かる,
 * 爺, 薬缶), or none is (辞意, 夜間). Kept as `kanji` tab `reading`; a
 * pair two entries disagree on is usually kana if either says so.
 */
export const addKanaUsual = (
  entry: JmdictEntry,
  into: Map<string, boolean>,
): void => {
  for (const kanji of entry.kanji) {
    const senses = entry.senses.filter(
      (s) =>
        s.glosses.length > 0 &&
        (s.stagk.length === 0 || s.stagk.includes(kanji.text)),
    );
    if (senses.length === 0) continue;
    const kana =
      senses.filter((s) => s.misc.includes("uk")).length * 2 > senses.length;
    for (const reading of entry.readings) {
      if (reading.noKanji) continue;
      if (reading.restr.length > 0 && !reading.restr.includes(kanji.text)) {
        continue;
      }
      const key = `${kanji.text}\t${reading.text}`;
      into.set(key, (into.get(key) ?? false) || kana);
    }
  }
};
