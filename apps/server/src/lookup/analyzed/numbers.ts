import { hiragana } from "@dict/core/kana";
import { lookupKey } from "@dict/core/lookupKey";
import type { Morpheme } from "./analyzer/morpheme.ts";
import {
  CHARACTER_MEANING,
  loadEntries,
  type LookupEntry,
} from "../common/entries.ts";
import { supplementPage } from "../common/sources.ts";
import {
  counterReadings,
  exceptionReadings,
  numberValue,
} from "./counterReadings.ts";
import { numberSense } from "./glossNumbers.ts";
import { type Answer, type Click, PLAIN } from "./click.ts";
import { morphemeParts } from "./parts/morphemeParts.ts";
import { type Part, splitResult } from "./parts/part.ts";
import { isCountingLine } from "./parts/pos.ts";
import { endOf, hasPos, type Settings, startOf, type Word } from "./words.ts";

/**
 * `text` with each run of digits written in `numerals` (`10月` -> `十月`,
 * `1998` -> `千九百九十八`, `20000` -> `二万`), or undefined when it has no
 * digits or a number too big for them.
 */
export const inNumerals = (
  text: string,
  numerals: NonNullable<Settings["numerals"]>,
): string | undefined => {
  const { digits, units, myriads } = numerals;
  const digit = [...digits];
  let found = false;
  let tooBig = false;
  const written = text.replace(/[0-9０-９]+/gu, (run) => {
    found = true;
    const values = [...run]
      .map((c) => c.charCodeAt(0) - (c >= "０" ? 0xff10 : 0x30))
      .reverse();
    // Groups of four digits, each but the lowest followed by its myriad.
    const groups: Array<string> = [];
    for (let k = 0; k * 4 < values.length; k++) {
      let group = "";
      for (let p = 3; p >= 0; p--) {
        const d = values[k * 4 + p] ?? 0;
        if (d === 0) continue;
        group +=
          p === 0 ? digit[d]! : (d === 1 ? "" : digit[d]!) + units[p - 1]!;
      }
      if (group === "") continue;
      if (k > myriads.length) tooBig = true;
      groups.unshift(k === 0 ? group : group + myriads[k - 1]!);
    }
    return groups.length === 0 ? digit[0]! : groups.join("");
  });
  return found && !tooBig ? written : undefined;
};

/**
 * A number and the word after it, read as its counter (`10|月`, `5|冊`,
 * `三百|円`). The number's digits are one piece (`10`, not `1` and `0`)
 * with one entry or none: the number's own (`十`), read as the analyzer
 * reads it (`五` as ご, not いつ), never a name or a character (`一` "a
 * surname"). The counter's entries come read as the analyzer reads them
 * (`人` as にん, `月` as がつ), then counter entries (the language's
 * `counters`), then suffixes and
 * affixes (`目` "-th" in `3つ目`, not "eye"), and no names or symbols
 * (`つ` "a giving hand").
 *
 * The whole has entries when the dictionary lists it (`十月`, `三人`), and
 * those hold the irregular readings (`一匹` いっぴき, `三日` みっか); never
 * by its head alone (`年` for `1998年`). Without them, the number and the
 * counter right after it are read by rule (`countedEntries`: `3匹`
 * さんびき, `1998年`), when the language says how.
 *
 * Written with digits, the word is the number and its counter, so of the
 * whole's entries only those of that word are it (`aboutNumber`): `10分` is
 * "ten minutes", though `十分` is mostly "enough".
 */
