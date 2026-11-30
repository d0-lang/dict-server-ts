/**
 * Runs `dump:lookups` for every language with a dictionary file in `DATA_DIR`
 * (default `data/`), and with `--base` checks which languages' answers
 * changed. Most lookup rules are shared, so a change made for one language
 * can change another's popovers; this finds it without the judge.
 *
 *   bun run dump:all --run before
 *   bun run dump:all --run after --base before --allow ja
 *   bun run dump:all --run after --base before --langs de,uk
 *
 * `--allow` names the languages the change is meant to touch. When any other
 * language's responses changed, the run fails. `--langs` dumps only the
 * languages named. Each language's output is in
 * `apps/server/eval/out/<lang>/dump/<run>.log`.
 *
 * A language's corpus is split into shards that run as processes of their
 * own and are merged into the same run file one process would write. At most
 * `--jobs` processes run at a time (8 by default) and within `--memory`
 * megabytes (8000): a process with Kiwi or Lindera takes up to about 2 GB,
 * any other about 0.7 GB. How many shards a language gets follows from what
 * its lookups took last time (the newest `<run>.cost.json`), so the slowest
 * language doesn't finish long after the others.
 *
 * With `--import`, each language is first imported into `DATA_DIR` from
 * `data/raw/<lang>.jsonl` (`--raw`; `bun run filter` makes them), in the
 * same pool, and its dump starts as soon as its own import is done. It
 * never imports into `data/`, which a running server may be serving:
 *
 *   DATA_DIR=data/my-change bun run dump:all --import --run my-change --base main
 *
 * The importer's report and log go next to each file, `<lang>.import.json`
 * and `<lang>.import.log`.
 *
 * Against a `--base` made with the same code, language record, analyzer
 * model, Bun and corpus (`dumpFiles.ts`), a language replays only the
 * lookups whose reads give other rows in the new build, in one process, and
 * copies the rest from the base; each line says which it did, and why not.
 * `--full` replays every lookup; `--verify` makes a full run as well and
 * fails unless it gives the same file.
 */
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { readPairLanguage } from "@dict/core/language";
import { DATA_DIR } from "../src/config.ts";
import { dumpDir, partialBlocker } from "./dumpFiles.ts";

const { values } = parseArgs({
  options: {
    run: { type: "string" },
    base: { type: "string" },
    allow: { type: "string", default: "" },
    langs: { type: "string" },
    jobs: { type: "string", default: "8" },
    memory: { type: "string", default: "8000" },
    corpus: { type: "string", default: "../corpus" },
    target: { type: "string", default: "en" },
    import: { type: "boolean", default: false },
    raw: { type: "string", default: "data/raw" },
    full: { type: "boolean", default: false },
    verify: { type: "boolean", default: false },
  },
});
if (values.run === undefined) {
  throw new Error(
    "Usage: dump:all --run <name> [--base <name>] [--allow <lang,...>] [--langs <lang,...>] [--jobs <n>] [--memory <MB>] [--corpus <dir>] [--import [--raw <dir>]] [--full | --verify]",
  );
}
if (
  values.import &&
  (process.env["DATA_DIR"] === undefined ||
    resolve(DATA_DIR) === resolve("data"))
) {
  throw new Error(
    "--import builds into DATA_DIR, which must be set and not data/ (a running server may be serving it)",
  );
}
const rawOf = (lang: string) => join(values.raw, `${lang}.jsonl`);
const run = values.run;
const list = (value: string | undefined) =>
  new Set(
    (value ?? "")
      .split(",")
      .map((lang) => lang.trim())
      .filter((lang) => lang !== ""),
  );
const allowed = list(values.allow);
const only = values.langs === undefined ? undefined : list(values.langs);
const jobs = Math.max(1, Number(values.jobs));
const memory = Number(values.memory);

/**
 * Languages with a record in `languages/` and a dictionary file, or with
 * `--import`, an extract to build one from.
 */
const languages = readdirSync("languages", { withFileTypes: true })
  .filter(
    (entry) =>
      entry.isDirectory() &&
      (only === undefined || only.has(entry.name)) &&
      existsSync(join("languages", entry.name, "language.toml")) &&
      existsSync(
        values.import
          ? rawOf(entry.name)
          : `${DATA_DIR}/${entry.name}_${values.target}.sqlite`,
      ),
  )
  .map((entry) => entry.name)
  .sort();
const missing = [...(only ?? [])].filter((lang) => !languages.includes(lang));
if (missing.length > 0) {
  throw new Error(
    values.import
      ? `no extract for ${missing.join(", ")} in ${values.raw}/ (bun run filter --lang ${missing.join(",")} --input <raw dump> --out-dir ${values.raw})`
      : `no dictionary file for ${missing.join(", ")} in ${DATA_DIR}/`,
  );
}
if (languages.length === 0) {
  throw new Error(
    values.import
      ? `no extracts to import in ${values.raw}/`
      : `no dictionary files to dump in ${DATA_DIR}/`,
  );
}

