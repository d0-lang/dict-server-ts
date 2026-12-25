/**
 * Credit for the material lookups are built from (the protocol's Sources).
 * Metadata lists the sources; a lookup links each entry to its Wiktionary
 * pages (or, for a JMdict, KRDict or Tēzaurs entry, its page on that site, stored whole) and
 * each recording to its file page on Wikimedia Commons. A client shows a link
 * only when its origin is that of a source's `url`, so every link built here
 * must stay on those origins.
 */

/** A metadata `sources` item, as the protocol sends it. */
export type Source = {
  readonly name: string;
  readonly url: string;
  readonly license?: string;
  readonly license_url?: string;
  readonly languages?: ReadonlyArray<string>;
};

export const WIKTIONARY: Source = {
  name: "Wiktionary",
  url: "https://en.wiktionary.org/",
  license: "CC-BY-SA-4.0",
  license_url: "https://creativecommons.org/licenses/by-sa/4.0/",
};

/** Recordings: each file has its own author and licence, on its file page. */
export const COMMONS: Source = {
  name: "Wikimedia Commons",
  url: "https://commons.wikimedia.org/",
};

/** EDRDG's JMdict: Japanese words Wiktionary lacks (`supplements`). */
export const JMDICT: Source = {
  name: "JMdict (EDRDG)",
  url: "https://www.edrdg.org/",
  license: "CC-BY-SA-4.0",
  license_url: "https://creativecommons.org/licenses/by-sa/4.0/",
  languages: ["ja_en"],
};

/**
 * The National Institute of Korean Language's Basic Korean Dictionary
 * (한국어기초사전): the senses of Korean words Wiktionary has too
 * (`supplementSenses`), and words, idioms and grammar expressions it lacks
 * (`supplements`). Its text is CC BY-SA 2.0 KR, which has no SPDX
 * identifier: the protocol takes the licence's name. Its entries' pages,
 * where the client links, have the recordings the dictionary leaves out.
 */
export const KRDICT: Source = {
  name: "Basic Korean Dictionary (한국어기초사전, NIKL)",
  url: "https://krdict.korean.go.kr/",
  license: "CC BY-SA 2.0 KR",
  license_url: "https://creativecommons.org/licenses/by-sa/2.0/kr/",
  languages: ["ko_en"],
};

/**
 * Hermit Dave's FrequencyWords, word counts from the OpenSubtitles 2018
 * subtitles (`supplements`): lookups rank entries by them. The languages are those whose `language.toml` names it.
 */
export const FREQUENCY_WORDS: Source = {
  name: "FrequencyWords (OpenSubtitles 2018)",
  url: "https://github.com/hermitdave/FrequencyWords",
  license: "CC-BY-SA-4.0",
  license_url: "https://creativecommons.org/licenses/by-sa/4.0/",
  languages: [
    "ar_en",
    "de_en",
    "en_en",
    "es_en",
    "fr_en",
    "it_en",
    "lv_en",
    "lv_lv",
    "pl_en",
    "ru_en",
    "uk_en",
  ],
};

/**
 * CAMeL Morph's MSA database (New York University Abu Dhabi): Arabic words
 * Wiktionary lacks, the forms of those it has, and how common each word is
 * in annotated text, which lookups rank by (`supplements`). Its words have
 * no pages of their own: their entries link to the project's.
 */
export const CAMEL_MORPH: Source = {
  name: "Camel Morph MSA (CAMeL Lab, NYU Abu Dhabi)",
  url: "https://github.com/CAMeL-Lab/camel_morph",
  license: "CC-BY-4.0",
  license_url: "https://creativecommons.org/licenses/by/4.0/",
  languages: ["ar_en"],
};

/**
 * Tēzaurs.lv, the Dictionary and Thesaurus of Latvian by the AI Lab of the
 * University of Latvia's IMCS: in `lv_en`, the forms of Latvian words whose
 * Wiktionary page has no table (`supplements`), whose entries link to
 * Wiktionary; in `lv_lv`, every entry (`pairs.lv.source`): its definitions,
 * shown examples and forms, each entry linking to its page on tezaurs.lv.
 */
export const TEZAURS: Source = {
  name: "Tēzaurs.lv (AI Lab, IMCS, University of Latvia)",
  url: "https://tezaurs.lv/",
  license: "CC-BY-SA-4.0",
  license_url: "https://creativecommons.org/licenses/by-sa/4.0/",
  languages: ["lv_en", "lv_lv"],
};

/**
 * The Simple English Wiktionary (`supplements`): in `en_en`, the definitions
 * of the words it has, in plain words, before Wiktionary's in one entry,
 * which links to both pages.
 */
export const SIMPLE_WIKTIONARY: Source = {
  name: "Simple English Wiktionary",
  url: "https://simple.wiktionary.org/",
  license: "CC-BY-SA-4.0",
  license_url: "https://creativecommons.org/licenses/by-sa/4.0/",
  languages: ["en_en"],
};

