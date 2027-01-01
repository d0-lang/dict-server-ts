import { lookupKey } from "@dict/core/lookupKey";
import { Effect, Result, Stream } from "effect";
import { createDictionaryFile } from "@dict/core/DictionaryDb";
import {
  MORE_COMMON_THAN_SPELLED_KEY,
  MOST_COMMON_FIRST_KEY,
  SCHEMA_VERSION,
} from "@dict/core/schema";
import { supplementFile } from "./dumps.ts";
import { ImportError, importFailure } from "./errors.ts";
import {
  type GrammarEntry,
  loadGrammar,
  withCardExamples,
  withLineExamples,
} from "./grammar.ts";
import { loadEverydayWords } from "./everydayWords.ts";
import { loadFirstSenses } from "./firstSenses.ts";
import { loadNumerals } from "./numerals.ts";
import {
  type ConstructionEntry,
  constructionEntries,
  pronounForms,
  readConstructions,
  patternEntries,
  verbFormEntries,
} from "@dict/core/constructions";
import {
  countForms,
  finalizeDatabase,
  prepareOutput,
  publish,
} from "./output/finalize.ts";
import { addFrequencies } from "./output/frequency.ts";
import {
  dropCommonPrincipalParts,
  dropEmptyPrincipalParts,
} from "./output/principalParts.ts";
import { addTextShares } from "./output/textShares.ts";
import { readCamelMorph } from "./source/camelMorph.ts";
import { splitCounts } from "./output/attachedCounts.ts";
import {
  addPriorityFrequencies,
  rankKanaSpellings,
} from "./output/jmdictRanking.ts";
import { makeWriter } from "./output/writer.ts";
import { readWordCounts } from "./source/frequencyWords.ts";
import { isUrl, openInput, readInput } from "./source/input.ts";
import {
  jmdictCreated,
  makeJmdictReader,
  toSupplement,
  type JmdictEntry,
} from "./source/jmdict.ts";
import { krdictSupplements, readKrdictZip } from "./source/krdict.ts";
import {
  orderPage,
  readSimpleLine,
  simpleSupplements,
  simpleWords,
  withoutGrammarWords,
} from "./source/simpleWiktionary.ts";
import type { SupplementEntry } from "./source/supplement.ts";
import {
  addKanaUsual,
  addPriorities,
  type Priority,
} from "./source/jmdictPriority.ts";
import {
  applySenseDecisions,
  loadSenseFile,
  makeSenseTally,
  type SenseFile,
} from "./source/jmdictSenses.ts";
import {
  readTezaurs,
  withTezaursClass,
  withTezaursForms,
  withVariantForms,
} from "./source/tezaurs.ts";
import { readTezaursDictionary } from "./source/tezaursDictionary.ts";
import { parseLine, type WiktextractEntry } from "./source/wiktextract.ts";
import {
  makeTally,
  tallyResult,
  topParentGlosses,
  type ImportStats,
  type Tally,
} from "./stats.ts";
import { unmatchedReadings } from "./output/unmatchedReadings.ts";
import {
  languageCodes,
  pairLanguage,
  pairSourceFile,
} from "@dict/core/language";
import {
  importRules,
  languagePair,
  type LanguageRules,
} from "./transform/languages.ts";
import { transformEntry } from "./transform/transform.ts";
import type { TransformResult } from "./transform/types.ts";

export { ImportError } from "./errors.ts";
export type { ImportStats } from "./stats.ts";

/** Raw English Wiktionary extract, every language (~3 GB gzipped). */
export const RAW_DUMP_URL =
  "https://kaikki.org/dictionary/raw-wiktextract-data.jsonl.gz";

const DEFAULT_BATCH_SIZE = 1000;

/** Where the CLI reads JMdict (`supplements`) unless told otherwise. */
export const DEFAULT_JMDICT = `data/raw/${supplementFile("jmdict", "ja")}`;

/** Where the CLI reads KRDict (`supplements`) unless told otherwise. */
export const DEFAULT_KRDICT = `data/raw/${supplementFile("krdict", "ko")}`;

/** Where the CLI reads Tēzaurs' word forms (`supplements`) unless told otherwise. */
export const DEFAULT_TEZAURS = `data/raw/${supplementFile("tezaurs", "lv")}`;

/** Where the CLI reads the Simple English Wiktionary (`supplements`) unless told otherwise. */
export const DEFAULT_SIMPLE_WIKTIONARY = `data/raw/${supplementFile("simplewiktionary", "en")}`;

