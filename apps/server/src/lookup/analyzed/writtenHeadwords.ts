import type { LookupEntry, LookupResult } from "../common/entries.ts";
import type { Click } from "./click.ts";

/**
 * In a language with spaces (`spacedWords`), an ending, a particle or a
 * construction from one is headed as the sentence writes it, so the reader
 * finds the headword in the sentence: `-ㄹ 수 있다` in `수영할 수 있어요`, not
 * `-을 수 있다`, and `-ㄹ까요` in `만날까요`. The spelling is one the entry
 * lists (its forms); where a vowel ending has merged into the stem and none
 * is written, what is left of it (`-요` of `-어요` in `해요`, `-ㅆ-` of
 * `-었-` in `했`). The pronunciation is the stored headword's, so a new one
 * has none. An entry whose spelling isn't found stays as it is.
 */
export const withWrittenHeadwords = (
  c: Click,
  result: LookupResult,
): LookupResult => {
  if (!c.settings.spacedWords) return result;
  // The text up to the end of each entry's part: `만날까요` for `까요`, as
  // the ending may start in the syllable before.
  const upTo = new Map<number, string>();
  let read = "";
  for (const segment of result.segments ?? []) {
    read += segment.text;
    for (const i of segment.entries ?? []) upTo.set(i, read);
  }
  const alone = c.text.includes(c.word) ? c.text : c.word;
  const texts = result.entries.map(
    (entry, i) => upTo.get(i) ?? entry.match?.at(-1) ?? alone,
  );
  const lemmas = result.entries.map((entry, i) =>
    entry.lemma.startsWith("-")
      ? writtenLemma(c, entry, texts[i]!)
      : entry.lemma,
  );
  return {
    ...result,
    entries: result.entries.map((entry, i) => {
      const lemma = lemmas[i]!;
      // The end of another ending written there is not this one: `입니다` is
      // `-이다` and `-ㅂ니다`, not `-다`.
      const inside = lemmas.some(
        (other, k) =>
          k !== i && texts[k] === texts[i] && endsInside(lemma, other),
      );
      if (lemma === entry.lemma || inside) return entry;
      const { pron: _, ...rest } = entry;
      return { ...rest, lemma };
    }),
  };
};

/** Whether the ending `lemma` is only the last of the longer ending `other`: `-다` of `-ㅂ니다`. */
const endsInside = (lemma: string, other: string): boolean =>
  other.startsWith("-") &&
  other.length > lemma.length &&
  other.endsWith(lemma.slice(1));

/** The entry's lemma as `text` ends with it, or, of several words, as the first word of `text` ends with its first. */
const writtenLemma = (c: Click, entry: LookupEntry, text: string): string => {
  const { lemma } = entry;
  const lists = (spelling: string) =>
    spelling === lemma ||
    c
      .rows(spelling)
      .some((row) => row.lemma === lemma && row.pos === entry.pos);
  const [lead, ...others] = lemma.split(" ");
  const written = text.trim().split(/\s+/u);
  if (others.length === 0) {
    const close = lemma.length > 1 && lemma.endsWith("-") ? "-" : "";
    const ends = endsOf(c, written.at(-1)!).map((end) => `-${end}${close}`);
    const merged = mergedEnding(c, lead!, written.at(-1)!);
    return (
      ends.find(lists) ?? (merged === undefined ? lemma : `-${merged}${close}`)
    );
  }
  // Its first word, after which the rest of it stands (`가지` of `가지 않`, `않을` of `가지 않을 거야`).
  const from = written.length - 1 - others.length;
  if (from < 0) return lemma;
  const ends = endsOf(c, written[from]!).map((end) => `-${end}`);
  // The whole construction as written, when the entry lists it: `-ㄹ 거예요`.
  const asWritten = written.slice(from + 1).join(" ");
  const whole = ends
    .map((end) => `${end} ${asWritten}`)
    .find((spelling) => lists(spelling));
  if (whole !== undefined) return whole;
  // A short word the sentence writes otherwise (`phraseParticles`: 거 for 것).
  const rest = others
    .map((word, i) =>
      c.settings.phraseParticles.some(
        (rule) =>
          rule.spelled.includes(word) &&
          rule.surface.includes(written[from + i + 1]!),
      )
        ? written[from + i + 1]!
        : word,
    )
    .join(" ");
  const same = new Set([lead!, ...(c.settings.leadSpellings[lead!] ?? [])]);
  const start = ends.find(
    (end) => same.has(end) || lists([end, ...others].join(" ")),
  );
  if (start !== undefined) return `${start} ${rest}`;
  const merged = mergedEnding(c, lead!, written[from]!);
  return merged === undefined ? `${lead} ${rest}` : `-${merged} ${rest}`;
};

/** Each ending `word` could end with, longest first: its last syllables, and those with the consonant that closes the syllable before (`날까요`, `ㄹ까요`, `까요`, `요`), written as the dictionary does (`baseLetters`). */
const endsOf = (c: Click, word: string): ReadonlyArray<string> => {
  const letters = [...word.normalize("NFD")];
  return letters.flatMap((letter, i) => {
    if (VOWEL.test(letter)) return [];
    const from = letters.slice(i);
    const closing = c.settings.baseLetters[letter];
    if (closing !== undefined) {
      return [closing + from.slice(1).join("").normalize("NFC")];
    }
    return CLOSING.test(letter) ? [] : [from.join("").normalize("NFC")];
  });
};

/** What `word` still shows of an ending whose first vowel merged into the stem: `요` of `-어요` in `해요`, `ㅆ` of `-었-` in `했`. */
const mergedEnding = (
  c: Click,
  ending: string,
  word: string,
): string | undefined => {
  const plain = ending.replaceAll("-", "");
  if (!plain.normalize("NFD").startsWith(SILENT)) return undefined;
  const [, rest] = endsOf(c, plain);
  return rest !== undefined && endsOf(c, word).includes(rest)
    ? rest
    : undefined;
};

/** The silent ㅇ, vowels, and consonants that close a syllable, as Unicode takes a syllable apart (NFD). */
const SILENT = "\u110b";
const VOWEL = /^[\u1161-\u1175]$/u;
const CLOSING = /^[\u11a8-\u11c2]$/u;
