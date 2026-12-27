import type { DictionaryDb } from "@dict/core/DictionaryDb";
import { lookupKey } from "@dict/core/lookupKey";
import {
  MORE_COMMON_THAN_SPELLED_KEY,
  MOST_COMMON_FIRST_KEY,
} from "@dict/core/schema";
import type { RankedRow } from "./ranking.ts";
import { marksAllow } from "./vowelMarks.ts";

/** Whether `form` reaches entry `id`: is it one of that entry's forms. */
const isFormOf = (db: DictionaryDb, form: string, id: number): boolean =>
  db.$client
    .query<{ one: number }, [string, number]>(
      "SELECT 1 AS one FROM forms WHERE form = ? AND entry_id = ?",
    )
    .get(form, id) !== null;

/**
 * Whether two of the entries of form `key` are forms of one word: the
 * headword of either is a form of the other (`люди` of `человек`, the noun
 * `следующее` of the adjective `следующий`, which is a participle of
 * `следовать`), other than by being `key` itself (`как` is a form of `ка́ка`
 * only as the word looked up). Their counts can't be told apart, since they
 * share their forms.
 */
const related = (
  db: DictionaryDb,
  key: string,
  a: RankedRow,
  b: RankedRow,
): boolean => {
  // One spelling capitalised two ways (`alpha`, the name `Alpha`) is two
  // words with their own counts, each a form of the other only by spelling.
  if (lookupKey(a.lemma) === lookupKey(b.lemma)) return false;
  const formOf = (x: RankedRow, y: RankedRow) => {
    const headword = lookupKey(x.lemma);
    return headword !== key && isFormOf(db, headword, y.id);
  };
  return formOf(a, b) || formOf(b, a);
};

/**
 * How many times as common a word must be to go before another of a tier,
 * each word's count divided by the square root of its number of forms (a
 * verb has many more forms than a noun, but its common ones are as common).
 * Measured on fr, es and ru swaps (2026-12-02): by whole words, `notions`
 * "notions" went to `noter` (11 times as common) and `actuales` to `actuar`;
 * per form, `soutiens` to `soutien` (14 times) and `m'inquiète` to `inquiet`.
 * By the square root the wrong ones were all under 3 times and the right ones
 * (`лет` as `год`, `cuestiones` as `cuestión`, `versions` as `version`)
 * nearly all over 5.
 */
const CLEARLY_MORE_COMMON = 5;

const spelledFactors = new WeakMap<DictionaryDb, number>();

/**
 * How many times as common a word must be to go before a word spelled as the
 * form is (`rankedRows`' steps 3 and 4), which it otherwise follows: the
 * file's `MORE_COMMON_THAN_SPELLED_KEY` (Latvian: `laika` is `laiks` "time",
 * 3,550, before the dog breed `laika`, 3), else never. Far over
 * `CLEARLY_MORE_COMMON`, since the spelling is the better guess between words
 * about as common (`passe` "pass" before `passer`, which the sentence moves).
 */
const moreCommonThanSpelled = (db: DictionaryDb): number => {
  let factor = spelledFactors.get(db);
  if (factor === undefined) {
    const row = db.$client
      .query<{ value: string }, [string]>(
        "SELECT value FROM meta WHERE key = ?1",
      )
      .get(MORE_COMMON_THAN_SPELLED_KEY);
    // anything but a finite number (a file written by hand) is no setting
    const value = row === null ? Infinity : Number(row.value);
    factor = Number.isFinite(value) ? value : Infinity;
    spelledFactors.set(db, factor);
  }
  return factor;
};

const commonFirstFiles = new WeakMap<DictionaryDb, boolean>();

/** Whether the file orders a form's words by how common they are (`MOST_COMMON_FIRST_KEY`). */
const mostCommonFirst = (db: DictionaryDb): boolean => {
  let set = commonFirstFiles.get(db);
  if (set === undefined) {
    set =
      db.$client
        .query<{ value: string }, [string]>(
          "SELECT value FROM meta WHERE key = ?1",
        )
        .get(MOST_COMMON_FIRST_KEY)?.value === "1";
    commonFirstFiles.set(db, set);
  }
  return set;
};

/** What a name's count is worth beside another word's: the counts are of spellings, which it shares. */
const NAME_SHARE = 0.05;

/** The forms a word is taken to have whose count is only a guess from its headword; a grammar line is weighed as its own form only. */
const GUESSED_FORMS = 12;