/** Camel Morph MSA's database, for a language whose supplements name `camelmorph`. */
export const DEFAULT_CAMEL_MORPH = `data/raw/${supplementFile("camelmorph", "ar")}`;

/** Where the CLI reads Tēzaurs' dictionary, for a pair whose `source` is `tezaurs`, unless told otherwise. */
export const DEFAULT_TEZAURS_DICTIONARY = `data/raw/${pairSourceFile("tezaurs")}`;

/** Where the CLI reads a language's word counts (`supplements`) unless told otherwise. */
export const defaultWordCounts = (lang: string) =>
  `data/raw/${supplementFile("frequencywords", lang)}`;

/** The reading a line's entry got, whichever entry it made. */
const resultReading = (result: TransformResult): string | undefined =>
  [
    result.entry,
    result.laterEntry,
    result.historicalEntry,
    ...(result.outOfUseEntries ?? []),
  ]
    .find((entry) => entry !== undefined)
    ?.pronunciations.find((p) => p.kind === "reading")?.value;

export type ImportOptions = {
  /** wiktextract `lang_code`; needs `languages/<lang>/language.toml` */
  readonly lang: string;
  /** the pair's target language, if not the record's own (`lv` for `lv_lv`, one of its `pairs`) */
  readonly target?: string;
  /**
   * local path or http(s) URL; `.gz` is decompressed while streaming. For a
   * pair whose `source` is `tezaurs`, Tēzaurs' dictionary
   * (`tezaurs_<edition>_tei.xml.zip`), local.
   */
  readonly input: string;
  /** output file; built as `<out>.tmp` and renamed on success */
  readonly out: string;
  /** replace `out` if it already exists; otherwise the import fails up front */
  readonly force?: boolean;
  /** add form -> lemma rows from form-of / alt-of entries (default true) */
  readonly formOfFallback?: boolean;
  /** lines of the target language per write transaction */
  readonly batchSize?: number;
  /** stop after this many lines of the target language */
  readonly limit?: number;
  /** log progress every N target-language lines (0 = off) */
  readonly progressEvery?: number;
  /** the dump snapshot the input comes from (`dump-2026-10-30`), kept in `meta` as `dump` */
  readonly dump?: string;
  /** JMdict (`JMdict_e`, plain or .gz), for a language whose `supplements` name it; without it, none is added */
  readonly jmdict?: string;
  /** KRDict's JSON download (a zip), for a language whose `supplements` name it; without it, none is added */
  readonly krdict?: string;
  /** Word counts (FrequencyWords `<code>_full.txt`, plain or .gz), for a language whose `supplements` name them; without them, entries get no frequency */
  readonly frequency?: string;
  /** Tēzaurs' word forms (`tezaurs_<edition>_wordforms_tei.xml.zip`), for a language whose `supplements` name it; without them, a line without a table gets none */
  readonly tezaurs?: string;
  /** wiktextract's extract of the Simple English Wiktionary (JSONL, plain or .gz), for a language whose `supplements` name it; without it, every definition is Wiktionary's */
  readonly simpleWiktionary?: string;
  /** Camel Morph MSA's database (plain or .gz), for a language whose `supplements` name it; without it, none is added */
  readonly camelMorph?: string;
  /** grammar entries to use instead of `languages/<lang>/grammar.tsv` (tests) */
  readonly grammar?: ReadonlyArray<GrammarEntry>;
  /** JMdict sense decisions to use instead of `languages/<lang>/senses.tsv` (tests) */
  readonly senses?: SenseFile;
  /**
   * construction cards' entries to use instead of `languages/<lang>/constructions.toml`
   * (tests); with `grammar` given, there are none unless given here too
   */
  readonly constructions?: ReadonlyArray<ConstructionEntry>;
};

/**
 * The import rules of `lang`, from `languages/<lang>/language.toml`, for the
 * pair with `target` (the record's own when left out).
 */
export const languageRules = (
  lang: string,
  target?: string,
): Effect.Effect<LanguageRules, ImportError> => {
  const known = languageCodes();
  return known.includes(lang)
    ? pairLanguage(target === undefined ? lang : `${lang}_${target}`).pipe(
        Effect.map(importRules),
        Effect.mapError(
          (e) => new ImportError({ message: `${e.file}: ${e.message}` }),
        ),
      )
    : Effect.fail(
        new ImportError({
          message: `no import rules for "${lang}" (known: ${known.join(", ")})`,
        }),
      );
};

