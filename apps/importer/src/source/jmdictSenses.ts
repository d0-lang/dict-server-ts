import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { LANGUAGES_DIR } from "@dict/core/language";
import type { JmdictEntry, JmdictSense } from "./jmdict.ts";

/**
 * Which of a JMdict word's senses a reader's popover shows, decided once per
 * sense (`bun run senses`) and kept in `languages/<lang>/senses.tsv`. JMdict
 * lists every use of a common word (上がる has 26 senses); most a reader
 * understands from an earlier one, or meets only inside a phrase that has its
 * own entry.
 *
 * One line per sense, tab-separated, `#` starts a comment line:
 *
 *     seq	sense	word	do	target	first	hash	by	unsure	gloss	why
 *     1352290	3	上がる	fold	1		5f0c1e2a	model		to enter (a school)	a grade goes up
 *
 * `sense` counts from 1 in JMdict's order, out-of-use senses included. `do`:
 * `keep`; `fold` into the earlier sense `target`; `drop`; `phrase`, met
 * mainly inside the phrases `target` (separated by ` · `); `grammar`, shown by
 * the grammar file's line `target`. `first` moves a kept sense to the front.
 * `hash` is the sense's glosses' (`glossHash`) when the decision was made, so
 * a JMdict update that changes a sense voids its decision. `by` is `model` or
 * `hand`; `unsure`, `gloss` and `why` are for people reading the file.
 *
 * Nothing here fails an import: a decision that is stale, malformed, or whose
 * target is missing keeps its sense, and is counted (`SenseTally`).
 */

export const DECISIONS = ["keep", "fold", "drop", "phrase", "grammar"] as const;
export type Decision = (typeof DECISIONS)[number];

export type SenseRow = {
  readonly seq: string;
  readonly sense: number;
  readonly word: string;
  readonly do: Decision;
  /** fold: the sense number; phrase: the phrases; grammar: the line. */
  readonly target: string;
  readonly first: boolean;
  readonly hash: string;
  readonly by: "model" | "hand";
  readonly unsure: boolean;
  readonly gloss: string;
  readonly why: string;
};

export const HEADER = [
  "seq",
  "sense",
  "word",
  "do",
  "target",
  "first",
  "hash",
  "by",
  "unsure",
  "gloss",
  "why",
] as const;

const PHRASES = " · ";

/** A sense's glosses as one short hash: what its decision was made on. */
export const glossHash = (glosses: ReadonlyArray<string>): string =>
  createHash("sha1").update(glosses.join("; ")).digest("hex").slice(0, 8);

export const phrasesOf = (row: SenseRow): ReadonlyArray<string> =>
  row.target.split(PHRASES).filter((p) => p !== "");

export const joinPhrases = (phrases: ReadonlyArray<string>): string =>
  phrases.join(PHRASES);

export type SenseFile = {
  /** By JMdict sequence number, then sense number. */
  readonly rows: ReadonlyMap<string, ReadonlyMap<number, SenseRow>>;
  /** Line numbers of lines that are no decision. */
  readonly malformed: ReadonlyArray<number>;
};

const clean = (text: string) => text.replace(/[\t\n]/g, " ");

export const parseSenseFile = (text: string): SenseFile => {
  const rows = new Map<string, Map<number, SenseRow>>();
  const malformed: Array<number> = [];
  text.split("\n").forEach((line, i) => {
    if (line.trim() === "" || line.startsWith("#") || line.startsWith("seq\t"))
      return;
    const [
      seq = "",
      sense = "",
      word = "",
      decision = "",
      target = "",
      first = "",
      hash = "",
      by = "",
      unsure = "",
      gloss = "",
      why = "",
    ] = line.split("\t");
    const n = Number(sense);
    const valid =
      /^\d+$/.test(seq) &&
      Number.isInteger(n) &&
      n > 0 &&
      (DECISIONS as ReadonlyArray<string>).includes(decision) &&
      /^[0-9a-f]{8}$/.test(hash) &&
      (decision !== "fold" || /^\d+$/.test(target)) &&
      (!["phrase", "grammar"].includes(decision) || target !== "");
    if (!valid) {
      malformed.push(i + 1);
      return;
    }
    const of = rows.get(seq) ?? new Map<number, SenseRow>();
    of.set(n, {
      seq,
      sense: n,
      word,
      do: decision as Decision,
      target,
      first: first === "1",
      hash,
      by: by === "hand" ? "hand" : "model",
      unsure: unsure === "1",
      gloss,
      why,
    });
    rows.set(seq, of);
  });
  return { rows, malformed };
};

