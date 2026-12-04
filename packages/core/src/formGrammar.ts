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
 * The labels a form's readings show next to its headword, one per reading
 * with a case, in `caseOrder`: `nom pl`, `gen sg`, `acc pl` for `го́да`, `dat`
 * and `prep` for `мне`; then the labels with no case, in the order given
 * (`plural`). What a preposition takes (`+gen`) is no label: its senses show
 * it.
 */
export const readingLabels = (
  readings: ReadonlyArray<Reading>,
  caseOrder: ReadonlyArray<string>,
): ReadonlyArray<string> => {
  const labels = readings.flatMap((r) =>
    r.case === undefined
      ? []
      : [
          {
            kase: r.case,
            label: [r.case, ...(r.number === undefined ? [] : [r.number])].join(
              " ",
            ),
          },
        ],
  );
  return [
    ...new Set([
      ...labels
        .sort((a, b) => caseOrder.indexOf(a.kase) - caseOrder.indexOf(b.kase))
        .map(({ label }) => label),
      ...readings.flatMap((r) => (r.label === undefined ? [] : [r.label])),
    ]),
  ];
};