/** Whether `key` is the headword, or it with the article written on (`الكتاب`). */
const isHeadword = (key: string, lemma: string): boolean => {
  const headword = lookupKey(lemma);
  return key === headword || key === `ال${headword}`;
};

/** How much likelier a word is met as its headword than as each other form, on average. */
const AS_HEADWORD = 4;

/**
 * What a word counts for when the vowel marks the text writes are another
 * word's (`marksAllow`). Not nothing: a text may have them wrong.
 */
const OTHER_MARKS = 0.001;

/** Fewest forms of a verb with its whole table, not an entry for one form (`تَعَالَ` "come here"). */
const WHOLE_TABLE = 20;

/** Whether the marks of the word as the text `written` it allow `row`'s word. */
export const marksAllowRow = (
  written: string,
  row: Pick<RankedRow, "lemma" | "pos" | "grammar">,
): boolean =>
  marksAllow(written, row.lemma, {
    pos: row.pos,
    plural: isPluralLabel(row.grammar),
  });

/**
 * How common one form of a word is, by its count: over the square root of
 * its number of forms, as `CLEARLY_MORE_COMMON` weighs them. Never zero, so
 * the readings of a word nobody counted keep an order. `written` is the form
 * with the marks the text writes.
 */
const commonness = (key: string, written: string, row: RankedRow): number =>
  (((row.frequency ?? 0) + 0.5) /
    Math.sqrt(
      row.line === 1 ? 1 : Math.max(1, row.formCount ?? GUESSED_FORMS),
    )) *
  (isHeadword(key, row.lemma) ? AS_HEADWORD : 1) *
  (row.pos === "PROPN" ? NAME_SHARE : 1) *
  (marksAllowRow(written, row) ? 1 : OTHER_MARKS);

/**
 * `commonness` of each row. A word the text's marks don't allow weighs less
 * than every one they do. Two verbs the form is the headword of are weighed
 * by their counts alone, and trade places by them: how many forms each has
 * listed says more of its page than of the verb (`وَقَعَ` "to happen" has 102,
 * `وَقَّعَ` "to sign" 46, and is the rarer).
 */
export const commonnesses = (
  key: string,
  written: string,
  rows: ReadonlyArray<RankedRow>,
): ReadonlyMap<RankedRow, number> => {
  const weights = new Map(
    rows.map((row) => [row, commonness(key, written, row)]),
  );
  const allowed = rows.filter((row) => marksAllowRow(written, row));
  const least = Math.min(...allowed.map((row) => weights.get(row)!));
  for (const row of rows) {
    if (allowed.includes(row)) continue;
    weights.set(row, Math.min(weights.get(row)!, least / 2));
  }
  const verbs = allowed.filter(
    (row) =>
      row.pos === "VERB" &&
      row.line === 0 &&
      row.frequency !== null &&
      (row.formCount ?? 0) >= WHOLE_TABLE &&
      lookupKey(row.lemma) === key,
  );
  const places = verbs.map((row) => weights.get(row)!).sort((a, b) => b - a);
  verbs
    .sort((a, b) => b.frequency! - a.frequency!)
    .forEach((row, i) => weights.set(row, places[i]!));
  return weights;
};

/** A letter's own entry and the like come last whatever their count (`rankedRows`' step 2). */
export const isLetterRow = (row: RankedRow): boolean =>
  row.tier.slice(row.tier.indexOf(",") + 1).startsWith("1");

/** A piece written onto another word (`ـهُمْ` "them"), which the word alone (`هم` "they") is not. */
export const isAffixRow = (row: RankedRow): boolean =>
  /^[-ـ]|[-ـ]$/u.test(row.lemma);

/**
 * `rows` for a file with `mostCommonFirst`: a phrase the word is a form of
 * after the words, then letters and affixes.
 */
const byCommonness = (
  key: string,
  written: string,
  rows: ReadonlyArray<RankedRow>,
): ReadonlyArray<RankedRow> => {
  // One letter is only ever written onto a word: its affix is what it is,
  // unless the grammar file has the letter by itself (`م` "AD").
  const last = (row: RankedRow) =>
    key.length === 1 && row.line === 1 && !isAffixRow(row)
      ? -2
      : isAffixRow(row)
        ? key.length === 1
          ? -1
          : 2
        : isLetterRow(row)
          ? 2
          : row.lemma.includes(" ")
            ? 1
            : 0;
  const weights = commonnesses(key, written, rows);
  return rows
    .map((row, i) => ({ row, i }))
    .sort(
      (a, b) =>
        last(a.row) - last(b.row) ||
        weights.get(b.row)! - weights.get(a.row)! ||
        a.i - b.i,
    )
    .map(({ row }) => row);
};