export const formatSenseFile = (
  rows: Iterable<SenseRow>,
  comment: ReadonlyArray<string> = [],
): string =>
  [
    ...comment.map((line) => `# ${line}`),
    HEADER.join("\t"),
    ...[...rows]
      .sort((a, b) => Number(a.seq) - Number(b.seq) || a.sense - b.sense)
      .map((r) =>
        [
          r.seq,
          r.sense,
          clean(r.word),
          r.do,
          clean(r.target),
          r.first ? "1" : "",
          r.hash,
          r.by,
          r.unsure ? "1" : "",
          clean(r.gloss),
          clean(r.why),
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
  /** Decisions in the file. */
  rows: number;
  /** Senses left out (fold, drop, phrase, grammar). */
  removed: number;
  /** Kept senses moved to the front (`first`). */
  moved: number;
  /** Decisions made on glosses JMdict has since changed: their senses kept. */
  stale: number;
  /** Decisions whose phrase, grammar line or fold target is missing: kept. */
  missingTarget: number;
  /** Decisions for a sense number the entry does not have. */
  noSense: number;
  /** Decisions for an entry JMdict no longer has. */
  gone: number;
  /** Lines that are no decision. */
  malformed: number;
};

export const makeSenseTally = (file: SenseFile | undefined): SenseTally => ({
  rows: [...(file?.rows.values() ?? [])].reduce((n, m) => n + m.size, 0),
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
  /** A phrase is a JMdict entry's spelling. */
  readonly phrase: (text: string) => boolean;
  /** A line of the grammar file, by its word or another spelling. */
  readonly grammar: (word: string) => boolean;
};

/**
 * The entry with its decisions applied: senses folded, dropped, or met in a
 * phrase or grammar line left out, a `first` sense moved to the front. Every
 * sense whose decision can't be applied is kept.
 */
export const applySenseDecisions = (
  entry: JmdictEntry,
  rows: ReadonlyMap<number, SenseRow> | undefined,
  targets: Targets,
  tally: SenseTally,
): JmdictEntry => {
  if (rows === undefined) return entry;
  for (const n of rows.keys()) {
    if (n > entry.senses.length) tally.noSense++;
  }
  // A decision that holds, by sense number; the rest keep their senses.
  const current = new Map<number, SenseRow>();
  entry.senses.forEach((sense, i) => {
    const row = rows.get(i + 1);
    if (row === undefined) return;
    if (row.hash !== glossHash(sense.glosses)) {
      tally.stale++;
      return;
    }
    current.set(i + 1, row);
  });
  const removed = new Set<number>();
  for (const [n, row] of current) {
    const away =
      row.do === "drop" ||
      (row.do === "phrase" && phrasesOf(row).some(targets.phrase)) ||
      (row.do === "grammar" && targets.grammar(row.target));
    if (away) removed.add(n);
    else if (row.do === "phrase" || row.do === "grammar") tally.missingTarget++;
  }
  // A fold goes into an earlier sense that is shown; folds are settled in
  // order, so one into a sense folded itself keeps its sense.
  for (const [n, row] of [...current].sort((a, b) => a[0] - b[0])) {
    if (row.do !== "fold") continue;
    const into = Number(row.target);
    if (
      into >= 1 &&
      into < n &&
      into <= entry.senses.length &&
      !removed.has(into)
    ) {
      removed.add(n);
    } else {
      tally.missingTarget++;
    }
  }
  tally.removed += removed.size;
  const kept: Array<JmdictSense> = [];
  let front: JmdictSense | undefined;
  entry.senses.forEach((sense, i) => {
    if (removed.has(i + 1)) return;
    if (front === undefined && current.get(i + 1)?.first === true && i > 0) {
      front = sense;
      return;
    }
    kept.push(sense);
  });
  if (front !== undefined) tally.moved++;
  return removed.size === 0 && front === undefined
    ? entry
    : { ...entry, senses: front === undefined ? kept : [front, ...kept] };
};
