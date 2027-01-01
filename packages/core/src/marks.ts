import { cleanWord } from "./lookupKey.ts";

/**
 * How a form is said, in a language whose texts leave the stress out
 * (`import.markedForms`): the marks a dictionary writes on it and `lookupKey`
 * drops, as `forms.marks` holds them. Each is the number of the letter it is
 * on, counted from 1, and the mark: `руки́` is `4` and U+0301, `ещё` for a
 * text's `еще` `3` and U+0308. A form nothing has to be written on (`дом`,
 * `ещё` itself) is `0`.
 *
 * A form said in several ways has one after the other, split by `; `, each
 * with what the form is then (`forms.grammar`'s readings), if the table says:
 * `руки` of `рука` is `4́ gen sg; 2́ nom pl, acc pl`.
 */
export type FormMarks = {
  readonly marks: string;
  /** Readings as `forms.grammar` writes them (`gen sg`). */
  readonly readings: ReadonlyArray<string>;
};

/** Marks of a form that is written in full. */
export const NO_MARKS = "0";

/**
 * Marks of a form no one says how to say, beside a way of saying it as
 * another form: `4́ gen sg; ? nom pl`. So neither is certain without the case.
 */
export const UNKNOWN_MARKS = "?";

const ACUTE = "\u0301";
const DIAERESIS = "\u0308";
/** Dictionaries write a secondary stress too (`самолётострое́ние`), which `marked` leaves out. */
const GRAVE = /\u0300/gu;

/** A letter and the marks after it, in NFC: `й` and `ё` are letters of their own. */
const LETTER = /\P{M}\p{M}*/gu;
const lettersOf = (word: string): ReadonlyArray<string> =>
  cleanWord(word).match(LETTER) ?? [];

const VOWEL = /[аеёиоуыэюяіїє]/iu;
const vowelsOf = (letters: ReadonlyArray<string>): number =>
  letters.filter((letter) => VOWEL.test(letter)).length;

/** `word` without a stress on its only vowel, which needs none (`кто́` of `кто́-нибудь`). */
export const withoutLoneStress = (word: string): string =>
  vowelsOf(lettersOf(word)) < 2
    ? word.normalize("NFD").replaceAll(ACUTE, "").normalize("NFC")
    : word;

/**
 * The marks of `spelling`, a form as a dictionary writes it, or undefined
 * when it doesn't say where the stress is: a word of two vowels or more with
 * none marked (`Иваново`), or with two (`тво́ро́г`, which may be either).
 * `ё` is always stressed, and needs no mark besides, nor does a word's only
 * vowel, which some tables mark and others don't (`де́нь`, `день`). In a hyphen-joined word
 * one part may have none (`кто́-нибудь`).
 */
export const marksOf = (spelling: string): string | undefined => {
  const letters = lettersOf(spelling.normalize("NFD").replace(GRAVE, ""));
  for (const word of letters.join("").split(/\s+/u)) {
    const stresses = word
      .split("-")
      .map((part) => part.normalize("NFD").split(ACUTE).length - 1);
    if (stresses.some((n) => n > 1)) return undefined;
    if (
      stresses.every((n) => n === 0) &&
      vowelsOf(lettersOf(word)) > 1 &&
      !/ё/iu.test(word)
    ) {
      return undefined;
    }
  }
  if (vowelsOf(letters) < 2) return NO_MARKS;
  const marks = letters.flatMap((letter, i) =>
    letter.includes(ACUTE) ? [`${i + 1}${ACUTE}`] : [],
  );
  return marks.length === 0 ? NO_MARKS : marks.join("");
};

/** `marks` with the dots of `ё` where `form` has it, for the form written without them. */
export const withDots = (marks: string, form: string): string => {
  const dots = lettersOf(form).flatMap((letter, i) =>
    letter === "ё" ? [`${i + 1}${DIAERESIS}`] : [],
  );
  if (dots.length === 0 || marks === UNKNOWN_MARKS) return marks;
  return `${marks === NO_MARKS ? "" : marks}${dots.join("")}`;
};

/**
 * `word`, as a text writes it, with `marks` on it, as it is where they are
 * unknown; undefined when it has a stress they don't (`ру́ки` for `4́`).
 */
export const withMarks = (word: string, marks: string): string | undefined => {
  const added = new Map<number, string>();
  for (const [, at, mark] of marks.matchAll(/(\d+)(\p{M})/gu)) {
    added.set(Number(at) - 1, (added.get(Number(at) - 1) ?? "") + mark!);
  }
  const letters = lettersOf(word);
  if (
    letters.some((l, i) => l.includes(ACUTE) && !added.get(i)?.includes(ACUTE))
  )
    return undefined;
  return letters
    .map((letter, i) => {
      const own = letter.normalize("NFD");
      const marks = added.get(i) ?? "";
      // A `ё` needs no stress besides its dots.
      const isYo = /^е/iu.test(own) && (own + marks).includes(DIAERESIS);
      const missing = [...marks].filter(
        (mark) => !own.includes(mark) && !(isYo && mark === ACUTE),
      );
      return letter + missing.join("");
    })
    .join("")
    .normalize("NFC");
};

/** The ways of saying a form that `forms.marks` holds. */
export const parseMarks = (text: string): ReadonlyArray<FormMarks> =>
  text.split("; ").map((one) => {
    const space = one.indexOf(" ");
    return space < 0
      ? { marks: one, readings: [] }
      : {
          marks: one.slice(0, space),
          readings: one.slice(space + 1).split(", "),
        };
  });

/**
 * `ways` as `forms.marks` holds them, those with the same marks as one; the
 * readings are left out where there is only one, as they choose nothing.
 */
export const formatMarks = (ways: ReadonlyArray<FormMarks>): string => {
  const byMarks = new Map<string, Set<string>>();
  for (const { marks, readings } of ways) {
    const known = byMarks.get(marks) ?? new Set();
    readings.forEach((reading) => known.add(reading));
    byMarks.set(marks, known);
  }
  return [...byMarks]
    .map(([marks, readings]) =>
      byMarks.size === 1 || readings.size === 0
        ? marks
        : `${marks} ${[...readings].join(", ")}`,
    )
    .join("; ");
};