/** The rank's characters of steps 3 and 4, spelling (`rankedRows`' `tier`: `case,t1t2t3t4…`). */
const SPELLING_AT = 3;

const spellingOf = (tier: string): string => {
  const at = tier.indexOf(",") + SPELLING_AT;
  return tier.slice(at, at + 2);
};

/**
 * The tier words are weighed together in: with the spelling steps left out
 * where the file has `moreCommonThanSpelled`, else the whole tier (merging
 * them moves more than the spelling: a verb split from another of the group
 * goes after it, `браться` after `брать`).
 */
const groupOf = (tier: string, acrossSpelling: boolean): string => {
  if (!acrossSpelling) return tier;
  const at = tier.indexOf(",") + SPELLING_AT;
  return tier.slice(0, at) + tier.slice(at + 2);
};

/**
 * A word whose weighed count is under this is barely written at all, so a
 * word it shares forms with may pass it all the same: `jumtu` is `jumts`
 * "roof" (203) before `jumt` "to thatch" (1), though `jumts` is also `jumt`'s
 * participle and `jumt` the noun's vocative. Only a count of the word's own
 * forms says so, and not a name's: `У Миколаєві` stays the city
 * `Миколаїв` (0), not the name `Микола` (34). Half an occurrence per form,
 * since counts of shared forms are estimates: `vācu` "German" stays `vāci`
 * (2 over 5 forms, 0.9), not `vākt` "to collect".
 */
const BARELY_WRITTEN = 0.5;

/**
 * Step 6, with word counts (`entries.frequency`): within a tier, a word the
 * form belongs to goes before the ones the import put first when it is
 * `CLEARLY_MORE_COMMON` and capitalised alike, and before a word spelled as
 * the form (steps 3 and 4) when it is `moreCommonThanSpelled` (the counts are
 * lowercased), so `лет` gives `год` "year" before `лето` "summer", and
 * `подам` `подать` "to give" before `под` "hearth". A word goes past no
 * word it is a form of, or that is a form of it (`related`): `armi` is
 * `arma` "weapon" before `arme` "blazon", though `arma` is also a form of
 * `armare`, which stays after it, unless the word is barely written
 * (`BARELY_WRITTEN`). A word's own entries
 * keep theirs (Wiktionary's, by etymology and part of speech): the counts
 * are of spellings, which they share.
 */
export const byWordFrequency = (
  db: DictionaryDb,
  key: string,
  written: string,
  rows: ReadonlyArray<RankedRow>,
): ReadonlyArray<RankedRow> => {
  if (mostCommonFirst(db)) return byCommonness(key, written, rows);
  // A group's rows need not be next to each other once the spelling steps
  // are left out (a grammar line spelled otherwise sorts between them): each
  // group is weighed whole, and its words, each with all its rows, take the
  // places its words had, in their new order.
  const acrossSpelling = moreCommonThanSpelled(db) !== Infinity;
  const groups = new Map<string, Array<RankedRow>>();
  for (const row of rows) {
    const group = groupOf(row.tier, acrossSpelling);
    const list = groups.get(group);
    if (list === undefined) groups.set(group, [row]);
    else list.push(row);
  }
  const place = new Map(rows.map((row, i) => [row, i]));
  const at = new Map<number, ReadonlyArray<RankedRow>>();
  for (const groupRows of groups.values()) {
    const words = weighed(db, key, groupRows);
    const places = words
      .map((word) => Math.min(...word.map((row) => place.get(row)!)))
      .sort((a, b) => a - b);
    words.forEach((word, i) => at.set(places[i]!, word));
  }
  return usualWordFirst(
    db,
    key,
    rows.flatMap((_, i) => at.get(i) ?? []),
  );
};

/** Whether a form's stored label (`forms.grammar`) says it is a plural: `=plural`, or with a case `nom pl`; not `=or plural`, a singular too. */
const isPluralLabel = (grammar: string | null): boolean =>
  grammar !== null && /(?<!=or )\bpl(ural)?\b/.test(grammar);

