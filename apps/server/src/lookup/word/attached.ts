import { attachedSplits, type Split, splitAllows } from "@dict/core/attached";
import type { DictionaryDb } from "@dict/core/DictionaryDb";
import {
  formatReading,
  formatReadings,
  parseReadings,
} from "@dict/core/formGrammar";
import type { Affix, Attached } from "@dict/core/language";
import { lookupKey } from "@dict/core/lookupKey";
import {
  findEntriesByForm,
  type LookupEntry,
  type LookupResult,
  type Segment,
  weighedEntries,
} from "../common/entries.ts";
import { formRows } from "../common/forms.ts";
import { afterArticle, firstVowel } from "../common/vowelMarks.ts";
import { surfaceSlices } from "./compounds/lookup.ts";

/** A reading this many times rarer than the first isn't shown. */
const SHOWN_WITHIN = 200;

/** What a word counts for where another reading of the same word wins (`rarelyWhole`, a verb with an article). */
const RARELY_WHOLE = 0.01;

type Weighed = ReturnType<typeof weighedEntries>[number];

/**
 * What a reading counts for whose first short word has another vowel than the
 * text writes on it: `كُتب` is no `كَـ` "like" and `تب`.
 */
const OTHER_VOWEL = 0.01;

/** One way to read the word: whole (no `split`), or a word and its affixes. */
type Reading = {
  readonly split?: Split;
  /** The word's entries, the most common first, each with the affixes' `share` counted. */
  readonly words: ReadonlyArray<Weighed>;
  readonly weight: number;
};

const idOf = ({ lemma, pos, senses }: LookupEntry): string =>
  JSON.stringify([lemma, pos, senses]);

/** The entries that explain an affix: the lemma it `shows`, of its `pos` when it names one. */
const affixEntries = (
  db: DictionaryDb,
  affix: Affix,
): ReadonlyArray<LookupEntry> => {
  const spelled = findEntriesByForm(db, affix.shows).filter(
    (entry) => entry.lemma === affix.shows,
  );
  const own = spelled.filter((entry) => entry.pos === affix.pos);
  return own.length > 0 ? own : spelled;
};

/** What a label with this in front says too, not only (`formGrammar.tagged`'s `partly`). */
const PARTLY = /^or /u;

/**
 * The entry without the labels the word written onto it rules out
 * (`notWith`): `أعطني` is "give me!", not also "I give me", so `1st person, or
 * command` is `command`. An entry with no other label keeps its own.
 */
const withoutLabels = (
  entry: LookupEntry,
  notWith: ReadonlyArray<string>,
): LookupEntry => {
  if (entry.formGrammar === undefined || notWith.length === 0) return entry;
  const readings = parseReadings(entry.formGrammar, new Set());
  let changed = false;
  let emptied = false;
  const kept = readings.flatMap((reading) => {
    const labels = reading.label?.split("/") ?? [];
    const left = labels.filter((label) => !notWith.includes(label));
    if (left.length === labels.length) return [reading];
    changed = true;
    emptied ||= left.length === 0;
    return left.length === 0 ? [] : [{ ...reading, label: left.join("/") }];
  });
  if (!changed) return entry;
  const said = kept.map((reading) =>
    emptied && reading.label !== undefined
      ? { ...reading, label: reading.label.replace(PARTLY, "") }
      : reading,
  );
  return said.length === 0 ||
    (emptied && said.every(({ label }) => label === "past"))
    ? entry
    : { ...entry, formGrammar: formatReadings(said) };
};

const readingOf = (
  words: ReadonlyArray<Weighed>,
  split?: Split,
  share = split?.share ?? 1,
): Reading | undefined => {
  if (words.length === 0) return undefined;
  const weighed = words.map((word) => ({
    ...word,
    weight: word.weight * share,
  }));
  return {
    words: weighed,
    weight: Math.max(...weighed.map(({ weight }) => weight)),
    ...(split === undefined ? {} : { split }),
  };
};