/** Megabytes a dump process of `lang` may take at most. */
const memoryOf = (lang: string): number => {
  const analyzer = readPairLanguage(`${lang}_${values.target}`).context
    .analyzer;
  return analyzer !== undefined && analyzer.dictionary !== "words" ? 2000 : 700;
};

/** Seconds the lookups of `lang` took last time, from the newest cost file. */
const secondsOf = (lang: string): number | undefined => {
  const dir = dumpDir(lang);
  if (!existsSync(dir)) return undefined;
  const newest = readdirSync(dir)
    .filter((file) => file.endsWith(".cost.json"))
    .map((file) => join(dir, file))
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
  if (newest === undefined) return undefined;
  const cost = JSON.parse(readFileSync(newest, "utf8")) as {
    lookups: number;
    ms: { mean: number };
  };
  return (cost.lookups * cost.ms.mean) / 1000;
};

/** Why each language replays every lookup, or undefined where it replays only what changed. */
const fullBecause = new Map(
  languages.map((lang) => [
    lang,
    values.base === undefined
      ? "no --base"
      : values.full
        ? "--full"
        : partialBlocker(
            lang,
            values.base,
            join(values.corpus, lang),
            values.target,
          ),
  ]),
);

/**
 * Shards per language: one per `share` seconds of lookups, where `share`
 * gives the pool about two shards per process to balance; at least a few
 * seconds each, as every shard loads the dictionary and analyzer again.
 */
const seconds = new Map(
  languages.map((lang) => [lang, secondsOf(lang) ?? 20] as const),
);
const total = languages
  .filter((lang) => fullBecause.get(lang) !== undefined)
  .reduce((sum, lang) => sum + seconds.get(lang)!, 0);
const share = Math.max(4, total / (jobs * 2));
const shardsOf = (lang: string) =>
  Math.min(jobs, Math.max(1, Math.round(seconds.get(lang)! / share)));

type Outcome = {
  readonly lang: string;
  readonly ok: boolean;
  /** Responses that differ from the base run, when there is one. */
  readonly changed?: number;
  readonly lookups?: number;
  /** The dump's line comparing the cost with the base run's, when it prints one. */
  readonly cost?: string;
  /** How much it replayed, and why all, when it did. */
  readonly how: string;
};

type Task = {
  readonly lang: string;
  /** The script and its arguments, run with `bun`. */
  readonly args: ReadonlyArray<string>;
  /** Megabytes it may take. */
  readonly memory: number;
  /** Seconds it is expected to take, to start the longest first. */
  readonly seconds: number;
  /** Tasks still to finish before this one can start. */
  waits: number;
  /** What to do with its output when it exits. */
  readonly done: (stdout: string, stderr: string, ok: boolean) => void;
};

const DUMP = "apps/server/eval/lookup-dump.ts";

const common = (lang: string) => [
  "--lang",
  lang,
  "--run",
  run,
  "--texts",
  join(values.corpus, lang),
  "--target",
  values.target,
];