export const numberLookup = (c: Click): Answer => {
  const { found: w, piece, settings } = c;
  const digits = (m: Morpheme) => /^[0-9０-９]+$/u.test(m.surface);
  // Written as a number: the analyzer also tags words that only stand for
  // one (`何` in `何|億`, `数` in `数|百`), which are words of their own,
  // shown by their own entries.
  const numeralLetters = new Set(
    settings.numerals === undefined
      ? []
      : [
          ...settings.numerals.digits,
          ...settings.numerals.units,
          ...settings.numerals.myriads,
        ].flatMap((numeral) => [...numeral]),
  );
  const isNumber = (m: Morpheme) =>
    hasPos(m.pos, settings.numbers) &&
    (settings.numerals === undefined ||
      digits(m) ||
      [...m.surface].every((letter) => numeralLetters.has(letter)));
  if (c.wider || !w.some(isNumber)) return undefined;
  // Digits make one number (`1|9|9|8`), and so do numerals (`二十|八`);
  // where they meet, each is read by itself (`2|万`, `1|億|2000|万`).
  const pieces: Array<Array<Morpheme>> = [];
  for (const m of w) {
    const before = pieces.at(-1)?.at(-1);
    if (
      before !== undefined &&
      isNumber(m) &&
      isNumber(before) &&
      digits(m) === digits(before)
    ) {
      pieces.at(-1)!.push(m);
    } else {
      pieces.push([m]);
    }
  }
  // As written, and with its digits as numerals (`10` as `十`).
  const spellings = (written: string): ReadonlyArray<string> => {
    const numerals =
      settings.numerals === undefined
        ? undefined
        : inNumerals(written, settings.numerals);
    return numerals === undefined ? [written] : [written, numerals];
  };
  const numberIds = (p: Word): ReadonlyArray<number> => {
    const forms = [
      ...spellings(c.textOf(p)),
      ...(p.length === 1 ? p[0]!.bases : []),
    ];
    const keys = new Set(forms.map(lookupKey));
    const ids = forms
      .flatMap((form) => c.rows(form))
      .filter(
        (row) =>
          keys.has(lookupKey(row.lemma)) &&
          (row.pos === "NUM" || row.pos === "NOUN"),
      )
      .map((row) => row.id);
    // A number's reading is its digits' only when it is one morpheme.
    const [best] = c.byReading(
      [...new Set(ids)],
      p.length === 1 ? [p[0]!.reading] : [],
      (id) => (c.infoOf(id).pos === "NUM" ? 1 : 0),
    );
    return best === undefined ? [] : [best];
  };
  const match = c.matchOf(startOf(w), endOf(w));
  if (pieces.length === 1) {
    const ids = numberIds(w);
    return ids.length === 0
      ? PLAIN
      : { entries: loadEntries(c.db, ids).map((e) => ({ ...e, ...match })) };
  }
  // The whole as the analyzer reads it written in numerals, where it knows
  // the irregular readings (`二人` ふたり, where `2|人` is に + にん).
  const spelled = spellings(c.textOf(w));
  const listed = c.byReading(
    [
      ...new Set(
        spelled
          .flatMap((form) => c.rows(form))
          .filter((row) => row.pos !== "PROPN")
          .map((row) => row.id),
      ),
    ],
    [c.readingOf(spelled.at(-1)!)],
  );
  // Written with digits, the whole is the number and its counter, and
  // what follows them is read after the two as they are read
  // (`pairReadings`): a whole read otherwise is another word (`四つ目` よつめ
  // "four-eyed", not `4つ目` after `四つ` よっつ; `二つ目` ふたつめ is
  // `二つ` ふたつ).
  const counterAt = pieces.findIndex(
    (p, i) => i > 0 && !p.some(isNumber) && pieces[i - 1]!.some(isNumber),
  );
  const pairSaid =
    counterAt === -1 || counterAt === pieces.length - 1
      ? []
      : pairReadings(
          c,
          c.context.slice(startOf(w), startOf(pieces[counterAt]!)),
          c.textOf(pieces[counterAt]!),
        );
  const whole = /[0-9０-９]/u.test(c.textOf(w))
    ? aboutNumber(c, listed).filter(
        (id) =>
          pairSaid.length === 0 ||
          c
            .infoOf(id)
            .readings.some((r) => pairSaid.some((p) => r.startsWith(p))),
      )
    : listed;
  const shown = new Set(whole);
  const overlaps = (p: Word) =>
    startOf(p) < piece.end && endOf(p) > piece.start;
  const parts = pieces.map((p, i): Part => {
    // The number is shown first when it alone is clicked; a click over it
    // and its counter shows the counter first (`g` of `28g`).
    if (p.some(isNumber)) {
      const main =
        overlaps(p) && startOf(p) <= piece.start && endOf(p) >= piece.end;
      return {
        text: c.textOf(p),
        ids: numberIds(p).filter((id) => !shown.has(id)),
        main,
      };
    }
    const main = overlaps(p);
    const [part] = morphemeParts(c, p, shown);
    // After the number: its counter, and what follows that (`目` "-th"
    // in `3|つ|目`). A unit in Latin letters is every entry its spelling
    // finds, with no reading to rank them by: the analyzer reads `g` as the
    // letter's name, and the dictionary has it under `グラム`.
    const counter = pieces.slice(0, i).some((q) => q.some(isNumber));
    const latin = /^\p{Script=Latin}+$/u.test(part!.text);
    const found = latin
      ? [
          ...new Set([
            ...part!.ids,
            ...c
              .rows(part!.text)
              .map((row) => row.id)
              .filter((id) => !shown.has(id)),
          ]),
        ]
      : part!.ids;
    return {
      text: part!.text,
      ids: counter
        ? c.byReading(
            found.filter((id) => !["PROPN", "SYM"].includes(c.infoOf(id).pos)),
            latin ? [] : [p[0]!.reading],
            // Grammar-file lines that count, where the language ranks them
            // (`numberWords`), counter entries, then suffixes (`目` "-th"),
            // then the word, and what the character means last (`円` "yen"
            // before "circular").
            (id) =>
              settings.numberWords.length > 0 && isCountingLine(c, id)
                ? 3
                : settings.counters.includes(c.infoOf(id).sourcePos)
                  ? 2
                  : CHARACTER_MEANING.has(c.infoOf(id).sourcePos)
                    ? -1
                    : c.infoOf(id).pos === "X"
                      ? 1
                      : 0,
          )
        : // A word that stands for a number is read as the analyzer reads
          // it (`何` as なん "how many" in `何|億`, not なに "what").
          c.byReading(part!.ids, [p[0]!.reading]),
      main,
    };
  });
  if (whole.length > 0) {
    // Written with digits, an entry's senses about the number come first
    // (`1つ目` "first (in a series)" before `一つ目`'s "one-eyed").
    const entries = loadEntries(c.db, whole).map((entry) =>
      whole === listed ? entry : numberSensesFirst(c, entry),
    );
    return splitResult(c.db, entries, parts, match);
  }
  // The whole another word, a click on the number and its counter shows
  // the two where the dictionary has them (`つ` of `3つ目`: `三つ` みっつ).
  if (
    listed.length > 0 &&
    counterAt !== -1 &&
    counterAt < pieces.length - 1 &&
    piece.end <= endOf(pieces[counterAt]!)
  ) {
    const end = endOf(pieces[counterAt]!);
    const written = c.context.slice(startOf(w), end);
    // Read as the two are said (`四つ` よっつ "four" before よつ "four
    // things"), the number first.
    const pair = c.byReading(
      listedPair(c, written),
      pairReadings(
        c,
        c.context.slice(startOf(w), startOf(pieces[counterAt]!)),
        c.textOf(pieces[counterAt]!),
      ),
      (id) => (c.infoOf(id).pos === "NUM" ? 1 : 0),
    );
    if (pair.length > 0) {
      return splitResult(
        c.db,
        loadEntries(c.db, pair).map((entry) => numberSensesFirst(c, entry)),
        parts.slice(0, counterAt + 1),
        c.matchOf(startOf(w), end),
      );
    }
  }
  const counted = countedEntries(c, pieces, parts, isNumber);
  if (counted !== undefined) {
    return splitResult(c.db, counted.entries, counted.parts, counted.match);
  }
  // The parts the click covers answer: the one clicked (`冊` of `5冊`), or
  // each of those it covers (`万年` of `8|万|年`, `5冊` without a
  // sentence), which spell the clicked word.
  const covered = parts.filter((_, i) => overlaps(pieces[i]!));
  const first = pieces[parts.indexOf(covered[0]!)];
  const last = pieces[parts.indexOf(covered.at(-1)!)];
  if (
    first !== undefined &&
    last !== undefined &&
    startOf(first) === piece.start &&
    endOf(last) === piece.end
  ) {
    if (covered.every((part) => part.ids.length === 0)) return PLAIN;
    return covered.length === 1
      ? { entries: loadEntries(c.db, covered[0]!.ids) }
      : splitResult(c.db, [], covered, {});
  }
  // A click cut across them: all the parts, which spell the whole.
  if (parts.every((part) => part.ids.length === 0)) return PLAIN;
  return splitResult(c.db, [], parts, match);
};