/**
 * Of splits whose word the grammar file lists, the one that leaves the
 * longest is at least as common as the others: `لأنه` is `لأن` "because" and
 * `ه`, not `ل`, `أن` "that" and `ه`.
 */
const settleListed = (readings: Array<Reading>): void => {
  const listed = readings.filter(({ split, words }) =>
    words.some(
      ({ entry, line }) =>
        line && lookupKey(entry.lemma).length === split?.host.length,
    ),
  );
  if (listed.length < 2) return;
  const length = (reading: Reading) => reading.split?.host.length ?? 0;
  const longest = Math.max(...listed.map(length));
  const most = Math.max(...listed.map(({ weight }) => weight));
  for (const reading of listed) {
    if (length(reading) !== longest || reading.weight === most) continue;
    const by = (most * 1.01) / reading.weight;
    readings[readings.indexOf(reading)] = {
      ...reading,
      weight: reading.weight * by,
      words: reading.words.map((word) => ({
        ...word,
        weight: word.weight * by,
      })),
    };
  }
};

/**
 * A word and the short words written onto it (`attached`), read every way
 * both have entries, the most common reading first: Arabic `وكتابه` is
 * `كتاب` "book", then `و` "and" and `ه` "his", a segment for each. The
 * reading's own words come first, since they carry the meaning, then its
 * affixes, then the other readings' words, which the sentence may mean
 * instead (`وجد` "to find", and `و` + `جد` "grandfather"); those are in the
 * word's own segment. A word read whole
 * first has no segments; one the grammar file lists is read whole.
 *
 * `nounNext` says whether the sentence goes on with a noun, and is asked only
 * where that decides. A word that splits no way is `whole`, with a verb after
 * its participle's own entry; undefined where `whole` stands as it is.
 */
