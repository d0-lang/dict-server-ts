import type { Affix, Attached } from "./language/attached.ts";
import { lookupKey } from "./lookupKey.ts";

/** One way to read a word written with others onto it. */
export type Split = {
  /** The words before it, from the outside in, each as written there. */
  readonly before: ReadonlyArray<{
    readonly text: string;
    readonly affix: Affix;
  }>;
  /** The word itself, as the text writes it here (`مدرست` of `مدرسته`). */
  readonly written: string;
  /** ... and as it is spelled alone (`مدرسة`). */
  readonly host: string;
  readonly after?: { readonly text: string; readonly affix: Affix };
  /** The parts of speech the word may have here; undefined for any. */
  readonly hosts?: ReadonlySet<string>;
  /**
   * What the headword must start with too: `التقط` before `ه` is the verb
   * `اِلْتَقَطَ`, whose own letters look like the article, and `الكتاب` is not
   * `كتاب` with one, which takes no ending (`noneAfter`).
   */
  readonly headwordStarts?: string;
  /** The product of the affixes' `share`. */
  readonly share: number;
};

/** Fewest letters the word may have: shorter ones match by chance. */
const MIN_HOST = 2;

const both = (
  a: ReadonlySet<string> | undefined,
  b: ReadonlyArray<string>,
): ReadonlySet<string> | undefined =>
  b.length === 0
    ? a
    : new Set(a === undefined ? b : b.filter((pos) => a.has(pos)));

/**
 * Every way `key` (a `lookupKey`) splits into a word and the short words
 * written onto it (`attached`), with at least one of them; whether the word
 * exists is for the caller to say. `وبكتابه`: `وبكتاب` + `ه`, `بكتابه` after
 * `و`, `كتاب` with all three.
 */
export const attachedSplits = (
  attached: Attached,
  key: string,
): ReadonlyArray<Split> => {
  const splits: Array<Split> = [];
  type Start = Pick<Split, "before" | "hosts" | "share"> & {
    /** What is left of the word, as written. */
    readonly rest: string;
    /** ... and as spelled (`للكتاب` leaves `لكتاب`, spelled `الكتاب`). */
    readonly spelled: string;
  };
  let starts: ReadonlyArray<Start> = [
    { before: [], share: 1, rest: key, spelled: key },
  ];
  for (const place of attached.before) {
    starts = starts.flatMap((start) => [
      start,
      ...place.flatMap((affix): ReadonlyArray<Start> => {
        if (!start.spelled.startsWith(affix.text)) return [];
        // Less than its letters where one is written into the last (`للكتاب`).
        const letters =
          affix.text.length - (start.spelled.length - start.rest.length);
        const text = start.rest.slice(0, letters);
        const rest = start.rest.slice(letters);
        const next = (spelled: string): Start => ({
          before: [...start.before, { text, affix }],
          share: start.share * affix.share,
          rest,
          spelled,
          ...withHosts(both(start.hosts, affix.hosts)),
        });
        const merged = attached.merged.flatMap(([written, own, from]) =>
          own === affix.text && start.spelled.startsWith(written)
            ? [next(from + start.spelled.slice(written.length))]
            : [],
        );
        const plain =
          affix.hostStarts === "" ||
          [...affix.hostStarts].some((letter) => rest.startsWith(letter))
            ? [next(rest)]
            : [];
        return [...merged, ...plain];
      }),
    ]);
  }
  for (const start of starts) {
    if ([...start.rest].length < MIN_HOST) continue;
    const { before, share } = start;
    if (before.length > 0) {
      splits.push({
        before,
        share,
        written: start.rest,
        host: start.spelled,
        ...withHosts(start.hosts),
      });
    }
    if (before.some(({ affix }) => attached.noneAfter.includes(affix.text))) {
      continue;
    }
    const headwordStarts = attached.noneAfter.find((text) =>
      start.spelled.startsWith(text),
    );
    for (const affix of attached.after) {
      if (!start.spelled.endsWith(affix.text)) continue;
      const written = start.rest.slice(0, -affix.text.length);
      const spelled = start.spelled.slice(0, -affix.text.length);
      if ([...written].length < MIN_HOST) continue;
      const hosts = both(start.hosts, affix.hosts);
      const add = (host: string, allowed: ReadonlySet<string> | undefined) => {
        if (allowed?.size === 0) return;
        splits.push({
          before,
          share: share * affix.share,
          written,
          host,
          after: { text: affix.text, affix },
          ...withHosts(allowed),
          ...(headwordStarts === undefined ? {} : { headwordStarts }),
        });
      };
      add(spelled, hosts);
      for (const end of attached.hostEnds) {
        if (!spelled.endsWith(end.written)) continue;
        add(
          spelled.slice(0, spelled.length - end.written.length) + end.spelled,
          both(hosts, end.hosts),
        );
      }
    }
  }
  return splits.filter((split) => split.hosts?.size !== 0);
};

/** Whether an entry can be the split's word: its part of speech (`hosts`) and its headword (`headwordStarts`). */
export const splitAllows = (
  { hosts, headwordStarts }: Pick<Split, "hosts" | "headwordStarts">,
  pos: string,
  lemma: string,
): boolean =>
  (hosts === undefined || hosts.has(pos)) &&
  (headwordStarts === undefined ||
    // More than the article itself: `الكم` is no `ال` and "your".
    (lookupKey(lemma) !== headwordStarts &&
      lookupKey(lemma).startsWith(headwordStarts)));

const withHosts = (hosts: ReadonlySet<string> | undefined) =>
  hosts === undefined ? {} : { hosts };
