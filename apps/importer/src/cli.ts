import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { Console, Effect, Option } from "effect";
import { Command, Flag } from "effect/cli";
import { reportImportError } from "./errors.ts";
import { languagePair } from "./transform/languages.ts";
import {
  DEFAULT_CAMEL_MORPH,
  DEFAULT_JMDICT,
  DEFAULT_KRDICT,
  DEFAULT_SIMPLE_WIKTIONARY,
  DEFAULT_TEZAURS,
  DEFAULT_TEZAURS_DICTIONARY,
  RAW_DUMP_URL,
  defaultWordCounts,
  importWiktextract,
  languageRules,
} from "./Importer.ts";

const command = Command.make(
  "import",
  {
    lang: Flag.String("lang").pipe(
      Flag.withDescription("wiktextract lang_code to import"),
      Flag.withDefault("pl"),
    ),
    target: Flag.String("target").pipe(
      Flag.withDescription(
        "the pair's target language, one of the language's pairs (lv for lv_lv); default its record's target",
      ),
      Flag.optional,
    ),
    input: Flag.String("input").pipe(
      Flag.withAlias("i"),
      Flag.withDescription(
        `wiktextract JSONL: local path or URL, plain or .gz; the raw all-language dump or a file already filtered to one language (default ${RAW_DUMP_URL}). For a pair whose source is tezaurs, its dictionary zip (default ${DEFAULT_TEZAURS_DICTIONARY})`,
      ),
      Flag.optional,
    ),
    out: Flag.String("out").pipe(
      Flag.withAlias("o"),
      Flag.withDescription(
        "output SQLite file (default data/<lang>_<target>.sqlite)",
      ),
      Flag.optional,
    ),
    force: Flag.Boolean("force").pipe(
      Flag.withDescription("overwrite the output file if it already exists"),
      Flag.withDefault(false),
    ),
    noFormOfFallback: Flag.Boolean("no-form-of-fallback").pipe(
      Flag.withDescription(
        "do not add form -> lemma rows from separate form-of entries",
      ),
      Flag.withDefault(false),
    ),
    dump: Flag.String("dump").pipe(
      Flag.withDescription(
        "the dump snapshot the input comes from (dump-2026-10-30), recorded in the file's meta",
      ),
      Flag.optional,
    ),
    jmdict: Flag.String("jmdict").pipe(
      Flag.withDescription(
        "JMdict_e, plain or .gz, for a language whose supplements name jmdict (default data/raw/JMdict_e.gz)",
      ),
      Flag.optional,
    ),
    krdict: Flag.String("krdict").pipe(
      Flag.withDescription(
        "KRDict's JSON download (a zip) for a language whose supplements name krdict (default data/raw/krdict.zip)",
      ),
      Flag.optional,
    ),
    frequency: Flag.String("frequency").pipe(
      Flag.withDescription(
        "word counts (FrequencyWords <lang>_full.txt, plain or .gz) for a language whose supplements name frequencywords (default data/raw/FrequencyWords-<lang>.txt.gz)",
      ),
      Flag.optional,
    ),
    tezaurs: Flag.String("tezaurs").pipe(
      Flag.withDescription(
        "Tēzaurs' word forms (tezaurs_<edition>_wordforms_tei.xml.zip) for a language whose supplements name tezaurs (default data/raw/tezaurs_wordforms_tei.xml.zip)",
      ),
      Flag.optional,
    ),
    simplewiktionary: Flag.String("simplewiktionary").pipe(
      Flag.withDescription(
        "wiktextract's extract of the Simple English Wiktionary, plain or .gz, for a language whose supplements name simplewiktionary (default data/raw/simplewiktionary.jsonl.gz)",
      ),
      Flag.optional,
    ),
    camelmorph: Flag.String("camelmorph").pipe(
      Flag.withDescription(
        "Camel Morph MSA's database, plain or .gz, for a language whose supplements name camelmorph (default data/raw/camel_morph_msa_v1.0.db.gz)",
      ),
      Flag.optional,
    ),
    limit: Flag.Int("limit").pipe(
      Flag.withDescription("stop after this many lines of the language"),
      Flag.optional,
    ),
  },
  Effect.fn(function* ({
    lang,
    target,
    input,
    out,
    force,
    noFormOfFallback,
    dump,
    jmdict,
    krdict,
    frequency,
    tezaurs,
    simplewiktionary,
    camelmorph,
    limit,
  }) {
    const rules = yield* languageRules(lang, Option.getOrUndefined(target));
    const outPath = Option.getOrElse(
      out,
      () => `data/${languagePair(rules)}.sqlite`,
    );
    const inputPath = Option.getOrElse(input, () =>
      rules.source === "tezaurs" ? DEFAULT_TEZAURS_DICTIONARY : RAW_DUMP_URL,
    );
    yield* Console.error(
      `importing ${languagePair(rules)} from ${inputPath} into ${outPath}`,
    );
    const stats = yield* importWiktextract({
      lang,
      target: Option.getOrUndefined(target),
      input: inputPath,
      out: outPath,
      force,
      formOfFallback: !noFormOfFallback,
      dump: Option.getOrUndefined(dump),
      jmdict: (rules.supplements ?? []).includes("jmdict")
        ? Option.getOrElse(jmdict, () => DEFAULT_JMDICT)
        : undefined,
      krdict: (rules.supplements ?? []).includes("krdict")
        ? Option.getOrElse(krdict, () => DEFAULT_KRDICT)
        : undefined,
      frequency: (rules.supplements ?? []).includes("frequencywords")
        ? Option.getOrElse(frequency, () => defaultWordCounts(lang))
        : undefined,
      tezaurs: (rules.supplements ?? []).includes("tezaurs")
        ? Option.getOrElse(tezaurs, () => DEFAULT_TEZAURS)
        : undefined,
      simpleWiktionary: (rules.supplements ?? []).includes("simplewiktionary")
        ? Option.getOrElse(simplewiktionary, () => DEFAULT_SIMPLE_WIKTIONARY)
        : undefined,
      camelMorph: (rules.supplements ?? []).includes("camelmorph")
        ? Option.getOrElse(camelmorph, () => DEFAULT_CAMEL_MORPH)
        : undefined,
      limit: Option.getOrUndefined(limit),
      progressEvery: 20_000,
    });
    yield* Console.log(JSON.stringify(stats, null, 2));
  }),
).pipe(
  Command.withDescription(
    "Build data/<lang>_<target>.sqlite from a wiktextract (kaikki.org) JSONL dump, or Tēzaurs' dictionary for a pair whose source is tezaurs",
  ),
);

command.pipe(
  Command.run({ version: "0.1.0" }),
  reportImportError,
  Effect.provide(NodeServices.layer),
  NodeRuntime.runMain,
);