/**
 * An entry's senses, each with the parts of speech it is besides the
 * entry's, and the pages it is built from.
 */
const sensesOf = (c: Click, id: number) => ({
  senses: c.db.$client
    .query<{ glosses: string; alsoPos: string | null }, [number]>(
      "SELECT glosses, also_pos AS alsoPos FROM senses WHERE entry_id = ? ORDER BY idx",
    )
    .all(id)
    .map((row) => ({
      glosses: JSON.parse(row.glosses) as ReadonlyArray<string>,
      alsoPos:
        row.alsoPos === null
          ? []
          : (JSON.parse(row.alsoPos) as ReadonlyArray<string>),
    })),
  pages: JSON.parse(
    c.db.$client
      .query<{ pages: string | null }, [number]>(
        "SELECT pages FROM entries WHERE id = ?",
      )
      .get(id)?.pages ?? "[]",
  ) as ReadonlyArray<string>,
});

/**
 * Entries for a number and the counter right after it that the dictionary
 * has no entry for (`3匹`, `2026年`), one per reading `counterReadings`
 * gives, said most first, each with the counter's meaning and `match` on
 * the two, and the parts that spell them, as the protocol asks of
 * `segments`: the digits the number begins with in the word before have no
 * entries (`7000` of `約7000|万円`), and a part after the counter is left
 * out (`目` of `3つ目`). Undefined when the word has no such pair or the
 * language reads none.
 */
