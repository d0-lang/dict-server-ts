/**
 * What a form is in its entry's grammar (`forms.grammar`), as readings joined
 * with `, `: `бра́та` is `gen sg, acc sg` of `брат`. A reading's parts are
 * joined with spaces:
 *
 * - its case, as the language's `formGrammar.cases` labels it (`gen`), or,
 *   for a preposition, `+` and the case it takes (`+gen` on `у`);
 * - its number (`sg`, `formGrammar.numbers`), when the table gives one;
 * - for a pronoun form, the person pronoun it is a form of, before a colon
 *   (`я:dat` on `мне`): the grammar file says it, as it does the rest for
 *   grammar words;
 * - tags that say where the form stands (`after-prep` on `него`: only after
 *   a preposition, where `его` isn't used).
 *
 * A reading may instead be a label of its own, after `=`, for a form whose
 * label is no case (`formGrammar.tagged`): German `Kinder` is `=plural`.
 */

export type Reading = {
  /** The person pronoun this is a form of (`я` for `мне`). */
  readonly of?: string;
  /** The form's case (`gen`). */
  readonly case?: string;
  /** For a preposition: the case it takes (`gen` for `у`). */
  readonly takes?: string;
  readonly number?: string;
  readonly tags: ReadonlyArray<string>;
  /** A label with no case (`plural` on German `Kinder`): the reading is only that. */
  readonly label?: string;
};

/** Tag of a pronoun form used only after a preposition (`него`, `у него`). */
export const AFTER_PREPOSITION = "after-prep";

/** `reading` as `forms.grammar` writes it: `я:dat`, `gen sg`, `+gen`. */
export const formatReading = (reading: Reading): string =>
  reading.label !== undefined
    ? `=${reading.label}`
    : [
        `${reading.of === undefined ? "" : `${reading.of}:`}${
          reading.takes === undefined
            ? (reading.case ?? "")
            : `+${reading.takes}`
        }`,
        ...(reading.number === undefined ? [] : [reading.number]),
        ...reading.tags,
      ].join(" ");

/** The readings `grammar` holds; `numbers` are the language's number labels. */
export const parseReadings = (
  grammar: string | null | undefined,
  numbers: ReadonlySet<string>,
): ReadonlyArray<Reading> =>
  grammar === null || grammar === undefined || grammar === ""
    ? []
    : grammar.split(", ").map((text): Reading => {
        if (text.startsWith("=")) return { label: text.slice(1), tags: [] };
        const [head = "", ...rest] = text.split(" ");
        const colon = head.indexOf(":");
        const of = colon < 0 ? undefined : head.slice(0, colon);
        const word = colon < 0 ? head : head.slice(colon + 1);
        const number = rest.find((part) => numbers.has(part));
        return {
          ...(of === undefined ? {} : { of }),
          ...(word.startsWith("+")
            ? { takes: word.slice(1) }
            : word === ""
              ? {}
              : { case: word }),
          ...(number === undefined ? {} : { number }),
          tags: rest.filter((part) => part !== number),
        };
      });

/** `readings` written as `forms.grammar` holds them, in the order given. */
export const formatReadings = (readings: ReadonlyArray<Reading>): string =>
  [...new Set(readings.map(formatReading))].join(", ");

/**
 * The readings in a case of `taken`, the cases the preposition before the
 * form takes (`у брата`: `gen sg`, not `acc sg`); `readings` itself when
 * none is (`по колено`).
 */
export const narrowReadings = (
  readings: ReadonlyArray<Reading>,
  taken: ReadonlySet<string>,
): ReadonlyArray<Reading> => {
  const kept = readings.filter(
    (r) => r.case !== undefined && taken.has(r.case),
  );
  return kept.length > 0 ? kept : readings;
};

/** From this many case labels, a form's are merged by number (`readingLabels`). */
const MERGE_FROM = 3;

/** The same for one of an entry's forms, whose labels stand beside another's (`руки́` and `ру́ки`). */
export const MERGE_SPLIT_FROM = 2;

/** A form that is this many cases or more in every number is indeclinable. */
const INDECLINABLE_FROM = 6;

/**
 * The labels a form's readings show next to its headword, in `caseOrder`:
 * one per reading with a case (`gen sg`, `acc pl` for `го́да`, `dat` and
 * `prep` for `мне`), or, from three (`mergeFrom`), one per number, its cases joined by `/`
 * (`gen/dat/loc sg`, `nom/acc pl` for `історії`), in `numberOrder`; a form
 * that is the same six or more cases in every number is `indeclinable`
 * (`какао`). Then the labels with no case, in the order given (`plural`).
 * What a preposition takes (`+gen`) is no label: its senses show it.
 */
export const readingLabels = (
  readings: ReadonlyArray<Reading>,
  caseOrder: ReadonlyArray<string>,
  numberOrder: ReadonlyArray<string> = [],
  mergeFrom = MERGE_FROM,
): ReadonlyArray<string> => {
  const cased = readings
    .flatMap((r) =>
      r.case === undefined ? [] : [{ kase: r.case, number: r.number }],
    )
    .filter(
      (a, i, all) =>
        all.findIndex((b) => b.kase === a.kase && b.number === a.number) ===
          i &&
        // A case without a number says no more than the same case with one
        // (`ins sg, dat pl, ins` on `горьким`).
        (a.number !== undefined ||
          !all.some((b) => b.kase === a.kase && b.number !== undefined)),
    )
    .sort((a, b) => caseOrder.indexOf(a.kase) - caseOrder.indexOf(b.kase));
  const label = (cases: ReadonlyArray<string>, number: string | undefined) =>
    [cases.join("/"), ...(number === undefined ? [] : [number])].join(" ");
  return [
    ...new Set([
      ...(cased.length < mergeFrom
        ? cased.map(({ kase, number }) => label([kase], number))
        : mergedLabels(cased, numberOrder, label)),
      ...readings.flatMap((r) => (r.label === undefined ? [] : [r.label])),
    ]),
  ];
};

/** `cased`, already in case order, as one label per number. */
const mergedLabels = (
  cased: ReadonlyArray<{ readonly kase: string; readonly number?: string }>,
  numberOrder: ReadonlyArray<string>,
  label: (cases: ReadonlyArray<string>, number: string | undefined) => string,
): ReadonlyArray<string> => {
  const numbers = [...new Set(cased.map((c) => c.number))].sort(
    (a, b) =>
      (a === undefined ? Infinity : numberOrder.indexOf(a)) -
      (b === undefined ? Infinity : numberOrder.indexOf(b)),
  );
  const casesOf = (number: string | undefined) =>
    cased.filter((c) => c.number === number).map((c) => c.kase);
  const first = casesOf(numbers[0]).join("/");
  if (
    numberOrder.length > 1 &&
    numberOrder.every((number) => numbers.includes(number)) &&
    numbers.length === numberOrder.length &&
    casesOf(numbers[0]).length >= INDECLINABLE_FROM &&
    numbers.every((number) => casesOf(number).join("/") === first)
  ) {
    return [INDECLINABLE];
  }
  return numbers.map((number) => label(casesOf(number), number));
};

/** The label of a form that is every case in every number (`какао`). */
export const INDECLINABLE = "indeclinable";
