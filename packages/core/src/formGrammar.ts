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
};

/** Tag of a pronoun form used only after a preposition (`него`, `у него`). */
export const AFTER_PREPOSITION = "after-prep";

/** `reading` as `forms.grammar` writes it: `я:dat`, `gen sg`, `+gen`. */
export const formatReading = (reading: Reading): string =>
  [
    `${reading.of === undefined ? "" : `${reading.of}:`}${
      reading.takes === undefined ? (reading.case ?? "") : `+${reading.takes}`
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
    : grammar.split(", ").map((text) => {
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
 * The labels a form's readings show next to its headword, cases of one
 * number joined with `/` in `caseOrder`: `gen/acc sg` for `бра́та`,
 * `dat/prep` for `мне`, `+gen` for `у`, `+acc/prep` for `в`.
 */
export const readingLabels = (
  readings: ReadonlyArray<Reading>,
  caseOrder: ReadonlyArray<string>,
): ReadonlyArray<string> => {
  const order = (a: string, b: string) =>
    caseOrder.indexOf(a) - caseOrder.indexOf(b);
  const takes = [
    ...new Set(
      readings.flatMap((r) => (r.takes === undefined ? [] : [r.takes])),
    ),
  ].sort(order);
  const byNumber = new Map<string, Set<string>>();
  for (const reading of readings) {
    if (reading.case === undefined) continue;
    const number = reading.number ?? "";
    const cases = byNumber.get(number) ?? new Set();
    cases.add(reading.case);
    byNumber.set(number, cases);
  }
  return [
    ...(takes.length > 0 ? [`+${takes.join("/")}`] : []),
    ...[...byNumber].map(([number, cases]) =>
      [
        [...cases].sort(order).join("/"),
        ...(number === "" ? [] : [number]),
      ].join(" "),
    ),
  ];
};