/** `CLEARLY_MORE_COMMON` for a rare word with forms besides the one looked up (`usualWordFirst`). */
const FAR_MORE_COMMON = 20;

/** Whether entry `id` has a form besides `key` that says what it is (a plural); only those have an index by entry. */
const hasOtherForms = (db: DictionaryDb, key: string, id: number): boolean =>
  db.$client
    .query<{ one: number }, [number, string]>(
      "SELECT 1 AS one FROM forms WHERE entry_id = ? AND grammar IS NOT NULL AND form <> ? LIMIT 1",
    )
    .get(id, key) !== null;

/** An entry's glosses, as stored. */
const glossesOf = (db: DictionaryDb, id: number): string =>
  db.$client
    .query<{ text: string }, [number]>(
      "SELECT group_concat(glosses, ' ') AS text FROM senses WHERE entry_id = ?",
    )
    .get(id)?.text ?? "";

/**
 * A word whose own entry has a rare meaning goes after the common word it is
 * a form of, of the same part of speech: Spanish `partes` is `parte` "part"
 * before "genitalia", `escucho` `escuchar` "to listen" before "I'm all
 * ears". Only an entry with no other form of its own (`formCount` null, so
 * `casarse` and Italian `sete` "thirst" stay), only for a noun's plural or a
 * verb's form, and only when the other word is `CLEARLY_MORE_COMMON`. Its
 * count may be a guess here: a noun whose plural has an entry too has no form
 * to itself (`flor`, `flores`). A noun with a plural of its own (`sole` "sun",
 * beside `sola`) gives way only to a `FAR_MORE_COMMON` one (`vite` "screw" to
 * `vita`). A line of the grammar file stays first: it says more than the word
 * it is a form of (French `pourrait` "could, might" before `pouvoir` "can",
 * `courses` "shopping" before `course` "race"). A word the rare entry itself
 * is a form of comes after the others: Italian `amo`, "Rome form of abbiamo …
 * of avere", is `amare` "to love" first.
 */
const usualWordFirst = (
  db: DictionaryDb,
  key: string,
  rows: ReadonlyArray<RankedRow>,
): ReadonlyArray<RankedRow> => {
  const weight = (row: RankedRow) =>
    (row.frequency ?? 0) / Math.sqrt(row.formCount ?? 1);
  const out = [...rows];
  for (const own of rows) {
    if (
      (own.pos !== "NOUN" && own.pos !== "VERB") ||
      own.grammarLine === 1 ||
      own.formCount !== null ||
      own.frequency === null ||
      lookupKey(own.lemma) !== key
    ) {
      continue;
    }
    const passes = (row: RankedRow, factor: number) =>
      weight(row) >= Math.max(1, factor * own.frequency!);
    let usual = out.filter(
      (row, i) =>
        i > out.indexOf(own) &&
        row.pos === own.pos &&
        row.caseClass === own.caseClass &&
        lookupKey(row.lemma) !== key &&
        (row.pos === "VERB" || isPluralLabel(row.grammar)) &&
        passes(row, CLEARLY_MORE_COMMON),
    );
    if (usual.length > 0 && hasOtherForms(db, key, own.id)) {
      usual = usual.filter((row) => passes(row, FAR_MORE_COMMON));
    }
    if (usual.length === 0) continue;
    if (usual.length > 1) {
      const glosses = lookupKey(glossesOf(db, own.id));
      const named = (row: RankedRow) =>
        glosses.includes(`of ${lookupKey(row.lemma)}`);
      usual.sort((a, b) => Number(named(a)) - Number(named(b)));
    }
    const rest = out.filter((row) => !usual.includes(row));
    rest.splice(rest.indexOf(own), 0, ...usual);
    out.splice(0, out.length, ...rest);
  }
  return out;
};

/** A form's stored label that says it is a participle: `=pass ptcp`. */
const PARTICIPLE_LABEL = /\bptcp\b/;