/**
 * Universal Dependencies treebanks, which the part-of-speech taggers are
 * learned from (`bun run train:tagger`, which names each; the README credits
 * them one by one): AnCora and MarkIT are under CC BY 4.0, the others under
 * CC BY-SA 4.0. The languages are those whose `language.toml` sets
 * `context.partOfSpeech`.
 */
export const UNIVERSAL_DEPENDENCIES: Source = {
  name: "Universal Dependencies treebanks",
  url: "https://universaldependencies.org/",
  license: "CC-BY-SA-4.0",
  license_url: "https://creativecommons.org/licenses/by-sa/4.0/",
  languages: ["es_en", "fr_en", "it_en", "ru_en"],
};

/**
 * What the dictionaries are built from (the importer reads the English
 * Wiktionary; English also the Simple English Wiktionary, Japanese also JMdict, Korean also KRDict, Arabic also Camel Morph, Latvian also
 * Tēzaurs' forms, and `lv_lv` Tēzaurs alone; word counts from FrequencyWords, part-of-speech taggers from Universal Dependencies). A source added here also goes in the legal texts:
 * CLAUDE.md, "A new data source".
 */
export const SOURCES: ReadonlyArray<Source> = [
  WIKTIONARY,
  COMMONS,
  JMDICT,
  KRDICT,
  TEZAURS,
  SIMPLE_WIKTIONARY,
  CAMEL_MORPH,
  FREQUENCY_WORDS,
  UNIVERSAL_DEPENDENCIES,
];

/**
 * A title or heading as MediaWiki writes it in a URL: spaces as `_`, the rest
 * percent-encoded, except `/` and `:` (subpages, namespaces).
 */
const wikiPath = (text: string): string =>
  encodeURIComponent(text.replaceAll(" ", "_"))
    .replaceAll("%2F", "/")
    .replaceAll("%3A", ":");

/**
 * The link to the language's section of a Wiktionary page:
 * `Mutter`, `German` -> `https://en.wiktionary.org/wiki/Mutter#German`.
 * `section` is the language's English name, Wiktionary's heading.
 */
export const wiktionaryPageUrl = (title: string, section: string): string =>
  `${WIKTIONARY.url}wiki/${wikiPath(title)}#${wikiPath(section)}`;

/**
 * The link to a page an entry is built from: a Wiktionary title, or a page
 * stored as its URL (a JMdict entry's, on edrdg.org; a KRDict entry's, on
 * krdict.korean.go.kr; a Tēzaurs entry's, on tezaurs.lv; a Simple Wiktionary
 * page; Camel Morph's on GitHub).
 */
export const pageUrl = (page: string, section: string): string =>
  supplementPage(page) ? page : wiktionaryPageUrl(page, section);

/** Whether a page an entry is built from is another dictionary's than Wiktionary (JMdict, KRDict, Tēzaurs, Camel Morph, Simple Wiktionary). */
export const supplementPage = (page: string): boolean =>
  page.startsWith(JMDICT.url) ||
  page.startsWith(KRDICT.url) ||
  page.startsWith(TEZAURS.url) ||
  page.startsWith(CAMEL_MORPH.url) ||
  page.startsWith(SIMPLE_WIKTIONARY.url);

const COMMONS_UPLOAD = "https://upload.wikimedia.org/wikipedia/commons/";
const COMMONS_FILE_PATH = `${COMMONS.url}wiki/Special:FilePath/`;

/**
 * The Commons file page of a file URL, read from the URL alone: the file name
 * is the path segment after the two hash directories, also in a `transcoded/`
 * URL (`…/commons/transcoded/7/7c/De-Ilsfeld.ogg/De-Ilsfeld.ogg.mp3` ->
 * `…/wiki/File:De-Ilsfeld.ogg`), and of a `Special:FilePath` link, which
 * the grammar files write, with the capital Commons gives a name's first
 * letter (`…/Special:FilePath/zh-zìjǐ.ogg` -> `…/wiki/File:Zh-zìjǐ.ogg`, the
 * file its transcoded `.mp3` names too). Undefined for any other URL. The
 * name stays percent-encoded as the URL has it.
 */
export const commonsFilePage = (url: string): string | undefined => {
  if (url.startsWith(COMMONS_FILE_PATH)) {
    const file = url.slice(COMMONS_FILE_PATH.length).replaceAll(" ", "_");
    return file === "" || file.includes("/")
      ? undefined
      : `${COMMONS.url}wiki/File:${file[0]!.toUpperCase()}${file.slice(1)}`;
  }
  if (!url.startsWith(COMMONS_UPLOAD)) return undefined;
  const parts = url.slice(COMMONS_UPLOAD.length).split("/");
  const transcoded = parts[0] === "transcoded";
  const [first, second, file, ...rest] = transcoded ? parts.slice(1) : parts;
  const hashed =
    first !== undefined &&
    second !== undefined &&
    /^[0-9a-f]$/.test(first) &&
    /^[0-9a-f]{2}$/.test(second) &&
    second.startsWith(first);
  if (!hashed || file === undefined || file === "") return undefined;
  if (transcoded ? rest.length !== 1 : rest.length !== 0) return undefined;
  return `${COMMONS.url}wiki/File:${file}`;
};