const countedEntries = (
  c: Click,
  pieces: ReadonlyArray<Word>,
  parts: ReadonlyArray<Part>,
  isNumber: (m: Morpheme) => boolean,
):
  | {
      entries: ReadonlyArray<LookupEntry>;
      parts: ReadonlyArray<Part>;
      match: Pick<LookupEntry, "match">;
    }
  | undefined => {
  const { numerals, counterReadings: readings } = c.settings;
  if (numerals === undefined || readings === undefined) return undefined;
  // Each counter right after a number, with where its number starts.
  const pairs = pieces.flatMap((p, i) => {
    if (
      i === 0 ||
      p.length !== 1 ||
      isNumber(p[0]!) ||
      !hasPos(p[0]!.pos, readings.tags) ||
      !pieces[i - 1]!.every(isNumber)
    ) {
      return [];
    }
    let from = i - 1;
    while (from > 0 && pieces[from - 1]!.every(isNumber)) from--;
    return [{ from, at: i }];
  });
  // The one the click is in (`日` of `4月1日`; not `目` of `3つ目`), all of
  // it: a `match` holds the clicked piece, which may run past the counter
  // (`歳児` of `2歳児`).
  const pair = pairs.find(
    ({ from, at }) =>
      startOf(pieces[from]!) <= c.piece.start &&
      endOf(pieces[at]!) >= c.piece.end,
  );
  if (pair === undefined) return undefined;
  const { from, at } = pair;
  // A word that stands for a number before it makes another number
  // (`何|億|人`, なんおくにん).
  const word = pieces[from - 1]?.at(-1);
  if (word !== undefined && hasPos(word.pos, c.settings.numbers)) {
    return undefined;
  }
  const counter = pieces[at]![0]!;
  // The number may begin in the word before (`約7000|万円`), and be
  // written in groups of three digits (`1,234円`, where the analyzer reads
  // `1`, `,` and `234`).
  const letters = new Set([
    ...numerals.digits,
    ...numerals.units,
    ...numerals.myriads,
  ]);
  const digit = /[0-9０-９]/u;
  const grouped = (at: number) =>
    /[,，]/u.test(c.context[at - 1] ?? "") &&
    digit.test(c.context[at - 2] ?? "") &&
    /^[0-9０-９]{3}(?![0-9０-９])/u.test(c.context.slice(at));
  let start = startOf(pieces[from]!);
  while (start > 0) {
    const before = c.context[start - 1]!;
    if (digit.test(before) || letters.has(before)) start--;
    else if (grouped(start)) start--;
    else break;
  }
  // A number after a decimal point is a part of one (`3.5キロ`).
  if (/[.．]/u.test(c.context[start - 1] ?? "")) return undefined;
  const written = c.context.slice(start, startOf(pieces[at]!));
  const number = written.replace(/[,，]/gu, "");
  // A word the dictionary has (`一歩`, `二度`) answers by its own entries;
  // written with digits, only one about a number (not `七節` "a stick
  // insect" for `7節`).
  if (listedPair(c, number + counter.surface).length > 0) return undefined;
  const value = numberValue(number, numerals);
  // A counter with an ending the analyzer reads with it (`時間`, `日間`):
  // the number and the counter before the ending are a pair of their own,
  // read by the dictionary (`3日` みっか) or by rule (`4時` よじ), and the
  // ending after them.
  const ending = Object.keys(readings.suffixes).find(
    (e) => counter.surface.length > e.length && counter.surface.endsWith(e),
  );
  const head =
    ending === undefined ? undefined : counter.surface.slice(0, -ending.length);
  // A sign is spelled as the analyzer reads it: `℃` as 度 (さんじゅうど),
  // `％` as パーセント, a loanword kept in katakana.
  const spelling = /\p{L}/u.test(counter.surface)
    ? counter.surface
    : (counter.bases.find((base) => /\p{L}/u.test(base)) ?? counter.surface);
  const said =
    head === undefined
      ? counterReadings(
          number,
          spelling,
          counter.reading ?? counter.surface,
          numerals,
          readings,
        )
      : pairReadings(c, number, head).map(
          (r) => r + readings.suffixes[ending!]!,
        );
  if (value === undefined || said.length === 0) return undefined;
  // The counter's meaning: as `meanings` says, or of the entries read as
  // the counter is (`度` ど, not たび "times"; `回` かい, not まわり), a
  // counter's sense first: a counter entry of a supplement's (`回` "counter
  // for occurrences"), or a sense tagged `senses` besides its entry's part
  // of speech, by their order (`局` "game (of go, shogi, etc.)", `n, n-suf,
  // ctr`, before "bureau", `n, n-suf`), then a counter entry only
  // Wiktionary has (`番` "number (in a series)", `n, n-suf`, before
  // Wiktionary's "matches"). Read so, after a tagged sense another
  // entry's adds its meaning (`30度` "counter for occurrences; degree
  // (angle, temperature, scale, etc.)"), one per entry: 番's "bout;
  // match", in the entry of "number (in a series)", is left out. With none, the first two words'
  // read so, never a prefix's, which no word after a number is (`センチ`
  // "centimeter", not "centi-"). A counter with an ending the dictionary
  // lacks (`秒間`) means what the counter before the ending does (`秒`
  // "second").
  const last = readings.senses.length;
  const countingSense = (id: number) => {
    const { senses, pages } = sensesOf(c, id);
    if (c.settings.counters.includes(c.infoOf(id).sourcePos)) {
      const gloss = senses[0]?.glosses[0];
      return gloss === undefined
        ? undefined
        : {
            gloss,
            tier: pages.some(supplementPage) ? 0 : last,
            tagged: false,
          };
    }
    for (const [tier, pos] of readings.senses.entries()) {
      const gloss = senses.find((sense) => sense.alsoPos.includes(pos))
        ?.glosses[0];
      if (gloss !== undefined) return { gloss, tier, tagged: true };
    }
    return undefined;
  };
  const meaningOf = (ids: ReadonlyArray<number>, reading?: string) => {
    const read = ids.filter(
      (id) => reading !== undefined && c.infoOf(id).readings.includes(reading),
    );
    const pool = read.length > 0 ? read : ids;
    const counting = pool
      .flatMap((id) => {
        const sense = countingSense(id);
        return sense === undefined ? [] : [sense];
      })
      .sort((x, y) => x.tier - y.tier);
    const words = pool.filter(
      (id) =>
        c.infoOf(id).sourcePos !== "prefix" &&
        !CHARACTER_MEANING.has(c.infoOf(id).sourcePos),
    );
    const chosen =
      counting.length > 0
        ? [
            counting[0]!.gloss,
            ...(counting[0]!.tagged && read.length > 0
              ? counting
                  .slice(1)
                  .filter((sense) => sense.tier < last)
                  .slice(0, 1)
                  .map((sense) => sense.gloss)
              : []),
          ]
        : (words.length > 0
            ? words.slice(0, read.length > 0 ? 2 : 1)
            : pool.slice(0, 1)
          ).flatMap((id) => {
            const gloss = sensesOf(c, id).senses[0]?.glosses[0];
            return gloss === undefined ? [] : [gloss];
          });
    // A second meaning only when it says something the first's doesn't
    // (`戦` "war; battle", not again "battle, conflict, war").
    const terms = (gloss: string) =>
      gloss.split(/[;,]/u).map((t) => t.trim().toLowerCase());
    const glosses: Array<string> = [];
    for (const gloss of chosen) {
      if (
        !glosses.some((g) => terms(g).some((t) => terms(gloss).includes(t)))
      ) {
        glosses.push(gloss);
      }
    }
    return glosses.length === 0 ? undefined : glosses.join("; ");
  };
  const meaning =
    readings.meanings[head ?? spelling] ??
    meaningOf(
      parts[at]!.ids,
      counter.reading === undefined ? undefined : hiragana(counter.reading),
    ) ??
    (head === undefined
      ? undefined
      : meaningOf(
          c.byReading(
            [...new Set(c.rows(head).map((row) => row.id))],
            [],
            (id) => (CHARACTER_MEANING.has(c.infoOf(id).sourcePos) ? -1 : 0),
          ),
        ));
  // As written (`5%`, which the analyzer reads as `5％`).
  const lemma = c.context.slice(start, endOf(pieces[at]!));
  return {
    entries: said.map((reading) => ({
      lemma,
      pos: "NUM",
      pron: { reading },
      senses: [
        {
          glosses: [
            meaning === undefined ? String(value) : `${value}: ${meaning}`,
          ],
        },
      ],
    })),
    parts: [
      ...(start < startOf(pieces[from]!)
        ? [{ text: c.context.slice(start, startOf(pieces[from]!)), ids: [] }]
        : []),
      ...parts.slice(from, at + 1),
    ],
    match: c.matchOf(start, endOf(pieces[at]!)),
  };
};

