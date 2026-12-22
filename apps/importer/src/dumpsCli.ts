import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { NodeRuntime, NodeServices } from "@effect/platform-node";
import {
  type Language,
  languageCodes,
  pairSourceFile,
  readLanguage,
} from "@dict/core/language";
import { Console, Effect } from "effect";
import { Argument, Command } from "effect/cli";
import {
  isSnapshot,
  readPins,
  reportComparisons,
  supplementFile,
  writePins,
} from "./dumps.ts";
import { languageRules } from "./Importer.ts";
import { diffDictionaries, type DictDiff } from "./dictDiff.ts";
import type { ImportStats } from "./stats.ts";

const pinned = Command.make(
  "pinned",
  { lang: Argument.String("lang") },
  Effect.fn(function* ({ lang }) {
    yield* Console.log(readPins()[lang] ?? "");
  }),
).pipe(
  Command.withDescription(
    "Print the snapshot a language is pinned to, or nothing",
  ),
);

const supplements = Command.make(
  "supplements",
  { lang: Argument.String("lang") },
  Effect.fn(function* ({ lang }) {
    const rules = yield* languageRules(lang);
    for (const name of rules.supplements ?? []) {
      yield* Console.log(supplementFile(name, lang));
    }
    for (const { file } of otherPairs(lang)) yield* Console.log(file);
  }),
).pipe(
  Command.withDescription(
    "Print the snapshot files a language's supplements and other pairs need besides its own (JMdict_e.gz, krdict.zip, tezaurs_wordforms_tei.xml.zip, FrequencyWords-<lang>.txt.gz; tezaurs_tei.xml.zip for lv_lv), one per line",
  ),
);

/**
 * The language's pairs besides its record's own (`pairs`), with the snapshot
 * file each is imported from. A pair from a source with no such file (a
 * second Wiktionary pair) fails, rather than a release leaving it out.
 */
const otherPairs = (lang: string) =>
  otherTargets(readLanguage(lang)).map(({ target, pair }) => {
    const file = pairSourceFile(pair.source);
    if (file === undefined) {
      throw new Error(
        `${lang}_${target}: a pair from ${pair.source} has no snapshot file, so a release can't import it`,
      );
    }
    return { target, file };
  });

/** `pairs` without the record's own pair, which its settings may be under (`[pairs.en]` of English). */
const otherTargets = (language: Language) =>
  Object.entries(language.pairs)
    .filter(([target]) => target !== language.target)
    .map(([target, pair]) => ({ target, pair }));

const pairs = Command.make(
  "pairs",
  { lang: Argument.String("lang") },
  Effect.fn(function* ({ lang }) {
    for (const { target, file } of otherPairs(lang)) {
      yield* Console.log(`${target} ${file}`);
    }
  }),
).pipe(
  Command.withDescription(
    "Print the language's pairs besides its record's own, each as its target and the snapshot file it is imported from (lv tezaurs_tei.xml.zip), one per line",
  ),
);

const pin = Command.make(
  "pin",
  { snapshot: Argument.String("snapshot") },
  Effect.fn(function* ({ snapshot }) {
    if (!isSnapshot(snapshot)) {
      return yield* Effect.fail(
        new Error(`${snapshot} is not a snapshot name like dump-2026-10-30`),
      );
    }
    const pins = Object.fromEntries(
      languageCodes().map((lang) => [lang, snapshot]),
    );
    yield* Effect.sync(() => writePins(pins));
  }),
).pipe(
  Command.withDescription(
    "Pin every language in languages/ to a snapshot (rewrites dumps.toml)",
  ),
);

const readJson = <A>(file: string): A | undefined =>
  existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as A) : undefined;

const diff = Command.make(
  "diff",
  { before: Argument.String("before"), after: Argument.String("after") },
  Effect.fn(function* ({ before, after }) {
    const result = yield* Effect.sync(() => diffDictionaries(before, after));
    yield* Console.log(JSON.stringify(result, null, 2));
  }),
).pipe(
  Command.withDescription(
    "What changed between two builds of a dictionary file, as JSON",
  ),
);

const report = Command.make(
  "report",
  { dir: Argument.String("dir") },
  Effect.fn(function* ({ dir }) {
    const comparisons = languageCodes().map((lang) => ({
      lang,
      old: readJson<ImportStats>(join(dir, `${lang}.old.json`)),
      new: readJson<ImportStats>(join(dir, `${lang}.new.json`)),
      diff: readJson<DictDiff>(join(dir, `${lang}.diff.json`)),
    }));
    yield* Console.log(reportComparisons(comparisons));
  }),
).pipe(
  Command.withDescription(
    "Report <dir>/<lang>.old.json against <lang>.new.json (import summaries) and <lang>.diff.json in Markdown",
  ),
);

Command.make("dumps").pipe(
  Command.withDescription("The dump snapshots pinned in dumps.toml"),
  Command.withSubcommands([pinned, supplements, pairs, pin, diff, report]),
  Command.run({ version: "0.1.0" }),
  Effect.provide(NodeServices.layer),
  NodeRuntime.runMain,
);
