import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { LANGUAGES_DIR } from "@dict/core/language";
import { Console, Effect, Option, Stream } from "effect";
import { Command, Flag } from "effect/cli";
import { DEFAULT_JMDICT } from "./Importer.ts";
import {
  askWord,
  block,
  decided,
  MIN_SENSES,
  phraseOf,
  phrasesFor,
  readAnswer,
  type Answer,
  type AskItem,
  type AskWord,
  type Phrase,
} from "./senses/ask.ts";
import { openInput } from "./source/input.ts";
import { makeJmdictReader, type JmdictEntry } from "./source/jmdict.ts";
import {
  formatDecision,
  formatSenseFile,
  loadSenseFile,
  type WordDecisions,
} from "./source/jmdictSenses.ts";

/**
 * `bun run senses`: fills `languages/<lang>/senses.tsv` with a model's
 * decisions for the JMdict senses that have none, or whose glosses changed
 * since theirs. `--show <word>` prints a word's senses with their decisions
 * and the model's reasons, for a person checking them. Safe to stop: every answer goes to a cache as it comes
 * (`data/senses/<lang>.answers.jsonl`), a rerun takes up what is left, and
 * the run stops early on a usage limit or on failures in a row rather than
 * spend its retries on them. The file is written even then, with what was
 * answered.
 */

/** Failed calls in a row after which the run stops: something is wrong. */
const FAILURES_IN_A_ROW = 5;

const LIMIT = /limit|quota|rate.?limit|overloaded|429|credit/i;

type Call =
  | { readonly ok: true; readonly text: string }
  | { readonly ok: false; readonly error: string; readonly limit: boolean };

const callModel = (
  input: string,
  prompt: string,
  model: string,
  effort: string,
  cwd: string,
): Promise<Call> =>
  (async () => {
    const child = Bun.spawn(
      [
        "claude",
        "-p",
        "--model",
        model,
        "--effort",
        effort,
        "--tools",
        "",
        "--strict-mcp-config",
        "--setting-sources",
        "",
        "--disable-slash-commands",
        "--no-session-persistence",
        "--system-prompt-file",
        prompt,
        "--output-format",
        "json",
      ],
      { cwd, stdin: new Blob([input]), stdout: "pipe", stderr: "pipe" },
    );
    const [stdout, stderr] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ]);
    await child.exited;
    try {
      const result = JSON.parse(stdout) as {
        is_error?: boolean;
        result?: string;
      };
      if (result.is_error === true || typeof result.result !== "string") {
        const error = String(result.result ?? "error");
        return { ok: false, error, limit: LIMIT.test(error) };
      }
      return { ok: true, text: result.result };
    } catch {
      const error = (stderr || stdout).trim().slice(0, 300) || "no output";
      return { ok: false, error, limit: LIMIT.test(error) };
    }
  })();

const readEntries = (input: string) =>
  Effect.gen(function* () {
    const read = makeJmdictReader();
    const entries: Array<JmdictEntry> = [];
    yield* openInput(input).pipe(
      Stream.decodeText(),
      Stream.splitLines,
      Stream.runForEach((line) =>
        Effect.sync(() => {
          const entry = read(line);
          if (entry !== undefined) entries.push(entry);
        }),
      ),
    );
    return entries;
  });

const readCache = (file: string): ReadonlyArray<Answer> =>
  existsSync(file)
    ? readFileSync(file, "utf8")
        .split("\n")
        .flatMap((line) => {
          try {
            return line.trim() === "" ? [] : [JSON.parse(line) as Answer];
          } catch {
            return []; // a line cut short when a run was stopped
          }
        })
    : [];

