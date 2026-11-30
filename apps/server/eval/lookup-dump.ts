/**
 * Runs every word of a language's corpus through the lookup, as the extension
 * sends it, and saves the responses: with the sentence as `context` and `at`
 * (none over 500 characters, as the extension sends none), and each distinct
 * word once more without context. No LLM is involved, so it is the cheap
 * check after a lookup change, before the judge.
 *
 *   bun run dump:lookups --lang ja --run after
 *   bun run dump:lookups --lang ja --run after --base before
 *
 * `--shard <i>/<n>` looks up only shard `i` of `n` (consecutive corpus files
 * with about the same amount of text), and `--merge <n>` then puts the shards
 * together into the run file one process would have written, byte for byte,
 * and reports on it as one process would. `dump:all` runs them.
 *
 * The texts come from the corpus repo next to this one (`../corpus/<lang>`,
 * or `--texts`). Results go to `apps/server/eval/out/<lang>/dump/<run>.jsonl`.
 * Every run reports where a response breaks the protocol's rules for `match`
 * and `segments`, and what a lookup costs: its time and the SQL statements it
 * runs, saved next to the run as `<run>.cost.json`. Lines are written and
 * compared with the base run as they are made, so a run of any size takes
 * little memory beyond the dictionary and analyzer. With `--base`, it also
 * counts how many responses changed, lists the words whose first entry
 * changed, most frequent first, and compares the cost with the base run's.
 * Times depend on the machine and what else runs on it: compare runs made
 * alike. The dictionaries are read from `DATA_DIR` (default `data`), as the
 * server reads them, so two builds can be compared without replacing them.
 */
import { Database } from "bun:sqlite";
import { drizzle } from "drizzle-orm/bun-sqlite";
import {
  closeSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import type { DictionaryDb } from "@dict/core/DictionaryDb";
import { readPairLanguage } from "@dict/core/language";
import { schema } from "@dict/core/schema";
import { loadAnalyzer } from "../src/lookup/common/analyzer.ts";
import {
  digestOf,
  logReads,
  type Read,
  type ReadLog,
  type Reads,
} from "../src/lookup/common/reads.ts";
import { DATA_DIR } from "../src/config.ts";
import type { LookupResult } from "../src/lookup/common/entries.ts";
import { compoundRules } from "../src/lookup/features/compounds/split.ts";
import { warmCompounds } from "../src/lookup/features/compounds/stems.ts";
import { phraseIndex } from "../src/lookup/features/phrases/phraseIndex.ts";
import { lookupWord } from "../src/lookup/lookup.ts";
import {
  dumpDir,
  fingerprintOf,
  partialBlocker,
  runFiles,
} from "./dumpFiles.ts";

const { values } = parseArgs({
  options: {
    lang: { type: "string" },
    run: { type: "string" },
    base: { type: "string" },
    texts: { type: "string" },
    target: { type: "string", default: "en" },
    shard: { type: "string" },
    merge: { type: "string" },
    full: { type: "boolean", default: false },
    verify: { type: "boolean", default: false },
  },
});
if (values.lang === undefined || values.run === undefined) {
  throw new Error(
    "Usage: dump:lookups --lang <lang> --run <name> [--base <name> [--full | --verify]] [--shard <i>/<n> | --merge <n>]",
  );
}
const lang = values.lang;
const pair = `${lang}_${values.target}`;
const texts = values.texts ?? `../corpus/${lang}`;
const out = dumpDir(lang);
const fileOf = (run: string) => runFiles(lang, run).lines;
const costFileOf = (run: string) => runFiles(lang, run).cost;
const shardFileOf = (run: string, i: number, n: number) =>
  join(out, `${run}.shard-${i}-of-${n}.jsonl`);
const shardReadsOf = (run: string, i: number, n: number) =>
  join(out, `${run}.shard-${i}-of-${n}.reads.jsonl`);

/** What the lookups cost: milliseconds and SQL statements per lookup. */
type Cost = {
  readonly lookups: number;
  readonly ms: {
    readonly mean: number;
    readonly p50: number;
    readonly p99: number;
  };
  readonly sql: { readonly mean: number; readonly p99: number };
};

/** The value below which a share `p` of the sorted `values` fall. */
const percentile = (sorted: ReadonlyArray<number>, p: number): number =>
  sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] ?? 0;