/**
 * The entries the dictionary has for a number and its counter, `lemma`, as
 * written or with its digits as numerals; written with digits, only those
 * about a number (not `七節` "a stick insect" for `7節`).
 */
const listedPair = (c: Click, lemma: string): ReadonlyArray<number> => {
  const { numerals } = c.settings;
  const forms = [
    lemma,
    numerals === undefined ? undefined : inNumerals(lemma, numerals),
  ];
  const listed = [
    ...new Set(
      forms.flatMap((form) =>
        form === undefined
          ? []
          : c
              .rows(form)
              .filter((row) => lookupKey(row.lemma) === lookupKey(form))
              .map((row) => row.id),
      ),
    ),
  ];
  return /[0-9０-９]/u.test(lemma) ? aboutNumber(c, listed) : listed;
};

/**
 * How `number` and `counter` are read, each reading once:
 *
 * 1. As the dictionary's entry for the two whose sense begins with the
 *    number (`7日` なのか "seven days", `8分` はっぷん "eight minutes"),
 *    the one read as the analyzer reads them written in numerals first
 *    (`1日` いちにち, not ついたち), and one the exceptions say first
 *    (`4時` よじ, not しじ "the four seasons"). Its first reading, as the
 *    others are other words (`8分` はちぶ "eight-tenths"), and with it the
 *    others the exceptions or the rule say where they say that one too
 *    (`7時` しちじ, ななじ; `10分` じゅっぷん, じっぷん).
 * 2. As `exceptions` says (`3分` さんぷん, not `三分` さんぶん
 *    "trisection").
 * 3. As another entry of the dictionary's about the number.
 * 4. By rule, the counter as the analyzer reads it after the number
 *    (`11日`: にち).
 */