const command = Command.make(
  "senses",
  {
    lang: Flag.String("lang").pipe(
      Flag.withDescription("language whose senses.tsv to fill"),
      Flag.withDefault("ja"),
    ),
    jmdict: Flag.String("jmdict").pipe(
      Flag.withDescription(
        "JMdict_e, plain or .gz (default data/raw/JMdict_e.gz)",
      ),
      Flag.optional,
    ),
    model: Flag.String("model").pipe(Flag.withDefault("sonnet")),
    effort: Flag.String("effort").pipe(Flag.withDefault("medium")),
    concurrency: Flag.Int("concurrency").pipe(
      Flag.withDescription("calls at once; more uses a usage limit up faster"),
      Flag.withDefault(3),
    ),
    size: Flag.Int("size").pipe(
      Flag.withDescription("words per call"),
      Flag.withDefault(4),
    ),
    words: Flag.Int("words").pipe(
      Flag.withDescription("ask about this many words at most (a trial run)"),
      Flag.optional,
    ),
    dryRun: Flag.Boolean("dry-run").pipe(
      Flag.withDescription("say what would be asked, and ask nothing"),
      Flag.withDefault(false),
    ),
    show: Flag.String("show").pipe(
      Flag.withDescription(
        "print a word's senses, decisions and reasons, and ask nothing",
      ),
      Flag.optional,
    ),
  },
  Effect.fn(function* ({
    lang,
    jmdict,
    model,
    effort,
    concurrency,
    size,
    words,
    dryRun,
    show,
  }) {
    if (size < 1 || concurrency < 1) {
      yield* Console.error("--size and --concurrency take a number above 0");
      process.exitCode = 1;
      return;
    }
    const out = join(LANGUAGES_DIR, lang, "senses.tsv");
    const prompt = resolve(LANGUAGES_DIR, lang, "senses.prompt.md");
    if (!existsSync(prompt)) {
      return yield* Effect.fail(new Error(`${prompt} is missing`));
    }
    const cache = resolve("data", "senses", `${lang}.answers.jsonl`);
    const file = loadSenseFile(lang);
    if ((file?.malformed.length ?? 0) > 0) {
      yield* Console.error(
        `${out}: lines ${file!.malformed.join(", ")} are no decisions; they are dropped when the file is written`,
      );
    }
    const decisions = new Map<string, WordDecisions>(file?.words ?? []);

    const entries = yield* readEntries(
      Option.getOrElse(jmdict, () => DEFAULT_JMDICT),
    );
    const asked = entries.flatMap((entry) => {
      const word = askWord(entry);
      return word !== undefined && word.senses.length >= MIN_SENSES
        ? [word]
        : [];
    });
    const bySeq = new Map(asked.map((w) => [w.seq, w]));

    // Answers so far, by word and sense: a stopped run's, then this run's.
    const cached = readCache(cache);
    const answers = new Map<string, Map<number, Answer>>();
    const take = (answer: Answer) => {
      const of = answers.get(answer.seq) ?? new Map<number, Answer>();
      of.set(answer.sense, answer);
      answers.set(answer.seq, of);
    };
    /** A word every sense of which is answered becomes its line. */
    const settle = (word: AskWord): boolean => {
      const of = answers.get(word.seq);
      if (of === undefined || word.senses.some((s) => !of.has(s.n))) {
        return false;
      }
      decisions.set(word.seq, {
        seq: word.seq,
        word: word.word,
        hash: word.hash,
        senses: new Map(word.senses.map((s) => [s.n, of.get(s.n)!.decided])),
      });
      return true;
    };

    if (Option.isSome(show)) {
      const why = new Map(cached.map((a) => [`${a.seq}:${a.sense}`, a]));
      for (const word of asked.filter((w) => w.word === show.value)) {
        const own = decisions.get(word.seq);
        yield* Console.log(
          `${word.word} (${word.reading}) ${word.seq}: ${own === undefined ? "not decided" : decided(word, own) ? "decided" : "senses changed since decided"}`,
        );
        for (const s of word.senses) {
          const d = own?.senses.get(s.n) ?? { do: "keep" as const };
          const a = why.get(`${word.seq}:${s.n}`);
          yield* Console.log(
            `  ${formatDecision(s.n, d).padEnd(10)} ${s.glosses.slice(0, 3).join("; ")}${a !== undefined && a.hash === word.hash ? `  (${a.unsure ? "unsure: " : ""}${a.why})` : ""}`,
          );
        }
      }
      return;
    }

    let resumed = 0;
    for (const answer of cached) {
      const word = bySeq.get(answer.seq);
      if (word === undefined || answer.hash !== word.hash) continue;
      if (decided(word, decisions.get(word.seq))) continue;
      take(answer);
      resumed++;
    }
    for (const word of asked) {
      if (!decided(word, decisions.get(word.seq))) settle(word);
    }
    const staleHand = asked.flatMap((w) => {
      const own = decisions.get(w.seq);
      return own !== undefined &&
        !decided(w, own) &&
        [...own.senses.values()].some((d) => d.hand === true)
        ? [w.word]
        : [];
    });
    const open = asked.flatMap((word): Array<AskItem> => {
      if (decided(word, decisions.get(word.seq))) return [];
      const of = answers.get(word.seq);
      const left = word.senses.filter((s) => of?.has(s.n) !== true);
      return [{ word, open: left.map((s) => s.n), phrases: [] }];
    });
    const items = open
      .slice(
        0,
        Option.getOrElse(words, () => open.length),
      )
      .map((item) => ({
        ...item,
        phrases: phrasesFor(item.word.word, phrases(entries)),
      }));
    const sensesToAsk = items.reduce((n, i) => n + i.open.length, 0);
    yield* Console.error(
      `${asked.length} words with ${MIN_SENSES}+ senses; ${resumed} answers taken from ${cache}; asking about ${items.length} words, ${sensesToAsk} senses`,
    );
    if (staleHand.length > 0) {
      yield* Console.error(
        `words with hand decisions whose senses JMdict changed, asked again: ${staleHand.join(", ")}`,
      );
    }

    const write = Effect.sync(() => {
      mkdirSync(dirname(out), { recursive: true });
      const tmp = `${out}.tmp`;
      writeFileSync(
        tmp,
        formatSenseFile(decisions.values(), [
          "Which JMdict senses a popover shows, one line per word: see apps/importer/src/source/jmdictSenses.ts.",
          "Filled by `bun run senses`; `bun run senses --show <word>` prints a word's senses and decisions.",
        ]),
      );
      renameSync(tmp, out);
    });
    if (dryRun || items.length === 0) {
      if (resumed > 0 && !dryRun) yield* write;
      return;
    }

    mkdirSync(dirname(cache), { recursive: true });
    const cwd = mkdtempSync(join(tmpdir(), "senses-"));
    let stopped: string | undefined;
    let failures = 0;
    let answered = 0;
    const batches: Array<Array<AskItem>> = [];
    for (let i = 0; i < items.length; i += size) {
      batches.push(items.slice(i, i + size));
    }

    const ask = Effect.fn(function* (batch: Array<AskItem>) {
      let todo = batch;
      for (let attempt = 1; attempt <= 3 && todo.length > 0; attempt++) {
        if (stopped !== undefined) return;
        const input = `Decide for these words.\n\n${todo.map(block).join("\n\n")}\n`;
        const call = yield* Effect.promise(() =>
          callModel(input, prompt, model, effort, cwd),
        );
        const got = call.ok ? readAnswer(call.text, todo) : [];
        // A reply with no answer we can use is a failed call too.
        if (got.length === 0) {
          const error = call.ok ? "no answer in the reply" : call.error;
          failures++;
          if (!call.ok && call.limit) stopped = `usage limit: ${error}`;
          else if (failures >= FAILURES_IN_A_ROW)
            stopped = `${failures} failed calls in a row, the last: ${error}`;
          continue;
        }
        failures = 0;
        for (const answer of got) {
          appendFileSync(cache, `${JSON.stringify(answer)}\n`);
          take(answer);
        }
        answered += got.length;
        todo = todo.flatMap((item) => {
          if (settle(item.word)) return [];
          const of = answers.get(item.word.seq);
          return [
            { ...item, open: item.open.filter((n) => of?.has(n) !== true) },
          ];
        });
      }
    });
    yield* Effect.forEach(batches, ask, { concurrency, discard: true });
    yield* write;
    const left = sensesToAsk - answered;
    yield* Console.error(
      `answered ${answered} of ${sensesToAsk} senses; wrote ${out}${left > 0 ? `; ${left} left, their words keep every sense until a rerun answers them` : ""}`,
    );
    if (stopped !== undefined) {
      yield* Console.error(
        `stopped (${stopped}). Answers so far are saved: rerun \`bun run senses --lang ${lang}\` to go on.`,
      );
      process.exitCode = 1;
    }
  }),
).pipe(
  Command.withDescription(
    "Decide with a model which JMdict senses a popover shows (languages/<lang>/senses.tsv)",
  ),
);

/** JMdict's expressions and idioms, read once and only when asked for. */
let phraseList: ReadonlyArray<Phrase> | undefined;
const phrases = (entries: ReadonlyArray<JmdictEntry>): ReadonlyArray<Phrase> =>
  (phraseList ??= entries.flatMap((e): Array<Phrase> => {
    const p = phraseOf(e);
    return p === undefined ? [] : [p];
  }));

command.pipe(
  Command.run({ version: "0.1.0" }),
  Effect.provide(NodeServices.layer),
  NodeRuntime.runMain,
);
