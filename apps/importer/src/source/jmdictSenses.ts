import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { LANGUAGES_DIR } from "@dict/core/language";
import {
  senseShown,
  writtenInKana,
  type JmdictEntry,
  type JmdictSense,
} from "./jmdict.ts";

/**
 * Which of a JMdict word's senses a reader's popover shows, decided once per
 * word (`bun run senses`) and kept in `languages/<lang>/senses.tsv`. JMdict
 * lists every use of a common word (上がる has 26 senses); most a reader
 * understands from an earlier one, or meets only inside a phrase that has its
 * own entry.
 *
 * One line per word: its JMdict number, headword, the hash of its senses
 * (`entryHash`) when it was decided, and the senses that are not simply kept,
 * by their number in JMdict's order (out-of-use senses counted):
 *
 *     1352290	上がる	5f0c1e2a	3>1 9>1 14=電池が上がる 15^ 25@あがる!
 *
 * `3>1` folds sense 3 into the earlier sense 1, which a reader understands it
 * from; `4-` drops sense 4; `14=a,b` leaves it to the phrase entries a and b;
 * `25@あがる` to the grammar file's line あがる; `15^` shows a kept sense
 * first; a trailing `!` marks a decision made by hand, which a rerun keeps.
 * A word with nothing after its hash keeps every sense. `#` starts a comment.
 *
 * Nothing here fails an import: a word whose senses changed since it was
 * decided keeps them all, a decision whose phrase, grammar line or fold
 * target is missing keeps its sense, a line that is no decision is skipped,
 * and each is counted (`SenseTally`).
 */

export type SenseDecision =
  | { readonly do: "keep" }
  | { readonly do: "drop" }
  | { readonly do: "fold"; readonly into: number }
  | { readonly do: "phrase"; readonly phrases: ReadonlyArray<string> }
  | { readonly do: "grammar"; readonly line: string };

export type Decided = SenseDecision & {
  /** Shown before the other senses (a kept sense). */
  readonly first?: boolean;
  /** Made by hand: a rerun keeps it while the word's senses stay the same. */
  readonly hand?: boolean;
};

export type WordDecisions = {
  readonly seq: string;
  /** The headword, for people reading the file. */
  readonly word: string;
  /** `entryHash` of the entry when it was decided. */
  readonly hash: string;
  /** By sense number; a sense not here is kept. */
  readonly senses: ReadonlyMap<number, Decided>;
};

/**
 * An entry's senses as one short hash: what its decisions were made on, so
 * a change to any of them (a gloss, a part of speech, an `arch` tag, a
 * spelling a sense is limited to) makes them stale.
 */
export const entryHash = (entry: JmdictEntry): string =>
  createHash("sha1")
    .update(
      JSON.stringify(
        entry.senses.map((s) => [s.pos, s.misc, s.stagk, s.stagr, s.glosses]),
      ),
    )
    .digest("hex")
    .slice(0, 8);

const TOKEN = /^(\d+)(?:(-)|>(\d+)|=(.+?)|@(.+?)|(\^))?(!)?$/u;

/** One sense's decision as the file writes it (`3>1`, `14=電池が上がる!`). */
export const formatDecision = (n: number, d: Decided): string => {
  const what =
    d.do === "drop"
      ? "-"
      : d.do === "fold"
        ? `>${d.into}`
        : d.do === "phrase"
          ? `=${d.phrases.join(",")}`
          : d.do === "grammar"
            ? `@${d.line}`
            : d.first === true
              ? "^"
              : "";
  return `${n}${what}${d.hand === true ? "!" : ""}`;
};

export const parseDecision = (
  token: string,
): { readonly n: number; readonly decided: Decided } | undefined => {
  const m = TOKEN.exec(token);
  if (m === null) return undefined;
  const [, n, drop, into, phrases, line, first, hand] = m;
  const extra = hand === undefined ? {} : { hand: true };
  const decided: Decided =
    drop !== undefined
      ? { do: "drop", ...extra }
      : into !== undefined
        ? { do: "fold", into: Number(into), ...extra }
        : phrases !== undefined
          ? { do: "phrase", phrases: phrases.split(","), ...extra }
          : line !== undefined
            ? { do: "grammar", line, ...extra }
            : {
                do: "keep",
                ...(first === undefined ? {} : { first: true }),
                ...extra,
              };
  return { n: Number(n), decided };
};

/** Whether a decision is worth a token: a plain model keep is not. */
const written = (d: Decided) =>
  d.do !== "keep" || d.first === true || d.hand === true;

export type SenseFile = {
  readonly words: ReadonlyMap<string, WordDecisions>;
  /** Line numbers of lines that are no word's decisions. */
  readonly malformed: ReadonlyArray<number>;
};

export const parseSenseFile = (text: string): SenseFile => {
  const words = new Map<string, WordDecisions>();
  const malformed: Array<number> = [];
  text.split("\n").forEach((line, i) => {
    if (line.trim() === "" || line.startsWith("#")) return;
    const [seq = "", word = "", hash = "", decisions = "", ...rest] =
      line.split("\t");
    const tokens = decisions.split(" ").filter((t) => t !== "");
    const parsed = tokens.map(parseDecision);
    if (
      !/^\d+$/.test(seq) ||
      !/^[0-9a-f]{8}$/.test(hash) ||
      rest.length > 0 ||
      parsed.some((p) => p === undefined)
    ) {
      malformed.push(i + 1);
      return;
    }
    words.set(seq, {
      seq,
      word,
      hash,
      senses: new Map(parsed.map((p) => [p!.n, p!.decided])),
    });
  });
  return { words, malformed };
};