const costOf = (
  ms: ReadonlyArray<number>,
  sql: ReadonlyArray<number>,
): Cost => {
  const round = (n: number) => Math.round(n * 100) / 100;
  const mean = (values: ReadonlyArray<number>) =>
    values.reduce((sum, n) => sum + n, 0) / Math.max(1, values.length);
  const sortedMs = [...ms].sort((a, b) => a - b);
  const sortedSql = [...sql].sort((a, b) => a - b);
  return {
    lookups: ms.length,
    ms: {
      mean: round(mean(ms)),
      p50: round(percentile(sortedMs, 0.5)),
      p99: round(percentile(sortedMs, 0.99)),
    },
    sql: { mean: round(mean(sql)), p99: percentile(sortedSql, 0.99) },
  };
};

const describeCost = (cost: Cost) =>
  `${cost.ms.mean} ms mean, ${cost.ms.p50} p50, ${cost.ms.p99} p99; ${cost.sql.mean} SQL statements mean, ${cost.sql.p99} p99`;

/** One lookup: what was sent and what came back. */
type Line = {
  readonly word: string;
  readonly context?: string;
  readonly at?: number;
  readonly r: LookupResult;
};

/** The extension sends no sentence longer than this (`MAX_SENTENCE_CHARS`). */
const MAX_CONTEXT_CHARS = 500;

/** `raw` with whitespace runs as one space and trimmed, and where each kept character was in `raw`, as the extension does. */
const collapse = (raw: string) => {
  let text = "";
  const rawIndex: Array<number> = [];
  let space = -1;
  for (let i = 0; i < raw.length; i++) {
    if (/\s/.test(raw[i]!)) {
      space = space < 0 ? i : space;
      continue;
    }
    if (space >= 0 && text !== "") {
      text += " ";
      rawIndex.push(space);
    }
    space = -1;
    text += raw[i];
    rawIndex.push(i);
  }
  return { text, rawIndex };
};

/** The protocol's `at` for the copy of `word` starting at `start`. */
const copyNumber = (text: string, word: string, start: number) => {
  let count = 0;
  for (
    let i = text.indexOf(word);
    i >= 0 && i <= start;
    i = text.indexOf(word, i + word.length)
  ) {
    count++;
    if (i === start) return count;
  }
  return undefined;
};

/**
 * Writes lines to `path` in batches of about 1 MB: a run is up to 500 MB
 * (French, for its many recordings), so it is never held in memory, and a
 * batch costs no more than Bun's own buffered writer (measured 2026-11-30)
 * while staying synchronous, as the lookups are.
 */
const lineWriter = (path: string) => {
  const fd = openSync(path, "w");
  let batch: Array<string> = [];
  let size = 0;
  const flush = () => {
    if (batch.length === 0) return;
    writeSync(fd, batch.join(""));
    batch = [];
    size = 0;
  };
  return {
    write: (line: string) => {
      batch.push(line, "\n");
      size += line.length + 1;
      if (size >= 1 << 20) flush();
    },
    close: () => {
      flush();
      closeSync(fd);
    },
  };
};

/** Reads `path` one line at a time, in 1 MB chunks, without the newline. */
const lineReader = (path: string) => {
  const fd = openSync(path, "r");
  const chunk = Buffer.alloc(1 << 20);
  const decoder = new TextDecoder();
  let lines: Array<string> = [];
  let next = 0;
  let rest = "";
  let done = false;
  return (): string | undefined => {
    while (next >= lines.length) {
      if (done) return undefined;
      const read = readSync(fd, chunk, 0, chunk.length, null);
      if (read === 0) {
        done = true;
        closeSync(fd);
        lines = rest === "" ? [] : [rest];
        rest = "";
      } else {
        const text =
          rest + decoder.decode(chunk.subarray(0, read), { stream: true });
        lines = text.split("\n");
        rest = lines.pop()!;
      }
      next = 0;
    }
    return lines[next++];
  };
};

