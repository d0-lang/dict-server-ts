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
 * counts how many responses changed, lists the entries gone from responses
 * (in how many, for how many words) and the words whose first entry
 * changed, most frequent first, and compares the cost with the base run's.
 * Times depend on the machine and what else runs on it: compare runs made
 * alike. The dictionaries are read from `DATA_DIR` (default `data`), as the
 * server reads them, so two builds can be compared without replacing them.
 */
import { Database } from "bun:sqlite";
import { drizzle } from "drizzle-orm/bun-sqlite";
import {
  closeSync,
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
import { loadAnalyzer } from "../src/lookup/analyzed/analyzer/analyzer.ts";
import { DATA_DIR } from "../src/config.ts";
import type { LookupResult } from "../src/lookup/common/entries.ts";
import { compoundRules } from "../src/lookup/word/compounds/split.ts";
import { warmCompounds } from "../src/lookup/word/compounds/stems.ts";
import { phraseIndex } from "../src/lookup/spaced/phrases/phraseIndex.ts";
import { lookupWord } from "../src/lookup/lookup.ts";

const { values } = parseArgs({
  options: {
    lang: { type: "string" },
    run: { type: "string" },
    base: { type: "string" },
    texts: { type: "string" },
    target: { type: "string", default: "en" },
    shard: { type: "string" },
    merge: { type: "string" },
  },
});
if (values.lang === undefined || values.run === undefined) {
  throw new Error(
    "Usage: dump:lookups --lang <lang> --run <name> [--base <name>] [--shard <i>/<n> | --merge <n>]",
  );
}
const lang = values.lang;
const pair = `${lang}_${values.target}`;
const texts = values.texts ?? `../corpus/${lang}`;
const out = join("apps/server/eval/out", lang, "dump");
const fileOf = (run: string) => join(out, `${run}.jsonl`);
const costFileOf = (run: string) => join(out, `${run}.cost.json`);
const shardFileOf = (run: string, i: number, n: number) =>
  join(out, `${run}.shard-${i}-of-${n}.jsonl`);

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

/**
 * Counts the SQL statements `client` runs. Every statement it prepares, with
 * `query` (cached) or `prepare` (drizzle's), counts each call that runs it.
 */
const countStatements = (client: Database): (() => number) => {
  let count = 0;
  const counting = new WeakSet<object>();
  const counted = <S extends object>(statement: S): S => {
    if (counting.has(statement)) return statement;
    counting.add(statement);
    const methods = statement as unknown as Record<string, unknown>;
    for (const name of ["all", "get", "run", "values", "iterate"]) {
      const run = methods[name];
      if (typeof run !== "function") continue;
      methods[name] = (...args: Array<unknown>) => {
        count++;
        return run.apply(statement, args);
      };
    }
    return statement;
  };
  const { query, prepare } = client;
  client.query = ((sql: string) =>
    counted(query.call(client, sql))) as unknown as typeof client.query;
  client.prepare = ((...args: Parameters<typeof prepare>) =>
    counted(prepare.apply(client, args))) as unknown as typeof client.prepare;
  return () => count;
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
    // A write may take less than it is given (a full disk): the rest is
    // written again, or the error thrown.
    const bytes = Buffer.from(batch.join(""));
    for (let at = 0; at < bytes.length;) {
      at += writeSync(fd, bytes, at, bytes.length - at);
    }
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
  // Entries a response had and no longer has, by entry: in how many
  // responses, for how many words, and one of them.
  let lost = 0;
  const gone = new Map<
    string,
    { clicks: number; words: Set<string>; word: string; context?: string }
  >();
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
      const after = new Set(line.r.entries.map(entryOf));
      const missing = new Set(
        before.r.entries.map(entryOf).filter((entry) => !after.has(entry)),
      );
      if (missing.size > 0) lost++;
      for (const entry of missing) {
        const seen = gone.get(entry);
        if (seen === undefined) {
          gone.set(entry, {
            clicks: 1,
            words: new Set([before.word]),
            word: before.word,
            ...(before.context !== undefined
              ? { context: before.context }
              : {}),
          });
        } else {
          seen.clicks++;
          seen.words.add(before.word);
        }
      }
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
    /** Throws unless the base run has no lookups left. */
    end: () => {
      if (next() !== undefined) throw differs();
    },
    report: () => {
      console.log(`${changed} of ${lookups} responses changed`);
      console.log(
        `entries gone from ${lost} responses: ${gone.size} entries (clicks, words, entry | one of them)`,
      );
      for (const [entry, { clicks, words, word, context }] of [...gone].sort(
        (a, b) => b[1].clicks - a[1].clicks,
      )) {
        console.log(
          `${String(clicks).padStart(5)} ${String(words.size).padStart(4)}  ${entry}   | ${word}: ${(context ?? "").slice(0, 40)}`,
        );
      }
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

/** A lookup as made: its line, what it cost, and whether it is a word's lookup without context. */
type Made = {
  readonly line: Line;
  readonly ms: number;
  readonly sql: number;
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

/** Runs the lookups of `files`, handing each to `emit` as it is made. */
const dump = async (
  files: ReadonlyArray<string>,
  emit: (made: Made) => void,
): Promise<void> => {
  const client = new Database(`${DATA_DIR}/${pair}.sqlite`, { readonly: true });
  const statements = countStatements(client);
  const db = drizzle({ client, schema }) as DictionaryDb;
  const language = readPairLanguage(pair);
  // Built before the first lookup, as the server builds them at startup,
  // so no lookup's cost includes them.
  await loadAnalyzer(language);
  phraseIndex(db, language);
  const rules = compoundRules(language);
  if (rules !== undefined) warmCompounds(db, rules);
  const timed = (
    plain: boolean,
    word: string,
    context?: string,
    at?: number,
  ): void => {
    const before = statements();
    const start = performance.now();
    const r = lookupWord(db, language, word, context, at);
    emit({
      line: {
        word,
        ...(context !== undefined ? { context } : {}),
        ...(at !== undefined ? { at } : {}),
        r,
      },
      ms: performance.now() - start,
      sql: statements() - before,
      plain,
    });
  };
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
        timed(false, word, context, at);
        if (!plain.has(word)) {
          plain.add(word);
          timed(true, word);
        }
      }
    }
  }
};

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

/** An entry as a reader tells it from others: headword, part of speech and reading. */
const entryOf = (entry: LookupResult["entries"][number]): string =>
  `${entry.lemma} ${entry.pos}${entry.pron?.reading === undefined ? "" : ` ${entry.pron.reading}`}`;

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

/**
 * Writes the run from `made` lookups, in order: the run file, its cost, the
 * protocol problems and, with `--base`, the comparison.
 */
const finish = async (
  produce: (
    add: (line: Line, json: string, ms: number, sql: number) => void,
  ) => Promise<void>,
) => {
  const baseFile = values.base === undefined ? undefined : fileOf(values.base);
  if (baseFile !== undefined && !existsSync(baseFile)) {
    throw new Error(`no run at ${baseFile}`);
  }
  // Read before this run's files replace anything: the base may be this run.
  const baseCostFile =
    values.base === undefined ? undefined : costFileOf(values.base);
  const baseCost =
    baseCostFile !== undefined && existsSync(baseCostFile)
      ? (JSON.parse(readFileSync(baseCostFile, "utf8")) as Cost)
      : undefined;
  // Written to a temporary file and renamed when complete, so a failed run
  // leaves no partial file that a later `--base` would compare against.
  const partial = `${fileOf(values.run!)}.partial`;
  const writer = lineWriter(partial);
  const problems = problemCounter();
  const compared = baseFile === undefined ? undefined : comparison(baseFile);
  const ms: Array<number> = [];
  const sql: Array<number> = [];
  await produce((line, json, lineMs, lineSql) => {
    writer.write(json);
    problems.check(line);
    compared?.add(line, json);
    ms.push(lineMs);
    sql.push(lineSql);
  });
  writer.close();
  // A base run with lookups left over fails the run before it is kept.
  compared?.end();
  renameSync(partial, fileOf(values.run!));
  const cost = costOf(ms, sql);
  const costFile = costFileOf(values.run!);
  writeFileSync(`${costFile}.partial`, JSON.stringify(cost, null, 2) + "\n");
  renameSync(`${costFile}.partial`, costFile);
  console.log(`${ms.length} lookups -> ${fileOf(values.run!)}`);
  console.log("protocol problems:", problems.counts);
  console.log(`cost per lookup: ${describeCost(cost)}`);
  if (values.base === undefined) return;
  if (baseCost !== undefined) {
    const before = baseCost;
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
  // without context and what it cost, for `--merge` to put together.
  const [i, n] = parseShard(values.shard);
  const file = shardFileOf(values.run, i, n);
  const writer = lineWriter(`${file}.partial`);
  let lookups = 0;
  await dump(shardFiles(corpusFiles(), i, n), ({ line, ms, sql, plain }) => {
    writer.write(`${plain ? 1 : 0}\t${ms}\t${sql}\t${JSON.stringify(line)}`);
    lookups++;
    collecting();
  });
  writer.close();
  renameSync(`${file}.partial`, file);
  console.log(`shard ${i}/${n}: ${lookups} lookups -> ${file}`);
} else if (values.merge !== undefined) {
  // The shards in order make the same run as one process would: a word's
  // lookup without context comes once, after its first click, so a later
  // shard's copy of it is dropped.
  const n = Number(values.merge);
  if (!Number.isSafeInteger(n) || n < 1) {
    throw new Error(
      `--merge takes a number of shards, 1 or more, not ${values.merge}`,
    );
  }
  const files = Array.from({ length: n }, (_, i) =>
    shardFileOf(values.run!, i, n),
  );
  const missing = files.filter((file) => !existsSync(file));
  if (missing.length > 0) throw new Error(`no shard at ${missing.join(", ")}`);
  await finish(async (add) => {
    const plain = new Set<string>();
    for (const file of files) {
      const next = lineReader(file);
      for (let raw = next(); raw !== undefined; raw = next()) {
        const [flag, ms, sql] = raw.split("\t", 3);
        const json = raw.slice(flag!.length + ms!.length + sql!.length + 3);
        const line = JSON.parse(json) as Line;
        if (flag === "1") {
          if (plain.has(line.word)) continue;
          plain.add(line.word);
        }
        add(line, json, Number(ms), Number(sql));
      }
    }
  });
  for (const file of files) rmSync(file);
} else {
  await finish(async (add) =>
    dump(corpusFiles(), ({ line, ms, sql }) => {
      add(line, JSON.stringify(line), ms, sql);
      collecting();
    }),
  );
}