/** Entries of one language from the input, counting every line read. */
const readEntries = (input: string, langCode: string, tally: Tally) =>
  openInput(input).pipe(
    Stream.decodeText(),
    Stream.splitLines,
    Stream.filterMap((line) => {
      tally.linesScanned++;
      const parsed = parseLine(line, langCode);
      if (parsed === "invalid") tally.invalidLines++;
      return typeof parsed === "string"
        ? Result.failVoid
        : Result.succeed<WiktextractEntry>(parsed);
    }),
  );

/**
 * What KRDict's download (`supplements`) adds, as the writer adds it, and
 * the date of its files (`created`), kept in the dictionary's `meta`.
 */
const readKrdict = (input: string) =>
  Effect.gen(function* () {
    const zip = yield* readInput(input);
    const read = yield* Effect.try({
      try: () => readKrdictZip(zip),
      catch: importFailure(`reading ${input}`),
    });
    if (read.entries.length === 0 || read.created === undefined) {
      return yield* Effect.fail(
        new ImportError({
          message: `${input} is no KRDict download (no entry, or no creation date)`,
        }),
      );
    }
    return { entries: krdictSupplements(read.entries), created: read.created };
  });

/**
 * Tēzaurs' word forms (`supplements`), with the edition they come from,
 * kept in the dictionary's `meta`.
 */
const readTezaursFile = (input: string) =>
  Effect.gen(function* () {
    const tezaurs = yield* Effect.tryPromise({
      try: () => readTezaurs(input),
      catch: importFailure(`reading ${input}`),
    });
    if (tezaurs.words.size === 0 || tezaurs.edition === "") {
      return yield* Effect.fail(
        new ImportError({
          message: `${input} is no Tēzaurs word forms file (no word, or no edition)`,
        }),
      );
    }
    return tezaurs;
  });

/** The Simple English Wiktionary's lines that define a word (`supplements`). */
const readSimpleWiktionary = (input: string) =>
  Effect.gen(function* () {
    const lines: Array<WiktextractEntry> = [];
    yield* openInput(input).pipe(
      Stream.decodeText(),
      Stream.splitLines,
      Stream.runForEach((line) =>
        Effect.sync(() => {
          const entry = readSimpleLine(line);
          if (entry !== undefined) lines.push(entry);
        }),
      ),
    );
    if (lines.length === 0) {
      return yield* Effect.fail(
        new ImportError({
          message: `${input} is no extract of the Simple English Wiktionary (no definition)`,
        }),
      );
    }
    return lines;
  });

/**
 * Every JMdict entry that has senses in use, as the writer adds them, and
 * the file's date (`created`), kept in the dictionary's `meta`, and how
 * common its spellings are (`priorities`, `kanaUsual`, from every entry as
 * JMdict has it). An entry with sense decisions (`senses.tsv`) waits for
 * the whole file and has them applied; a phrase a decision names must be a
 * word the dictionary will have (a Wiktionary form, `hasForm`, or a JMdict
 * entry it adds). What became of them is `senses`.
 */