/** Compares a run, line by line as it is made, with the base run's. */
const comparison = (baseFile: string) => {
  const next = lineReader(baseFile);
  let lookups = 0;
  let changed = 0;
  const firsts = new Map<string, { count: number; context?: string }>();
  const differs = () =>
    new Error(
      `${dirname(baseFile)}: the runs looked up different words; was the corpus changed?`,
    );
  return {
    add: (line: Line, json: string) => {
      lookups++;
      const raw = next();
      if (raw === undefined) throw differs();
      if (raw === json) return;
      const before = JSON.parse(raw) as Line;
      if (
        before.word !== line.word ||
        before.context !== line.context ||
        before.at !== line.at
      ) {
        throw differs();
      }
      if (JSON.stringify(before.r) === JSON.stringify(line.r)) return;
      changed++;
      const from = firstOf(before.r);
      const to = firstOf(line.r);
      if (from === to) return;
      const key = `${before.word}: ${from}  ->  ${to}`;
      const seen = firsts.get(key);
      firsts.set(key, {
        count: (seen?.count ?? 0) + 1,
        context: seen?.context ?? before.context,
      });
    },
    report: () => {
      if (next() !== undefined) throw differs();
      console.log(`${changed} of ${lookups} responses changed`);
      console.log(
        `first entry changed in ${[...firsts.values()].reduce((sum, { count }) => sum + count, 0)}:`,
      );
      for (const [key, { count, context }] of [...firsts].sort(
        (a, b) => b[1].count - a[1].count,
      )) {
        console.log(
          `${String(count).padStart(5)}  ${key}   | ${(context ?? "").slice(0, 40)}`,
        );
      }
    },
  };
};

/** A lookup as made: its line, what it cost and read, and whether it is a word's lookup without context. */
type Made = {
  readonly line: Line;
  readonly ms: number;
  readonly sql: number;
  readonly reads: Reads;
  readonly plain: boolean;
};

/** The corpus files, sorted, as every run reads them. */
const corpusFiles = (): ReadonlyArray<string> =>
  readdirSync(texts, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".md"))
    .sort();

/**
 * Shard `i` of `n`: a run of consecutive files, cut so that each shard holds
 * about the same amount of text.
 */
const shardFiles = (
  files: ReadonlyArray<string>,
  i: number,
  n: number,
): ReadonlyArray<string> => {
  const sizes = files.map((file) => statSync(join(texts, file)).size);
  const total = sizes.reduce((sum, size) => sum + size, 0);
  let before = 0;
  return files.filter((_, k) => {
    const middle = before + sizes[k]! / 2;
    before += sizes[k]!;
    return Math.min(n - 1, Math.floor((middle / Math.max(1, total)) * n)) === i;
  });
};

/** A click as the extension sends it, or a word's lookup without context. */
type Click = {
  readonly word: string;
  readonly context?: string;
  readonly at?: number;
  readonly plain: boolean;
};

/**
 * Every lookup of `files`, in order: each word with its sentence, and the
 * first time a word comes, once more without context.
 */
function* clicksOf(files: ReadonlyArray<string>): Generator<Click> {
  const sentences = new Intl.Segmenter(lang, { granularity: "sentence" });
  const segmenter = new Intl.Segmenter(lang, { granularity: "word" });
  const plain = new Set<string>();
  for (const file of files) {
    const content = readFileSync(join(texts, file), "utf8");
    for (const { segment } of sentences.segment(content)) {
      const { text: sentence, rawIndex } = collapse(segment);
      for (const part of segmenter.segment(segment)) {
        if (!part.isWordLike || !/\p{L}/u.test(part.segment)) continue;
        const word = part.segment.normalize("NFC");
        const clicked = rawIndex.findIndex((i) => i >= part.index);
        const context =
          sentence.length <= MAX_CONTEXT_CHARS ? sentence : undefined;
        const at =
          context === undefined || clicked < 0
            ? undefined
            : copyNumber(sentence, word, clicked);
        yield {
          word,
          ...(context !== undefined ? { context } : {}),
          ...(at !== undefined ? { at } : {}),
          plain: false,
        };
        if (!plain.has(word)) {
          plain.add(word);
          yield { word, plain: true };
        }
      }
    }
  }
}

/**
 * The dictionary, opened as the server opens it, with its reads logged from
 * the start; `known` are reads logged before, which keep their ids.
 */