const outcomes: Array<Outcome> = [];
const report = (lang: string, output: string, ok: boolean) => {
  const dir = dumpDir(lang);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${run}.log`), output);
  const changed = /^(\d+) of (\d+) responses changed$/m.exec(output);
  const cost = /^cost against .*$/m.exec(output)?.[0];
  const replayed = /^replayed (\d+) lookups/m.exec(output)?.[1];
  // A partial replay can still turn full, when a read outside any lookup changed.
  const full =
    /^full replay: (.*)$/m.exec(output)?.[1] ?? fullBecause.get(lang);
  const outcome: Outcome = {
    lang,
    ok,
    how:
      replayed !== undefined
        ? `replayed ${replayed}, copied the rest`
        : `replayed all: ${full}`,
    ...(changed !== null
      ? { changed: Number(changed[1]), lookups: Number(changed[2]) }
      : {}),
    ...(cost !== undefined ? { cost } : {}),
  };
  outcomes.push(outcome);
  console.log(
    `${lang}: ${
      !ok
        ? "failed, see its log"
        : outcome.changed === undefined
          ? "done"
          : `${outcome.changed} of ${outcome.lookups} responses changed`
    } (${outcome.how})${outcome.cost === undefined ? "" : `; ${outcome.cost}`}${/^verify: .*$/m.exec(output)?.[0] === undefined ? "" : `; ${/^verify: (.*)$/m.exec(output)![1]}`}`,
  );
};

const base = values.base === undefined ? [] : ["--base", values.base];
const tasks: Array<Task> = [];
for (const lang of languages) {
  const n = shardsOf(lang);
  const each = seconds.get(lang)! / n;
  // The dump's own tasks, and those of them that wait for the import, if
  // there is one: the shards or the one dump, not the merge.
  const dumps: Array<Task> = [];
  const afterImport: Array<Task> = [];
  const waits = values.import ? 1 : 0;
  if (values.import) {
    const file = `${DATA_DIR}/${lang}_${values.target}.sqlite`;
    tasks.push({
      lang,
      args: [
        "apps/importer/src/cli.ts",
        "--lang",
        lang,
        "--input",
        rawOf(lang),
        "--out",
        file,
        "--force",
      ],
      memory: 1000,
      // Imports read about 30 MB of extract a second.
      seconds: statSync(rawOf(lang)).size / 30e6,
      waits: 0,
      done: (stdout, stderr, ok) => {
        mkdirSync(DATA_DIR, { recursive: true });
        writeFileSync(`${DATA_DIR}/${lang}.import.json`, stdout);
        writeFileSync(`${DATA_DIR}/${lang}.import.log`, stderr);
        if (ok) {
          for (const task of afterImport) task.waits--;
          return;
        }
        for (const task of dumps) tasks.splice(tasks.indexOf(task), 1);
        report(lang, `import failed:\n${stderr}`, false);
      },
    });
  }
  const partial = fullBecause.get(lang) === undefined;
  if (partial || n === 1) {
    dumps.push({
      lang,
      args: [
        DUMP,
        ...common(lang),
        ...base,
        ...(values.full ? ["--full"] : []),
        ...(partial && values.verify ? ["--verify"] : []),
      ],
      // A verifying run starts a full one of its own.
      memory: memoryOf(lang) * (partial && values.verify ? 2 : 1),
      // A partial replay mostly checks reads and copies lines.
      seconds: partial
        ? seconds.get(lang)! * (values.verify ? 1.3 : 0.3)
        : each,
      waits,
      done: (stdout, stderr, ok) => report(lang, stdout + stderr, ok),
    });
    afterImport.push(...dumps);
    tasks.push(...dumps);
    continue;
  }
  // The shards, then the merge that writes the run and compares it.
  const shardLogs: Array<string> = [];
  let failed = false;
  const merge: Task = {
    lang,
    args: [DUMP, ...common(lang), ...base, "--merge", String(n)],
    memory: 500,
    seconds: each / 4,
    waits: n,
    done: (stdout, stderr, ok) =>
      report(lang, shardLogs.join("") + stdout + stderr, ok),
  };
  for (let i = 0; i < n; i++) {
    dumps.push({
      lang,
      args: [DUMP, ...common(lang), "--shard", `${i}/${n}`],
      memory: memoryOf(lang),
      seconds: each,
      waits,
      done: (stdout, stderr, ok) => {
        shardLogs.push(stdout + stderr);
        failed ||= !ok;
        merge.waits--;
        if (merge.waits === 0 && failed) {
          tasks.splice(tasks.indexOf(merge), 1);
          report(lang, shardLogs.join(""), false);
        }
      },
    });
  }
  afterImport.push(...dumps);
  dumps.push(merge);
  tasks.push(...dumps);
}

const started = performance.now();
let busy = 0;
const spawned = async (task: Task) => {
  const began = performance.now();
  const child = Bun.spawn(["bun", ...task.args], {
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  busy += performance.now() - began;
  task.done(stdout, stderr, code === 0);
};

// Starts what is ready and fits, longest first, until everything has run. A
// task that fits in no budget at all still runs, alone.
const running = new Set<Promise<void>>();
let used = 0;
while (tasks.length > 0 || running.size > 0) {
  const ready = tasks
    .filter((task) => task.waits === 0)
    .sort((a, b) => b.seconds - a.seconds);
  for (const task of ready) {
    if (running.size >= jobs) break;
    if (used + task.memory > memory && running.size > 0) continue;
    tasks.splice(tasks.indexOf(task), 1);
    used += task.memory;
    const promise: Promise<void> = spawned(task).finally(() => {
      used -= task.memory;
      running.delete(promise);
    });
    running.add(promise);
  }
  if (running.size === 0) {
    throw new Error("tasks left that can't start");
  }
  await Promise.race(running);
}

const failed = outcomes.filter((outcome) => !outcome.ok).map((o) => o.lang);
const unexpected = outcomes
  .filter(
    (outcome) =>
      outcome.ok && (outcome.changed ?? 0) > 0 && !allowed.has(outcome.lang),
  )
  .map((outcome) => outcome.lang);
const wall = performance.now() - started;
console.log(
  `${languages.length} languages in ${Math.round(wall / 1000)} s, ${Math.round((busy / (wall * jobs)) * 100)}% of ${jobs} processes busy`,
);
if (failed.length > 0) console.log(`failed: ${failed.sort().join(", ")}`);
if (unexpected.length > 0) {
  console.log(
    `changed, not in --allow: ${unexpected.sort().join(", ")} (logs in apps/server/eval/out/<lang>/dump/${run}.log)`,
  );
}
if (failed.length > 0 || unexpected.length > 0) process.exit(1);