const pairReadings = (
  c: Click,
  number: string,
  counter: string,
): ReadonlyArray<string> => {
  const { numerals, counterReadings: readings } = c.settings;
  if (numerals === undefined || readings === undefined) return [];
  const exception = exceptionReadings(number, counter, numerals, readings);
  const lemma = number + counter;
  const byRule = (): ReadonlyArray<string> => {
    const read = c
      .analyze(lemma)
      .filter((m) => m.start >= number.length)
      .map((m) => m.reading);
    if (read.length === 0 || read.some((r) => r === undefined)) return [];
    return counterReadings(number, counter, read.join(""), numerals, readings);
  };
  const listed = c.byReading(
    listedPair(c, lemma),
    [c.readingOf(inNumerals(lemma, numerals) ?? lemma)],
    (id) => (exception?.includes(c.infoOf(id).readings[0] ?? "") ? 0.5 : 0),
  );
  const firstReading = (id: number) => c.infoOf(id).readings.slice(0, 1);
  const sure = listed.find(
    (id) =>
      numberSense(
        c.target,
        loadEntries(c.db, [id])[0]?.senses.flatMap((s) => s.glosses) ?? [],
      ) === 2,
  );
  if (sure !== undefined) {
    const first = firstReading(sure);
    const said = exception ?? byRule();
    return first.every((r) => said.includes(r)) && said.length > 0
      ? said
      : first;
  }
  if (exception !== undefined) return exception;
  if (listed[0] !== undefined) return firstReading(listed[0]);
  return byRule();
};