const openDictionary = async (known: ReadonlyArray<Read> = []) => {
  const client = new Database(`${DATA_DIR}/${pair}.sqlite`, { readonly: true });
  const log = logReads(client, known);
  const db = drizzle({ client, schema }) as DictionaryDb;
  const language = readPairLanguage(pair);
  // Built before the first lookup, as the server builds them at startup,
  // so no lookup's cost includes them.
  await loadAnalyzer(language);
  phraseIndex(db, language);
  const rules = compoundRules(language);
  if (rules !== undefined) warmCompounds(db, rules);
  /** Looks up `click`, timed, with what it read. */
  const lookup = ({ word, context, at, plain }: Click): Made => {
    const before = log.statements();
    const start = performance.now();
    const { value: r, reads } = log.lookup(() =>
      lookupWord(db, language, word, context, at),
    );
    return {
      line: {
        word,
        ...(context !== undefined ? { context } : {}),
        ...(at !== undefined ? { at } : {}),
        r,
      },
      ms: performance.now() - start,
      sql: log.statements() - before,
      reads,
      plain,
    };
  };
  return { log, lookup };
};

/** A run's reads: the statements, the file's own reads, then one line per read. */
type ReadTable = {
  readonly reads: ReadonlyArray<Read>;
  readonly file: ReadonlyArray<number>;
};

const writeReadTable = (path: string, { reads, file }: ReadTable) => {
  const statements = [...new Set(reads.map((read) => read.sql))];
  const index = new Map(statements.map((sql, i) => [sql, i]));
  const writer = lineWriter(`${path}.partial`);
  writer.write(JSON.stringify({ statements, file: [...file] }));
  for (const read of reads) {
    writer.write(
      JSON.stringify([
        index.get(read.sql),
        read.method,
        read.params,
        read.digest,
      ]),
    );
  }
  writer.close();
  renameSync(`${path}.partial`, path);
};

const readReadTable = (path: string): ReadTable => {
  const next = lineReader(path);
  const head = JSON.parse(next()!) as {
    statements: ReadonlyArray<string>;
    file: ReadonlyArray<number>;
  };
  const reads: Array<Read> = [];
  for (let raw = next(); raw !== undefined; raw = next()) {
    const [sql, method, params, digest] = JSON.parse(raw) as [
      number,
      string,
      string,
      string,
    ];
    reads.push({ sql: head.statements[sql]!, method, params, digest });
  }
  return { reads, file: head.file };
};

const idsOf = (raw: string): Reads =>
  raw === "" ? [] : raw.split(",").map(Number);

/** Counts where responses break the protocol's rules for `match` and `segments`. */
const problemCounter = () => {
  const counts: Record<string, number> = {};
  const add = (problem: string) => {
    counts[problem] = (counts[problem] ?? 0) + 1;
  };
  const check = ({ word, context, r }: Line) => {
    for (const entry of r.entries) {
      if (entry.match === undefined) continue;
      if (context === undefined) add("match without context");
      else if (entry.match.length === 1 && entry.match[0] === word) {
        add("match is just the clicked word");
      } else if (!entry.match.some((run) => run.includes(word))) {
        add("match does not hold the clicked word");
      }
    }
    if (r.segments !== undefined) {
      const spelled = r.segments.map((segment) => segment.text).join("");
      const first = r.entries[0]?.match;
      if (spelled !== word && !(first?.length === 1 && first[0] === spelled)) {
        add("segments spell neither the word nor the first match");
      }
      const indexes = r.segments.flatMap((segment) => segment.entries ?? []);
      if (new Set(indexes).size !== indexes.length) {
        add("an entry in two segments");
      }
    }
  };
  return { check, counts };
};

/** The first entry as a reader sees it first: headword, part of speech, reading, and whether it underlines more. */
const firstOf = (r: LookupResult) => {
  const entry = r.entries[0];
  if (entry === undefined) return "(nothing)";
  const reading = entry.pron?.reading;
  return `${entry.lemma} ${entry.pos}${reading === undefined ? "" : ` ${reading}`}${entry.match === undefined ? "" : ` match=${entry.match.join("|")}`}`;
};