export const formatSenseFile = (
  words: Iterable<WordDecisions>,
  comment: ReadonlyArray<string> = [],
): string =>
  [
    ...comment.map((line) => `# ${line}`),
    ...[...words]
      .sort((a, b) => Number(a.seq) - Number(b.seq))
      .map((w) =>
        [
          w.seq,
          w.word,
          w.hash,
          [...w.senses]
            .filter(([, d]) => written(d))
            .sort((a, b) => a[0] - b[0])
            .map(([n, d]) => formatDecision(n, d))
            .join(" "),
        ].join("\t"),
      ),
  ].join("\n") + "\n";

/** A language's decisions; none when it has no file. */
export const loadSenseFile = (
  lang: string,
  dir = LANGUAGES_DIR,
): SenseFile | undefined => {
  const file = join(dir, lang, "senses.tsv");
  return existsSync(file)
    ? parseSenseFile(readFileSync(file, "utf8"))
    : undefined;
};

/** What became of the file's decisions in an import. */
export type SenseTally = {
  /** Words in the file. */
  words: number;
  /** Senses left out (fold, drop, phrase, grammar). */
  removed: number;
  /** Kept senses moved to the front (`^`). */
  moved: number;
  /** Words whose senses JMdict changed since they were decided: all kept. */
  stale: number;
  /** Decisions whose phrase, grammar line or fold target is missing: kept. */
  missingTarget: number;
  /** Decisions for a sense number the entry does not have. */
  noSense: number;
  /** Words JMdict no longer has. */
  gone: number;
  /** Lines that are no word's decisions. */
  malformed: number;
};

export const makeSenseTally = (file: SenseFile | undefined): SenseTally => ({
  words: file?.words.size ?? 0,
  removed: 0,
  moved: 0,
  stale: 0,
  missingTarget: 0,
  noSense: 0,
  gone: 0,
  malformed: file?.malformed.length ?? 0,
});

/** What the dictionary has besides JMdict's senses, for a decision's target. */
export type Targets = {
  /** A phrase is a word the dictionary has (Wiktionary's, or JMdict's it adds). */
  readonly phrase: (text: string) => boolean;
  /** A line of the grammar file, by its word or another spelling. */
  readonly grammar: (word: string) => boolean;
};

/**
 * The entry with its decisions applied: senses folded, dropped, or met in a
 * phrase or grammar line left out, a first sense moved to the front. Every
 * sense whose decision can't be applied is kept.
 */
export const applySenseDecisions = (
  entry: JmdictEntry,
  decisions: WordDecisions | undefined,
  targets: Targets,
  tally: SenseTally,
): JmdictEntry => {
  if (decisions === undefined) return entry;
  if (decisions.hash !== entryHash(entry)) {
    tally.stale++;
    return entry;
  }
  const count = entry.senses.length;
  for (const n of decisions.senses.keys()) {
    if (n > count) tally.noSense++;
  }
  const shown = senseShown(entry);
  const restricted = (a: ReadonlyArray<string>, b: ReadonlyArray<string>) =>
    a.length === 0 || (b.length > 0 && b.every((x) => a.includes(x)));
  /** Whether sense `into` is shown wherever sense `n` is (`stagk`, `stagr`), if anywhere. */
  const covers = (into: JmdictSense, n: JmdictSense) =>
    !shown(n) ||
    (shown(into) &&
      restricted(into.stagk, n.stagk) &&
      restricted(into.stagr, n.stagr));
  const removed = new Set<number>();
  // Folds last, in order: a fold goes into an earlier sense that is shown
  // wherever the folded one is, so one into a sense left out, or limited to
  // fewer spellings, keeps its sense.
  const ordered = [...decisions.senses]
    .filter(([n]) => n <= count)
    .sort(
      (a, b) =>
        Number(a[1].do === "fold") - Number(b[1].do === "fold") || a[0] - b[0],
    );
  for (const [n, d] of ordered) {
    const away =
      d.do === "drop" ||
      (d.do === "phrase" &&
        d.phrases.length > 0 &&
        d.phrases.every(targets.phrase)) ||
      (d.do === "grammar" && targets.grammar(d.line)) ||
      (d.do === "fold" &&
        d.into >= 1 &&
        d.into < n &&
        !removed.has(d.into) &&
        covers(entry.senses[d.into - 1]!, entry.senses[n - 1]!));
    if (away) removed.add(n);
    else if (d.do !== "keep") tally.missingTarget++;
  }
  tally.removed += removed.size;
  const kept: Array<JmdictSense> = [];
  let front: JmdictSense | undefined;
  entry.senses.forEach((sense, i) => {
    if (removed.has(i + 1)) return;
    if (
      front === undefined &&
      i > 0 &&
      decisions.senses.get(i + 1)?.first === true
    ) {
      front = sense;
      return;
    }
    kept.push(sense);
  });
  if (front !== undefined) tally.moved++;
  return removed.size === 0 && front === undefined
    ? entry
    : {
        ...entry,
        senses: front === undefined ? kept : [front, ...kept],
        // What the whole entry says: the senses kept stay as shown.
        kana: writtenInKana(entry),
      };
};