/** `entry` with the senses that begin with a number first, in their order. */
const numberSensesFirst = (c: Click, entry: LookupEntry): LookupEntry => {
  const about = (sense: LookupEntry["senses"][number]) =>
    numberSense(c.target, sense.glosses) === 2;
  const senses = [
    ...entry.senses.filter(about),
    ...entry.senses.filter((sense) => !about(sense)),
  ];
  return senses.every((sense, i) => sense === entry.senses[i])
    ? entry
    : { ...entry, senses };
};

/**
 * Of `ids`, the entries of the word its digits spell, in their order. The
 * entries about a number tell how that word is read: those with a gloss
 * that begins with a number (`十分` じっぷん "ten minutes", `千年` "a
 * millennium; a thousand years"), or without any, those with a number in
 * a gloss (`一泊` "(staying) one night"). They come first, then the other
 * entries read so, which are the same word (`一番` いちばん "first, number
 * one", then "most"). Entries read otherwise are other words spelled alike
 * (`十分` じゅうぶん "enough", `一番` ひとつがい "a pair", `五月` さつき
 * "azalea"), and so is every entry when none is about a number (`七節` "a
 * stick insect"). All of `ids` when the code knows no number words of the
 * senses' language.
 */
const aboutNumber = (
  c: Click,
  ids: ReadonlyArray<number>,
): ReadonlyArray<number> => {
  const ranks = loadEntries(c.db, ids).map((entry) =>
    numberSense(
      c.target,
      entry.senses.flatMap((sense) => sense.glosses),
    ),
  );
  if (ranks.some((rank) => rank === undefined)) return ids;
  const best = Math.max(0, ...ranks.map((rank) => rank ?? 0));
  if (best === 0) return [];
  const numbers = ids.filter((_, i) => ranks[i] === best);
  const readings = new Set(numbers.flatMap((id) => c.infoOf(id).readings));
  const readAlike = ids.filter(
    (id) =>
      !numbers.includes(id) &&
      c.infoOf(id).readings.some((reading) => readings.has(reading)),
  );
  return [...numbers, ...readAlike];
};