/**
 * Collecting the young objects every 500 lookups: an analyzer's tokens are
 * read out of WebAssembly as many small strings (some 30 UniDic fields a
 * token) that the collector doesn't count, and a loop that never yields
 * gives it no other chance to run, so the process grew to 3.5 GB (Japanese,
 * Korean), all of it garbage. This keeps it near 1.5 GB at no measurable
 * cost (2026-11-30). A server yields between requests and stays lower.
 */
let made = 0;
const collecting = () => {
  if (++made % 500 === 0) Bun.gc(false);
};

/** One line of a run, as `finish` takes it: `ms` is NaN for a line copied from the base run. */
type Add = (
  line: Line,
  json: string,
  ms: number,
  sql: number,
  reads: Reads,
) => void;

/**
 * Writes the run from the lookups `produce` adds, in order: the run file,
 * which reads each made, its cost and fingerprint, the protocol problems
 * and, with `--base`, the comparison. `table` gives the run's reads once
 * all are added.
 */
const finish = async (
  produce: (add: Add) => Promise<void>,
  table: () => ReadTable,
  partial?: { readonly replayed: number },
) => {
  const files = runFiles(lang, values.run!);
  const baseFile = values.base === undefined ? undefined : fileOf(values.base);
  if (baseFile !== undefined && !existsSync(baseFile)) {
    throw new Error(`no run at ${baseFile}`);
  }
  // Written to temporary files and renamed when complete, so a failed run
  // leaves nothing that a later `--base` would compare against.
  const writer = lineWriter(`${files.lines}.partial`);
  const readsWriter = lineWriter(`${files.lookupReads}.partial`);
  const problems = problemCounter();
  const compared = baseFile === undefined ? undefined : comparison(baseFile);
  const ms: Array<number> = [];
  const sql: Array<number> = [];
  let lookups = 0;
  await produce((line, json, lineMs, lineSql, reads) => {
    writer.write(json);
    readsWriter.write(reads.join(","));
    problems.check(line);
    compared?.add(line, json);
    lookups++;
    if (Number.isNaN(lineMs)) return;
    ms.push(lineMs);
    sql.push(lineSql);
  });
  writer.close();
  readsWriter.close();
  writeReadTable(files.reads, table());
  renameSync(`${files.lookupReads}.partial`, files.lookupReads);
  renameSync(`${files.lines}.partial`, files.lines);
  writeFileSync(
    files.fingerprint,
    JSON.stringify(fingerprintOf(lang, texts, values.target), null, 2) + "\n",
  );
  const cost = costOf(ms, sql);
  console.log(`${lookups} lookups -> ${files.lines}`);
  console.log("protocol problems:", problems.counts);
  if (partial !== undefined) {
    // The cost of the few lookups replayed says little about the others:
    // the base run's stands for this run's.
    copyFileSync(costFileOf(values.base!), files.cost);
    console.log(
      `cost per lookup, of the ${partial.replayed} replayed: ${describeCost(cost)}`,
    );
  } else {
    writeFileSync(files.cost, JSON.stringify(cost, null, 2) + "\n");
    console.log(`cost per lookup: ${describeCost(cost)}`);
  }
  if (values.base === undefined) return;
  const baseCost = costFileOf(values.base);
  if (partial !== undefined) {
    // No cost to compare.
  } else if (existsSync(baseCost)) {
    const before = JSON.parse(readFileSync(baseCost, "utf8")) as Cost;
    const change = (from: number, to: number) =>
      `${from} -> ${to} (${to >= from ? "+" : ""}${Math.round(((to - from) / Math.max(from, 0.001)) * 100)}%)`;
    console.log(
      `cost against ${values.base}: ms mean ${change(before.ms.mean, cost.ms.mean)}, p99 ${change(before.ms.p99, cost.ms.p99)}; SQL mean ${change(before.sql.mean, cost.sql.mean)}`,
    );
  } else {
    console.log(`no cost saved for ${values.base}: run it again to compare`);
  }
  compared!.report();
};

/** Runs every lookup of the corpus. */
const fullRun = async () => {
  const { log, lookup } = await openDictionary();
  await finish(
    async (add) => {
      for (const click of clicksOf(corpusFiles())) {
        const { line, ms, sql, reads } = lookup(click);
        add(line, JSON.stringify(line), ms, sql, reads);
        collecting();
      }
    },
    () => ({ reads: log.reads, file: [...log.file] }),
  );
};