const readJmdict = (
  input: string,
  decisions: SenseFile | undefined,
  grammar: ReadonlyArray<GrammarEntry>,
  hasForm: (key: string) => boolean,
) =>
  Effect.gen(function* () {
    const read = makeJmdictReader();
    // In file order: an entry's own, or the entry when it waits.
    const slots: Array<ReadonlyArray<SupplementEntry> | JmdictEntry> = [];
    const spellings = new Set<string>();
    const priorities = new Map<string, Array<Priority>>();
    const kanaUsual = new Map<string, boolean>();
    let created: string | undefined;
    yield* openInput(input).pipe(
      Stream.decodeText(),
      Stream.splitLines,
      Stream.runForEach((line) =>
        Effect.sync(() => {
          created ??= jmdictCreated(line);
          const entry = read(line);
          if (entry === undefined) return;
          addPriorities(entry, priorities);
          addKanaUsual(entry, kanaUsual);
          const own = toSupplement(entry);
          if (decisions === undefined) {
            slots.push(own);
            return;
          }
          // As the supplement writes them: not a word a stem of which
          // Wiktionary has (先ずは, with 先ず).
          for (const word of own) {
            if (word.stems.some(hasForm)) continue;
            for (const spelling of word.spellings) spellings.add(spelling);
          }
          slots.push(decisions.words.has(entry.seq) ? entry : own);
        }),
      ),
    );
    const tally = makeSenseTally(decisions);
    const lines = new Set(
      grammar.flatMap((entry) => [entry.lemma, ...(entry.forms ?? [])]),
    );
    const targets = {
      phrase: (text: string) => {
        const key = lookupKey(text);
        return spellings.has(key) || hasForm(key);
      },
      grammar: (word: string) => lines.has(word),
    };
    const seen = new Set<string>();
    const entries = slots.flatMap((slot) => {
      if (!("seq" in slot)) return slot;
      seen.add(slot.seq);
      return toSupplement(
        applySenseDecisions(
          slot,
          decisions?.words.get(slot.seq),
          targets,
          tally,
        ),
      );
    });
    for (const seq of decisions?.words.keys() ?? []) {
      if (!seen.has(seq)) tally.gone++;
    }
    if (entries.length === 0 || created === undefined) {
      return yield* Effect.fail(
        new ImportError({
          message: `${input} is no JMdict file (no entry, or no "JMdict created" date)`,
        }),
      );
    }
    return {
      entries,
      created,
      priorities,
      kanaUsual,
      senses: decisions === undefined ? undefined : tally,
    };
  });

/**
 * Stream a wiktextract JSONL (the raw all-language dump or an already filtered
 * file, plain or gzipped, local or remote), keep `lang_code == lang` and
 * build a fresh `<pair>.sqlite`.
 *
 * Parsing and SQLite writes are synchronous CPU work, so the pipeline is
 * sequential; the only async part is reading/decompressing the input.
 */
/**
 * The grammar file's lines, after checking that what they say a word is uses
 * the language's labels: its cases (`formGrammar.cases`), or for one with no
 * case (`=plural`), its numbers and what `formGrammar.tagged` gives.
 */
const checkReadings = (
  grammar: ReadonlyArray<GrammarEntry>,
  formGrammar: LanguageRules["formGrammar"],
): ReadonlyArray<GrammarEntry> => {
  const cases = new Set(Object.values(formGrammar?.cases ?? {}));
  const labels = new Set([
    ...Object.values(formGrammar?.numbers ?? {}),
    ...(formGrammar?.tagged ?? []).flatMap((set) => Object.values(set.tags)),
  ]);
  for (const entry of grammar) {
    for (const reading of entry.readings ?? []) {
      if (reading.label !== undefined) {
        if (labels.has(reading.label)) continue;
        throw new Error(
          `grammar.tsv: ${entry.lemma} ${entry.pos}: "=${reading.label}" is no label of formGrammar in language.toml`,
        );
      }
      const kase = reading.case ?? reading.takes;
      if (kase === undefined || !cases.has(kase)) {
        throw new Error(
          `grammar.tsv: ${entry.lemma} ${entry.pos}: "${kase}" is no case of formGrammar.cases in language.toml`,
        );
      }
    }
  }
  return grammar;
};