export const attachedResult = (
  db: DictionaryDb,
  attached: Attached | undefined,
  word: string,
  whole: LookupResult,
  nounNext?: () => boolean,
): LookupResult | undefined => {
  if (attached === undefined) return undefined;
  const key = lookupKey(word);
  if (/\s/u.test(key)) return undefined;
  /** A split's parts as the text writes them, with its vowel marks. */
  const slicesOf = (split: Split) =>
    surfaceSlices(word, [
      ...split.before.map(({ text }) => text),
      split.written,
      ...(split.after === undefined ? [] : [split.after.text]),
    ]);
  const writtenOf = (split: Split) => {
    const written = slicesOf(split)?.[split.before.length] ?? split.written;
    return split.before.at(-1)?.affix.pos === "DET"
      ? afterArticle(written)
      : written;
  };
  const splits = attachedSplits(attached, key).map((split) => ({
    split,
    words: weighedEntries(db, split.host, writtenOf(split), (pos, lemma) =>
      splitAllows(split, pos, lemma),
    ).map((word) => ({
      ...word,
      entry: withoutLabels(word.entry, split.after?.affix.notWith ?? []),
    })),
  }));
  const rare = new Set(
    attached.rarelyWhole.map((label) => formatReading({ label, tags: [] })),
  );
  const isRare = (grammar: string): boolean => {
    const labels = grammar.split(", ");
    if (!labels.some((label) => rare.has(label))) return false;
    return labels.every((label) => rare.has(label)) || nounNext?.() === false;
  };
  const startOf = (before: Split["before"]) =>
    before.map(({ text }) => text).join("+");
  /**
   * `words` read with no `after`; those a split with one has too, after the
   * same `before`, count for little: it says whose the word is as well
   * (`صديقي` "my friend"), unless the form has a label that tells it apart
   * (`معلمي` "teachers of") and the sentence has a noun next, for it to be
   * the teachers of; else it is "my teacher" (`nounNext`).
   */
  const withoutAfter = (
    words: ReadonlyArray<Weighed>,
    before: Split["before"],
  ): ReadonlyArray<Weighed> => {
    const withAfter = new Set(
      splits.flatMap(({ split, words }) =>
        split.after !== undefined && startOf(split.before) === startOf(before)
          ? words.map(({ entry }) => idOf(entry))
          : [],
      ),
    );
    return words
      .map((word) =>
        withAfter.has(idOf(word.entry)) &&
        (word.entry.formGrammar === undefined || isRare(word.entry.formGrammar))
          ? { ...word, weight: word.weight * RARELY_WHOLE }
          : word,
      )
      .sort((a, b) => b.weight - a.weight);
  };
  // Words with an article (`الخارج` "the outside") that has a word to go on.
  const articled = new Set(
    splits.flatMap(({ split, words }) => {
      const article = split.before.at(-1);
      return article?.affix.pos === "DET" && words.length > 0
        ? [article.text + split.host]
        : [];
    }),
  );
  const participles = new Set(attached.participles);
  /** Only participle labels, or none, as a declined one has (`جالسين`). */
  const maybeParticiple = (grammar: string | null | undefined): boolean =>
    parseReadings(grammar, new Set()).every(
      ({ label }) =>
        label?.split("/").every((one) => participles.has(one)) === true,
    );
  /** The verbs one of `words` is the participle of: `شَغَلَ` for `مَشْغُول` "busy". */
  const verbsOf = (words: ReadonlyArray<Weighed>): ReadonlySet<string> =>
    new Set(
      participles.size === 0
        ? []
        : words.flatMap(({ entry }) =>
            entry.pos === "NOUN" || entry.pos === "ADJ"
              ? formRows(db, lookupKey(entry.lemma)).flatMap((row) =>
                  row.pos === "VERB" &&
                  row.grammar !== null &&
                  maybeParticiple(row.grammar)
                    ? [row.lemma]
                    : [],
                )
              : [],
          ),
    );
  /**
   * A verb has no article: the word is its participle, which has an entry
   * (`خَارِج`, not "to go out"). One without the article is it too where the
   * form says nothing else of the verb (`مشغول`: `مَشْغُول` "busy", not "to
   * occupy").
   */
  const withoutVerbs = (
    words: ReadonlyArray<Weighed>,
    host: string,
  ): ReadonlyArray<Weighed> => {
    const verbs = verbsOf(words);
    if (!articled.has(host) && verbs.size === 0) return words;
    return words
      .map((word) =>
        word.entry.pos === "VERB" &&
        !word.line &&
        (articled.has(host) ||
          (verbs.has(word.entry.lemma) &&
            maybeParticiple(word.entry.formGrammar)))
          ? { ...word, weight: word.weight * RARELY_WHOLE }
          : word,
      )
      .sort((a, b) => b.weight - a.weight);
  };
  /** `whole` so ordered, for a word that splits no way; undefined where it already is. */
  const participleFirst = (): LookupResult | undefined => {
    if (participles.size === 0 || whole.segments !== undefined)
      return undefined;
    const words = weighedEntries(db, word, word);
    const order = withoutVerbs(words, key).map(({ entry }) => idOf(entry));
    if (order.every((id, i) => id === idOf(words[i]!.entry))) return undefined;
    // What the word's own lookup finds besides (archaic words) stays in place.
    const known = whole.entries
      .filter((entry) => order.includes(idOf(entry)))
      .sort((a, b) => order.indexOf(idOf(a)) - order.indexOf(idOf(b)));
    let next = 0;
    return {
      entries: whole.entries.map((entry) =>
        order.includes(idOf(entry)) ? known[next++]! : entry,
      ),
    };
  };
  /**
   * A form with "my" written on, or spelled like one with it, has no article:
   * `المنزلي` is "the domestic", not "the two houses of".
   */
  const withoutConstruct = (
    words: ReadonlyArray<Weighed>,
    { before, host }: Split,
  ): ReadonlyArray<Weighed> => {
    if (before.at(-1)?.affix.pos !== "DET") return words;
    const withAfter = new Set(
      attachedSplits(attached, host).flatMap((split) =>
        split.after === undefined || split.before.length > 0
          ? []
          : weighedEntries(db, split.host, split.written, (pos, lemma) =>
              splitAllows(split, pos, lemma),
            ).map(({ entry }) => idOf(entry)),
      ),
    );
    return words
      .map((word) =>
        word.entry.formGrammar !== undefined && withAfter.has(idOf(word.entry))
          ? { ...word, weight: word.weight * RARELY_WHOLE }
          : word,
      )
      .sort((a, b) => b.weight - a.weight);
  };
  const vowelsFit = (split: Split) => {
    const slices = slicesOf(split);
    return split.before.every(({ affix }, i) => {
      const written = firstVowel(slices?.[i] ?? "");
      return written === undefined || written === firstVowel(affix.shows);
    });
  };
  const readings = splits.flatMap(({ split, words }) => {
    const reading = readingOf(
      withoutVerbs(
        split.after === undefined
          ? withoutConstruct(withoutAfter(words, split.before), split)
          : words,
        split.host,
      ),
      split,
      split.share * (vowelsFit(split) ? 1 : OTHER_VOWEL),
    );
    return reading === undefined ? [] : [reading];
  });
  if (readings.length === 0) return participleFirst();
  const own = readingOf(
    withoutVerbs(
      withoutAfter(
        weighedEntries(db, word, word).filter(
          ({ entry }) =>
            !attached.splits.includes(entry.pos) ||
            lookupKey(entry.lemma) === key,
        ),
        [],
      ),
      key,
    ),
  );
  settleListed(readings);
  // A word the grammar file lists as written is that word: `لأن` "because"
  // has a line, and no reader wants it as `ل` "to" and `أن` "that".
  const listed =
    own?.words.some(
      ({ entry, line }) => line && lookupKey(entry.lemma).length === key.length,
    ) === true;
  const ranked = [...(own === undefined ? [] : [own]), ...readings].sort(
    (a, b) =>
      (listed ? Number(b === own) - Number(a === own) : 0) ||
      b.weight - a.weight,
  );
  const first = ranked[0]!;
  const seen = new Set<string>();
  const unseen = (entry: LookupEntry) => {
    const id = idOf(entry);
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  };
  const words = first.words
    .map(({ entry }) => entry)
    .filter((entry) => unseen(entry));
  const { split } = first;
  const affixes =
    split === undefined
      ? []
      : [...split.before, ...(split.after === undefined ? [] : [split.after])];
  const explained = affixes.map(({ text, affix }) => ({
    text,
    entries: affixEntries(db, affix).filter(unseen),
  }));
  const others = ranked
    .slice(1)
    .flatMap((reading) => reading.words)
    .filter(({ weight }) => weight * SHOWN_WITHIN >= first.weight)
    .sort((a, b) => b.weight - a.weight)
    .map(({ entry }) => entry)
    .filter(unseen);
  // What only the word's own lookup finds (phrases, archaic words).
  const rest = whole.entries.filter(
    (entry) =>
      own?.words.every(({ entry: known }) => known.lemma !== entry.lemma) ===
        true && unseen(entry),
  );
  const entries = [
    ...words,
    ...explained.flatMap((affix) => affix.entries),
    ...others,
    ...rest,
  ];
  if (split === undefined) return { entries };
  const slices = slicesOf(split);
  if (slices === undefined) return { entries };
  const affixesEnd =
    words.length + explained.flatMap((affix) => affix.entries).length;
  let next = words.length;
  const segments = slices.map((text, i): Segment => {
    // The other readings go with the word, after its own entries: a client
    // shows an entry of no segment first, as the whole word's.
    if (i === split.before.length) {
      return {
        text,
        entries: entries.flatMap((_, k) =>
          k < words.length || k >= affixesEnd ? [k] : [],
        ),
      };
    }
    const affix = explained[i < split.before.length ? i : i - 1]!;
    const from = next;
    next += affix.entries.length;
    return affix.entries.length === 0
      ? { text }
      : { text, entries: affix.entries.map((_, k) => from + k) };
  });
  return { entries, segments };
};