/**
 * Replays only the lookups of `base` whose reads now return other rows, and
 * copies every other line: with the same fingerprint, those answer as they
 * did. Gives why it can't when a read the whole file depends on changed
 * (the phrase index, compound stems), as that can change any lookup.
 */
const partialRun = async (base: string): Promise<string | undefined> => {
  const files = runFiles(lang, base);
  const table = readReadTable(files.reads);
  // Every read again, on the new build.
  const started = performance.now();
  const check = new Database(`${DATA_DIR}/${pair}.sqlite`, { readonly: true });
  const changed = new Set<number>();
  const reads = table.reads.map((read, id): Read => {
    const statement = check.query(read.sql) as unknown as Record<
      string,
      (...args: Array<unknown>) => unknown
    >;
    let result = statement[read.method]!(
      ...(JSON.parse(read.params) as Array<unknown>),
    );
    if (read.method === "iterate") result = [...(result as Iterable<unknown>)];
    const digest = digestOf(result);
    if (digest === read.digest) return read;
    changed.add(id);
    return { ...read, digest };
  });
  check.close();
  const fileChanged = table.file.find((id) => changed.has(id));
  if (fileChanged !== undefined) {
    return `a read the whole file depends on changed (${table.reads[fileChanged]!.sql.replace(/\s+/g, " ").slice(0, 60)}…)`;
  }
  console.log(
    `${changed.size} of ${reads.length} reads changed (checked in ${Math.round((performance.now() - started) / 1000)} s)`,
  );
  const { log, lookup } = await openDictionary(reads);
  let replayed = 0;
  await finish(
    async (add) => {
      const lines = lineReader(files.lines);
      const lookupReads = lineReader(files.lookupReads);
      for (const click of clicksOf(corpusFiles())) {
        const json = lines();
        const before = lookupReads();
        if (json === undefined || before === undefined) {
          throw new Error(`${base} has fewer lookups than the corpus`);
        }
        const ids = idsOf(before);
        if (ids.some((id) => changed.has(id))) {
          const made = lookup(click);
          add(
            made.line,
            JSON.stringify(made.line),
            made.ms,
            made.sql,
            made.reads,
          );
          replayed++;
          collecting();
        } else {
          add(JSON.parse(json) as Line, json, Number.NaN, 0, ids);
        }
      }
      if (lines() !== undefined) {
        throw new Error(`${base} has more lookups than the corpus`);
      }
    },
    // Values built once per file on first use may not be built again by
    // the lookups replayed: the base run's file reads stay the file's.
    () => ({
      reads: log.reads,
      file: [...new Set([...table.file, ...log.file])],
    }),
    {
      get replayed() {
        return replayed;
      },
    },
  );
  console.log(`replayed ${replayed} lookups, copied the rest from ${base}`);
  return undefined;
};

/**
 * Runs the corpus again in full, as `<run>.verify`, and fails unless it
 * gives the same file as the partial replay did.
 */
const verify = async () => {
  const run = `${values.run!}.verify`;
  const child = Bun.spawn(
    [
      "bun",
      "apps/server/eval/lookup-dump.ts",
      "--lang",
      lang,
      "--run",
      run,
      "--texts",
      texts,
      "--target",
      values.target,
    ],
    { stdout: "ignore", stderr: "inherit" },
  );
  if ((await child.exited) !== 0)
    throw new Error("the full run for --verify failed");
  const partial = lineReader(fileOf(values.run!));
  const full = lineReader(fileOf(run));
  const differ: Array<string> = [];
  let lookups = 0;
  for (;;) {
    const a = partial();
    const b = full();
    if (a === undefined && b === undefined) break;
    lookups++;
    if (a !== b && differ.length < 10) {
      differ.push(`  line ${lookups}: ${(JSON.parse((a ?? b)!) as Line).word}`);
    }
    if (a !== b && differ.length === 10) differ.push("  …");
  }
  for (const file of Object.values(runFiles(lang, run)))
    rmSync(file, { force: true });
  if (differ.length > 0) {
    console.log(
      `verify: the partial replay differs from a full run:\n${differ.join("\n")}`,
    );
    process.exit(1);
  }
  console.log(
    `verify: the partial replay gives the same ${lookups} lookups as a full run`,
  );
};