/** `byWordFrequency` within one group of rows: its words in order, each with its rows. */
const weighed = (
  db: DictionaryDb,
  key: string,
  groupRows: ReadonlyArray<RankedRow>,
): Array<ReadonlyArray<RankedRow>> => {
  const out: Array<ReadonlyArray<RankedRow>> = [];
  const words = new Map<string, Array<RankedRow>>();
  const lemmas = new Set(groupRows.map((row) => lookupKey(row.lemma)));
  // A verb split from another here (`creerse` from `creer`, whose forms it
  // shares) goes after the tier's words, and doesn't count as a word of
  // its own: `cree` is `creer`, then `crear`, then `creerse`.
  const splitRows: Array<RankedRow> = [];
  const tierRows: Array<RankedRow> = [];
  for (const row of groupRows) {
    // A verb's own page has its headword without the stress marks (`чути` of
    // `чу́ти`), which is no other word's: only its participle goes after an
    // adjective of its own (`разрушенный` "ruined").
    if (
      row.splitFrom !== null &&
      lemmas.has(lookupKey(row.splitFrom)) &&
      (lookupKey(row.splitFrom) !== lookupKey(row.lemma) ||
        PARTICIPLE_LABEL.test(row.grammar ?? ""))
    ) {
      splitRows.push(row);
      continue;
    }
    tierRows.push(row);
    // Capitals make another word: the name `Vale` is not `vale`.
    const word = `${row.caseClass} ${lookupKey(row.lemma)}`;
    const list = words.get(word);
    if (list === undefined) words.set(word, [row]);
    else list.push(row);
  }
  const lists = [...words.values()];
  // A word's weighed count; a guess from its headword (no form count) is
  // no reason to rank it up past a word with a count of its own, but, at
  // most the whole headword's, can be passed. Between two guesses the
  // guesses decide: `armi` is `arma` "weapon" before `arme` "blazon",
  // though neither has a form to itself.
  const weight = (list: ReadonlyArray<RankedRow>, guess: boolean) =>
    Math.max(
      0,
      ...list.map((row) =>
        row.frequency === null || (row.formCount === null && !guess)
          ? 0
          : row.frequency / Math.sqrt(row.formCount ?? 1),
      ),
    );
  // Only a word after the first with a count, its own or a guess, can
  // move up (none without word counts); else no `related` queries.
  const counted = (list: ReadonlyArray<RankedRow>) =>
    list.some((row) => row.formCount !== null);
  // A word counted on its own forms that hardly occur, and no name, whose
  // count may be low only because subtitles seldom name it.
  const barelyWritten = (list: ReadonlyArray<RankedRow>) =>
    list.every(
      (row) =>
        row.pos !== "PROPN" && row.frequency !== null && row.formCount !== null,
    ) && weight(list, false) < BARELY_WRITTEN;
  const canMove = lists.slice(1).some((list) => weight(list, true) > 0);
  if (!canMove) {
    out.push(...tierRows.map((row) => [row]));
  } else {
    // Whether two words are forms of one another, by their place in
    // `lists`: asked only of a word that would move, and once.
    const known = new Map<number, boolean>();
    const linked = (i: number, j: number) => {
      const pair = Math.min(i, j) * lists.length + Math.max(i, j);
      let answer = known.get(pair);
      if (answer === undefined) {
        answer = lists[i]!.some((a) =>
          lists[j]!.some((b) => related(db, key, a, b)),
        );
        known.set(pair, answer);
      }
      return answer;
    };
    // Next, the import order's next word, unless another of its case is
    // clearly more common and no form of a word it would pass. A guess
    // counts only to pass guesses: a word with a count of its own stays
    // ahead of every word that has none.
    const left = lists.map((_, i) => i);
    while (left.length > 0) {
      let next = 0;
      for (let i = 1; i < left.length; i++) {
        const word = left[i]!;
        const passed = left.slice(0, i);
        // Past a word spelled as the form, only with a count of its own:
        // `pirms` "before", counted only as a headword, stays after `pirmā`.
        const spelledAlike =
          spellingOf(lists[word]![0]!.tier) ===
          spellingOf(lists[left[next]!]![0]!.tier);
        const factor = spelledAlike
          ? CLEARLY_MORE_COMMON
          : moreCommonThanSpelled(db);
        if (
          lists[word]![0]!.caseClass === lists[left[next]!]![0]!.caseClass &&
          weight(
            lists[word]!,
            spelledAlike && !passed.some((before) => counted(lists[before]!)),
          ) >= Math.max(1, factor * weight(lists[left[next]!]!, true)) &&
          !passed.some(
            (before) => linked(word, before) && !barelyWritten(lists[before]!),
          )
        ) {
          next = i;
        }
      }
      out.push(lists[left.splice(next, 1)[0]!]!);
    }
  }
  out.push(...splitRows.map((row) => [row]));
  return out;
};
