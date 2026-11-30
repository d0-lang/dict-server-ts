/**
 * The files of a corpus dump run (`lookup-dump.ts`), and the fingerprint that
 * decides whether a new run may replay only part of an earlier one.
 *
 * A run is `<run>.jsonl` with its cost, its fingerprint, the reads its
 * lookups made (`<run>.reads.jsonl`: the statements, then one line per
 * distinct read with a digest of its result) and which reads each lookup
 * made (`<run>.lookup-reads`, a line per lookup). A later run against it as
 * `--base` replays only the lookups whose reads return other rows in the
 * new build, which is exact only when nothing else that decides an answer
 * changed: the lookup code, the language's record, the analyzer's model,
 * the runtime and the corpus. The fingerprint holds a hash of each.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { readPairLanguage } from "@dict/core/language";

export const dumpDir = (lang: string) =>
  join("apps/server/eval/out", lang, "dump");

/** Where each file of `run` of `lang` is. */
export const runFiles = (lang: string, run: string) => {
  const at = (suffix: string) => join(dumpDir(lang), `${run}${suffix}`);
  return {
    lines: at(".jsonl"),
    cost: at(".cost.json"),
    fingerprint: at(".fingerprint.json"),
    reads: at(".reads.jsonl"),
    lookupReads: at(".lookup-reads"),
  };
};

/** What decides a run's answers besides the dictionary file, each as a hash. */
export type Fingerprint = {
  /** The lookup code, the dump itself and the installed packages. */
  readonly code: string;
  /** The language's record, the only file of `languages/` the server reads. */
  readonly language: string;
  /** The analyzer's model files, for an analyzer that has them (Kiwi). */
  readonly models: string;
  readonly runtime: string;
  readonly corpus: string;
};

const CODE = [
  "apps/server/src",
  "packages/core/src",
  "apps/server/eval/lookup-dump.ts",
  "apps/server/eval/dumpFiles.ts",
  "bun.lock",
  "package.json",
  "apps/server/package.json",
  "packages/core/package.json",
];

/** Every file under `path` (or `path` itself), sorted, tests left out. */
const filesUnder = (path: string): ReadonlyArray<string> => {
  if (!existsSync(path)) return [];
  if (!statSync(path).isDirectory()) return [path];
  return readdirSync(path, { recursive: true, encoding: "utf8" })
    .map((file) => join(path, file))
    .filter(
      (file) =>
        statSync(file).isFile() &&
        !file.endsWith(".test.ts") &&
        !file.includes("/testing/"),
    )
    .sort();
};

/** A hash of `files`, named from `root` on, by their contents or sizes. */
const hashOf = (
  files: ReadonlyArray<string>,
  { contents = true, root = "" } = {},
): string => {
  const hasher = new Bun.CryptoHasher("sha256");
  for (const file of files) {
    hasher.update(file.slice(root.length));
    hasher.update("\u0000");
    hasher.update(contents ? readFileSync(file) : String(statSync(file).size));
    hasher.update("\u0000");
  }
  return hasher.digest("hex").slice(0, 16);
};

export const fingerprintOf = (
  lang: string,
  texts: string,
  target: string,
): Fingerprint => {
  const analyzer = readPairLanguage(`${lang}_${target}`).context.analyzer;
  // Kiwi's model is large: its files' names and sizes stand for it.
  const modelDir = process.env["KIWI_MODEL_DIR"]?.trim() || "models/kiwi";
  const models =
    analyzer?.dictionary === "kiwi"
      ? hashOf(filesUnder(modelDir), { contents: false, root: modelDir })
      : "";
  return {
    code: hashOf(CODE.flatMap(filesUnder)),
    language: hashOf(
      [lang, target].flatMap((code) =>
        filesUnder(join("languages", code, "language.toml")),
      ),
    ),
    models,
    runtime: `${Bun.version} ${Bun.revision}`,
    corpus: hashOf(
      filesUnder(texts).filter((file) => file.endsWith(".md")),
      { root: texts },
    ),
  };
};

const WHAT: Record<keyof Fingerprint, string> = {
  code: "the lookup code or packages",
  language: "language.toml",
  models: "the analyzer's model",
  runtime: "the Bun version",
  corpus: "the corpus",
};

/**
 * Why a run of `lang` can't replay only part of `base`, or undefined when
 * it can: `base` has its reads, and was made with the same fingerprint.
 */
export const partialBlocker = (
  lang: string,
  base: string,
  texts: string,
  target: string,
): string | undefined => {
  const files = runFiles(lang, base);
  if (![files.lines, files.reads, files.lookupReads].every(existsSync)) {
    return `${base} has no reads logged`;
  }
  if (!existsSync(files.fingerprint)) return `${base} has no fingerprint`;
  const before = JSON.parse(
    readFileSync(files.fingerprint, "utf8"),
  ) as Fingerprint;
  const now = fingerprintOf(lang, texts, target);
  const changed = (Object.keys(WHAT) as Array<keyof Fingerprint>).filter(
    (key) => before[key] !== now[key],
  );
  return changed.length === 0
    ? undefined
    : `${changed.map((key) => WHAT[key]).join(", ")} changed since ${base}`;
};