export const importWiktextract = Effect.fn("importWiktextract")(function* (
  options: ImportOptions,
) {
  const started = performance.now();
  const elapsedSeconds = () => (performance.now() - started) / 1000;
  const rules = yield* languageRules(options.lang, options.target);
  const tmp = `${options.out}.tmp`;
  const progressEvery = options.progressEvery ?? 0;
  const formOfFallback = options.formOfFallback ?? true;

  yield* prepareOutput(options.out, tmp, options.force ?? false);
  const db = yield* Effect.acquireRelease(
    Effect.try({
      try: () => createDictionaryFile(tmp),
      catch: importFailure(`cannot create ${tmp}`),
    }),
    (db) => Effect.sync(() => db.$client.close(false)),
  );
  // A pair in another language than the record's target has none of its
  // files, which are written in that target (`grammarFiles`).
  const grammar = yield* Effect.try({
    try: () => {
      const lines = checkReadings(
        options.grammar ?? (rules.grammarFiles ? loadGrammar(rules.code) : []),
        rules.formGrammar,
      );
      return rules.grammarExamples
        ? withLineExamples(lines, rules.code === rules.target)
        : lines;
    },
    catch: importFailure("cannot read the grammar file"),
  });
  const numerals = yield* Effect.try({
    try: () => (rules.grammarFiles ? loadNumerals(rules.code) : []),
    catch: importFailure("cannot read the numerals file"),
  });
  const firstSenses = yield* Effect.try({
    try: () => (rules.grammarFiles ? loadFirstSenses(rules.code) : []),
    catch: importFailure("cannot read the first senses file"),
  });
  const everydayWords = yield* Effect.try({
    try: () => (rules.grammarFiles ? loadEverydayWords(rules.code) : []),
    catch: importFailure("cannot read the everyday words file"),
  });
  const constructions = yield* Effect.try({
    try: () => {
      if (options.constructions !== undefined) return options.constructions;
      if (!rules.grammarFiles) return [];
      // The cards' pronouns are the grammar file's: grammar lines given
      // instead of the file (tests) come without them.
      if (options.grammar !== undefined) return [];
      const file = readConstructions(rules.code);
      return file === undefined
        ? []
        : [
            ...constructionEntries(
              file,
              pronounForms(
                file,
                grammar.map((entry) => ({
                  lemma: entry.lemma,
                  readings: entry.readings ?? [],
                })),
              ),
            ),
            ...[...verbFormEntries(file), ...patternEntries(file)].map(
              (card) =>
                rules.grammarExamples
                  ? withCardExamples(card, rules.code === rules.target)
                  : card,
            ),
          ];
    },
    catch: importFailure("cannot read the constructions file"),
  });
  // A suffix the grammar file lists keeps its table (`てます` of `ている`):
  // the grammar line shows it.
  const withGrammar = {
    ...rules,
    grammarWords: new Set(grammar.map((entry) => lookupKey(entry.lemma))),
  };
  const grammarSpellings = new Set(
    grammar.flatMap((entry) => [entry.lemma, ...(entry.forms ?? [])]),
  );
  const writer = makeWriter(db, rules, {
    grammar,
    numerals,
    constructions,
    firstSenses,
  });
  const tally = makeTally();
  const tezaurs =
    options.tezaurs !== undefined &&
    (rules.supplements ?? []).includes("tezaurs")
      ? yield* readTezaursFile(options.tezaurs)
      : undefined;

  const logProgress = () =>
    console.error(
      `[${elapsedSeconds().toFixed(0)}s] ${tally.linesScanned} lines scanned, ${tally.languageLines} ${rules.code}, ${writer.counts.entries} entries`,
    );

  // A page's later etymologies repeat the sounds of the earlier ones (the
  // particle `的` lists `dì`, `dí` of "bright" before its own `de`): each line
  // reads only the sounds its page hasn't given yet, and a line with none of
  // its own as its etymology's earlier line did.
  let page = "";
  let pageSounds = new Set<string>();
  let pageReadings = new Map<string, string>();
  const writeBatch = (batch: ReadonlyArray<WiktextractEntry>) => {
    const results = batch.map((raw) => {
      if (raw.word !== page) {
        page = raw.word;
        pageSounds = new Set();
        pageReadings = new Map();
      }
      const etymology = String(raw.etymology_number ?? "");
      const result = transformEntry(
        withGrammar,
        tezaurs === undefined
          ? raw
          : withTezaursClass(
              tezaurs,
              rules.source === "tezaurs"
                ? withVariantForms(
                    tezaurs,
                    withTezaursForms(tezaurs, raw, grammarSpellings),
                  )
                : withTezaursForms(tezaurs, raw, grammarSpellings),
            ),
        pageSounds,
        pageReadings.get(etymology),
      );
      for (const sound of raw.sounds ?? []) {
        if (sound.zh_pron !== undefined) pageSounds.add(sound.zh_pron);
      }
      const reading = resultReading(result);
      if (reading !== undefined) pageReadings.set(etymology, reading);
      return result;
    });
    results.forEach((result) => tallyResult(tally, result));
    writer.writeBatch(results);
    const before = tally.languageLines;
    tally.languageLines += batch.length;
    if (
      progressEvery > 0 &&
      Math.floor(before / progressEvery) !==
        Math.floor(tally.languageLines / progressEvery)
    ) {
      logProgress();
    }
  };

  const dictionary =
    rules.source === "tezaurs"
      ? yield* Effect.tryPromise({
          try: () => readTezaursDictionary(options.input),
          catch: importFailure(`reading ${options.input}`),
        })
      : undefined;
  const entries =
    dictionary === undefined
      ? readEntries(options.input, rules.code, tally)
      : Stream.fromIterable(dictionary.lines).pipe(
          Stream.tap(() =>
            Effect.sync(() => {
              tally.linesScanned++;
            }),
          ),
        );
  const simple =
    options.simpleWiktionary !== undefined &&
    (rules.supplements ?? []).includes("simplewiktionary")
      ? withoutGrammarWords(
          yield* readSimpleWiktionary(options.simpleWiktionary),
          grammar,
        )
      : undefined;
  const words = simple === undefined ? undefined : simpleWords(simple);
  // With a supplement that orders a page's lines, a batch ends with a page:
  // the last one's lines wait for the next batch.
  let held: ReadonlyArray<WiktextractEntry> = [];
  const writePages = (
    batch: ReadonlyArray<WiktextractEntry>,
    last: boolean,
  ) => {
    if (words === undefined) return writeBatch(batch);
    const lines = [...held, ...batch];
    const pages: Array<Array<WiktextractEntry>> = [];
    for (const line of lines) {
      const page = pages.at(-1);
      if (page?.[0]!.word === line.word) page.push(line);
      else pages.push([line]);
    }
    held = last ? [] : (pages.pop() ?? []);
    writeBatch(pages.flatMap((page) => orderPage(words, page)));
  };
  yield* (
    options.limit === undefined
      ? entries
      : entries.pipe(Stream.take(options.limit))
  ).pipe(
    Stream.grouped(options.batchSize ?? DEFAULT_BATCH_SIZE),
    Stream.runForEach((batch) => Effect.sync(() => writePages(batch, false))),
  );
  if (held.length > 0) writePages([], true);

  // A wrong or truncated input would otherwise publish a dictionary of the
  // grammar file alone, over a good one with `force`.
  if (tally.languageLines === 0) {
    return yield* Effect.fail(
      new ImportError({
        message: `no "${rules.code}" entry in ${options.input} (${tally.linesScanned} lines scanned, ${tally.invalidLines} invalid), so ${options.out} was not written`,
      }),
    );
  }

  const jmdict =
    options.jmdict !== undefined && (rules.supplements ?? []).includes("jmdict")
      ? yield* readJmdict(
          options.jmdict,
          options.senses ?? loadSenseFile(rules.code),
          grammar,
          writer.hasForm,
        )
      : undefined;
  const krdict =
    options.krdict !== undefined && (rules.supplements ?? []).includes("krdict")
      ? yield* readKrdict(options.krdict)
      : undefined;
  const camelMorph =
    options.camelMorph !== undefined &&
    (rules.supplements ?? []).includes("camelmorph")
      ? yield* readCamelMorph(options.camelMorph)
      : undefined;
  const formOf = writer.finish(
    formOfFallback,
    [
      ...(jmdict?.entries ?? []),
      ...(krdict?.entries ?? []),
      ...(simple === undefined ? [] : simpleSupplements(rules, simple)),
    ],
    camelMorph,
  );
  const wordCounts =
    options.frequency !== undefined &&
    (rules.supplements ?? []).includes("frequencywords")
      ? yield* readWordCounts(options.frequency)
      : undefined;
  if (wordCounts !== undefined) {
    addFrequencies(
      db.$client,
      rules.attached === undefined
        ? wordCounts.counts
        : splitCounts(db.$client, rules.attached, wordCounts.counts),
      writer.reflexiveVerbs,
    );
    dropCommonPrincipalParts(
      db.$client,
      rules.principalParts ?? [],
      wordCounts.counts,
    );
  }
  dropEmptyPrincipalParts(db.$client);
  if (camelMorph !== undefined && wordCounts !== undefined) {
    addTextShares(
      db.$client,
      formOf.shares,
      wordCounts,
      new Set(
        grammar.filter(({ adds }) => adds !== true).map(({ lemma }) => lemma),
      ),
      everydayWords,
    );
  }
  // Without word counts, JMdict's own say how common a word is.
  const priorityFrequencies =
    wordCounts === undefined && jmdict !== undefined
      ? addPriorityFrequencies(db.$client, jmdict.priorities)
      : 0;
  const kanaSpellings =
    jmdict === undefined
      ? 0
      : rankKanaSpellings(db.$client, jmdict.kanaUsual, jmdict.priorities);
  const readings = yield* pairLanguage(languagePair(rules)).pipe(
    Effect.map((language) => unmatchedReadings(db.$client, language)),
    Effect.mapError(
      (e) => new ImportError({ message: `${e.file}: ${e.message}` }),
    ),
  );
  const forms = countForms(db.$client);
  finalizeDatabase(db.$client, {
    schema_version: String(SCHEMA_VERSION),
    pair: languagePair(rules),
    lang_code: rules.code,
    source:
      dictionary !== undefined
        ? `Tēzaurs.lv ${dictionary.edition}`
        : isUrl(options.input)
          ? options.input
          : "local wiktextract file",
    ...(options.dump !== undefined ? { dump: options.dump } : {}),
    ...(jmdict !== undefined ? { jmdict: jmdict.created } : {}),
    ...(krdict !== undefined ? { krdict: krdict.created } : {}),
    ...(tezaurs !== undefined ? { tezaurs: tezaurs.edition } : {}),
    ...(simple !== undefined
      ? { simple_wiktionary: String(simple.length) }
      : {}),
    ...(wordCounts !== undefined
      ? { word_counts: String(wordCounts.tokens) }
      : {}),
    ...(wordCounts !== undefined && rules.moreCommonThanSpelled !== undefined
      ? {
          [MORE_COMMON_THAN_SPELLED_KEY]: String(rules.moreCommonThanSpelled),
        }
      : {}),
    ...(wordCounts !== undefined && rules.mostCommonFirst === true
      ? { [MOST_COMMON_FIRST_KEY]: "1" }
      : {}),
    imported_at: new Date().toISOString(),
    limit: options.limit === undefined ? "none" : String(options.limit),
    form_of_fallback: formOfFallback ? "on" : "off",
    entries: String(writer.counts.entries),
    forms: String(
      forms.lemma +
        forms.inflection +
        forms.formOf +
        forms.abbreviation +
        forms.letterVariant,
    ),
  });
  const fileBytes = yield* publish(tmp, options.out);

  const stats: ImportStats = {
    pair: languagePair(rules),
    input: options.input,
    out: options.out,
    linesScanned: tally.linesScanned,
    languageLines: tally.languageLines,
    invalidLines: tally.invalidLines,
    entries: writer.counts.entries,
    mergedLines: writer.counts.mergedLines,
    linesWithoutEntry: tally.linesWithoutEntry,
    senses: writer.counts.senses,
    skippedSenses: tally.skippedSenses,
    pronunciations: writer.counts.pronunciations,
    droppedForms: tally.droppedForms,
    forms,
    formOfLinks: writer.counts.formOfLinks,
    mistakenLinks: writer.counts.mistakenLinks,
    formOfUnresolved: formOf.unresolved,
    historicalEntries: writer.counts.historicalEntries,
    shortForSenses: writer.counts.shortForSenses,
    oldSenses: writer.counts.oldSenses,
    outOfUseEntries: writer.counts.outOfUseEntries,
    derivedCopied: writer.counts.derivedCopied,
    derivedBare: writer.counts.derivedBare,
    degreeMerged: writer.counts.degreeMerged,
    degreeDropped: writer.counts.degreeDropped,
    degreeForms: writer.counts.degreeForms,
    participleForms: writer.counts.participleForms,
    seeLinks: writer.counts.seeLinks,
    grammarEntries: writer.counts.grammarEntries,
    grammarUnmatched: writer.counts.grammarUnmatched,
    grammarReplaced: writer.counts.grammarReplaced,
    firstSensesUnmatched: writer.counts.firstSensesUnmatched,
    readingsUnmatched: readings,
    suffixReflexives: writer.counts.suffixReflexives,
    derivedWords: writer.counts.derivedWords,
    abbreviations: writer.counts.abbreviations,
    letterVariants: writer.counts.letterVariants,
    unspacedAbbreviations: writer.counts.unspacedAbbreviations,
    redirectForms: writer.counts.redirectForms,
    supplementEntries: writer.counts.supplementEntries,
    ...(writer.counts.supplementFirst === undefined
      ? {}
      : { supplementFirst: writer.counts.supplementFirst }),
    ...(writer.counts.supplementSenses === undefined
      ? {}
      : { supplementSenses: writer.counts.supplementSenses }),
    priorityFrequencies,
    kanaSpellings,
    ...(jmdict?.senses === undefined ? {} : { senseDecisions: jmdict.senses }),
    spellingEntries: writer.counts.spellingEntries,
    topParentGlosses: topParentGlosses(tally),
    fileBytes,
    seconds: elapsedSeconds(),
  };
  return stats;
}, Effect.scoped);