/** `<i>/<n>` as two numbers, with `0 <= i < n`. */
const parseShard = (spec: string): readonly [number, number] => {
  const match = /^(\d+)\/(\d+)$/.exec(spec);
  const i = Number(match?.[1]);
  const n = Number(match?.[2]);
  if (match === null || n < 1 || i >= n) {
    throw new Error(`--shard takes <i>/<n> with 0 <= i < n, not ${spec}`);
  }
  return [i, n];
};

mkdirSync(out, { recursive: true });
if (values.shard !== undefined) {
  // One shard: its lookups, each line led by whether it is a word's lookup
  // without context, what it cost and which reads it made, for `--merge`.
  const [i, n] = parseShard(values.shard);
  const file = shardFileOf(values.run, i, n);
  const { log, lookup } = await openDictionary();
  const writer = lineWriter(`${file}.partial`);
  let lookups = 0;
  for (const click of clicksOf(shardFiles(corpusFiles(), i, n))) {
    const { line, ms, sql, reads, plain } = lookup(click);
    writer.write(
      `${plain ? 1 : 0}\t${ms}\t${sql}\t${reads.join(",")}\t${JSON.stringify(line)}`,
    );
    lookups++;
    collecting();
  }
  writer.close();
  writeReadTable(shardReadsOf(values.run, i, n), {
    reads: log.reads,
    file: [...log.file],
  });
  renameSync(`${file}.partial`, file);
  console.log(`shard ${i}/${n}: ${lookups} lookups -> ${file}`);
} else if (values.merge !== undefined) {
  // The shards in order make the same run as one process would: a word's
  // lookup without context comes once, after its first click, so a later
  // shard's copy of it is dropped. Each shard numbered its reads itself:
  // they are numbered again, as one table.
  const n = Number(values.merge);
  const shards = Array.from({ length: n }, (_, i) => ({
    lines: shardFileOf(values.run!, i, n),
    reads: shardReadsOf(values.run!, i, n),
  }));
  const missing = shards
    .flatMap((shard) => [shard.lines, shard.reads])
    .filter((file) => !existsSync(file));
  if (missing.length > 0) throw new Error(`no shard at ${missing.join(", ")}`);
  const reads: Array<Read> = [];
  const ids = new Map<string, number>();
  const file = new Set<number>();
  const idOf = (read: Read) => {
    const key = `${read.method}\u0000${read.params}\u0000${read.sql}`;
    let id = ids.get(key);
    if (id === undefined) {
      id = reads.length;
      reads.push(read);
      ids.set(key, id);
    }
    return id;
  };
  await finish(
    async (add) => {
      const plain = new Set<string>();
      for (const shard of shards) {
        const table = readReadTable(shard.reads);
        const renumbered = table.reads.map(idOf);
        for (const id of table.file) file.add(renumbered[id]!);
        const next = lineReader(shard.lines);
        for (let raw = next(); raw !== undefined; raw = next()) {
          const [flag, ms, sql, lineReads] = raw.split("\t", 4);
          const json = raw.slice(
            flag!.length + ms!.length + sql!.length + lineReads!.length + 4,
          );
          const line = JSON.parse(json) as Line;
          if (flag === "1") {
            if (plain.has(line.word)) continue;
            plain.add(line.word);
          }
          add(
            line,
            json,
            Number(ms),
            Number(sql),
            idsOf(lineReads!).map((id) => renumbered[id]!),
          );
        }
      }
    },
    () => ({ reads, file: [...file] }),
  );
  for (const shard of shards) {
    rmSync(shard.lines);
    rmSync(shard.reads);
  }
} else {
  const blocker =
    values.base === undefined
      ? "no --base"
      : values.full
        ? "--full"
        : partialBlocker(lang, values.base, texts, values.target);
  const why = blocker === undefined ? await partialRun(values.base!) : blocker;
  if (why !== undefined) {
    if (values.base !== undefined) console.log(`full replay: ${why}`);
    await fullRun();
  } else if (values.verify) {
    await verify();
  }
}
