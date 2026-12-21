import { leadingDefinitions } from "../output/passes/derived.ts";
import type {
  WiktextractEntry,
  WiktextractForm,
  WiktextractSense,
} from "./wiktextract.ts";
import { classTags } from "./tezaurs.ts";
import { zipTextStream } from "./zip.ts";

/**
 * Tēzaurs.lv's dictionary (`tezaurs_<edition>_tei.xml`, zipped; CC BY-SA
 * 4.0), the entries of a pair whose `source` is `tezaurs` (`lv_lv`): each
 * entry as a wiktextract line, so the import reads it as it reads
 * Wiktionary's. Its definitions are Latvian, and so are the labels written
 * before them (`(sarunvaloda) koķetēt`). The word forms come from the forms
 * file, as for Wiktionary's lines (`withTezaursForms`).
 *
 * Kept: every entry but those the site hides, affixes other than prefixes,
 * and hidden examples (corpus quotes the site doesn't show). Those without a
 * part of speech are terms (`asteja`), regional and old words (`sērmukšķe`),
 * which a reader meets in books, and names, mostly places (`Austrija`,
 * `UNTYPED_NAME`); the old and regional ones answer only where no other word
 * does (`OBSOLETE`), and lookups rank the rest after words with one. Multi-word entries are phrases (`iet kāda
 * pēdās`). A definition that only points at another word (`dem. → māja`)
 * gets that word's short meaning (`pamazinājums → māja: ēka, …`).
 *
 * The file is TEI with one element per line (a quote may run over a few),
 * which this reads line by line, without an XML parser.
 */

/** The line's page on tezaurs.lv: an entry's id without the edition (`runāt:1`, `mwe:34136`). */
export const tezaursPageUrl = (id: string): string => {
  const local = id.replace(/^tezaurs_[^_]+_[^_]+__/, "");
  const at = local.lastIndexOf("__");
  const path = at < 0 ? local : `${local.slice(0, at)}:${local.slice(at + 2)}`;
  return `https://tezaurs.lv/${encodeURIComponent(path).replaceAll("%3A", ":")}`;
};

/**
 * The part of speech of a name Tēzaurs gives none (`Austrija`, `Pauls`):
 * mostly places, which lookups rank after the form's other words.
 */
export const UNTYPED_NAME = "untyped-name";

/** Parts of speech, as wiktextract names them. */
const POS: Readonly<Record<string, string>> = {
  Lietvārds: "noun",
  "Darbības vārds": "verb",
  "Īpašības vārds": "adj",
  "Apstākļa vārds": "adv",
  "Skaitļa vārds": "num",
  Vietniekvārds: "pron",
  Prievārds: "prep",
  Saiklis: "conj",
  Partikula: "particle",
  "Izsauksmes vārds": "intj",
  Saīsinājums: "abbrev",
  Reziduālis: "residual",
};

const GENDER: Readonly<Record<string, string>> = {
  Vīriešu: "masculine",
  Sieviešu: "feminine",
};

/**
 * Usage whose senses are old or dialect: kept only for a word with no other
 * (`obsolete`), since a dialect noun spelled like a verb's form (`sākas`
 * "beginning", `sākās`) would otherwise come before the verb, which has its
 * word count.
 */
const OBSOLETE = new Set([
  "Apvidvārds",
  "Dialektisms",
  "Novecojis",
  "Neaktuāls",
  "Sens, reti lietots vārds",
]);

/** How a style shows before a definition, where not its value in lower case. */
const STYLE: Readonly<Record<string, string>> = {
  "Nievājoša ekspresīvā nokrāsa": "nievājoši",
  "Nicinoša ekspresīvā nokrāsa": "nicinoši",
  "Ironiska ekspresīvā nokrāsa": "ironiski",
  "Humoristiska ekspresīvā nokrāsa": "humoristiski",
  "Poētiska stilistiskā nokrāsa": "poētiski",
  "Vienkāršrunas stilistiskā nokrāsa": "vienkāršrunā",
  Vienkāršruna: "vienkāršrunā",
  "Sirsnīga emocionālā nokrāsa": "sirsnīgi",
  "Folkloras valodai raksturīga stilistiskā nokrāsa": "folklorā",
  "Mīlinājuma nokrāsa": "mīlinājumā",
  "Mazvērtīguma nokrāsa": "mazvērtīgi",
};

/** The openings of pointing definitions, as written out (`dem. → māja`). */
const OPENINGS: Readonly<Record<string, string>> = {
  "dem.": "pamazinājums",
  "refl.": "atgriezeniskā forma",
  "divd.": "divdabis",
  "kārtas skait.": "kārtas skaitlis",
};

/** Most examples a sense keeps, and their longest. */
const MAX_EXAMPLES = 3;
const MAX_EXAMPLE_LENGTH = 300;

type Grams = Record<string, string>;

type TeiSense = {
  def: string;
  grams: Grams;
  labels: Array<string>;
  examples: Array<string>;
  senses: Array<TeiSense>;
};

type TeiForm = { type: string; orth?: string; grams: Grams };

type TeiEntry = {
  id: string;
  n: string;
  type: string;
  hidden: boolean;
  grams: Grams;
  labels: Array<string>;
  forms: Array<TeiForm>;
  senses: Array<TeiSense>;
};

const unescape = (text: string): string =>
  text
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&amp;", "&");

/** An element's text: its tags out, entities read, spaces tidied, in a string of its own. */
const textOf = (xml: string): string =>
  [
    ...unescape(xml.replace(/<[^>]*>/g, ""))
      .replace(/\s+/g, " ")
      .replace(/\( /g, "(")
      .replace(/ \)/g, ")")
      .trim(),
  ].join("");

const ATTRIBUTE = (name: string) => new RegExp(`\\b${name}="([^"]*)"`);
const ID = ATTRIBUTE("xml:id");
const N = ATTRIBUTE("n");
const TYPE = ATTRIBUTE("type");
const SUBTYPE = ATTRIBUTE("subtype");
const GRAM = /<gram type="([^"]*)">([^<]*)<\/gram>/;
const ORTH = /<orth type="lemma">([^<]*)<\/orth>/;
const INLINE_FORM = /<form type="([^"]*)">([^<]*)<\/form>/;
const DEF = /<def>(.*)<\/def>/;
const EDITION = /<title>([^<]*)<\/title>/;

/** A grammar group: plain, `properties`, or a restriction (`Formā/atvasinājumā`). */
type Group = { readonly type?: string; readonly subtype?: string };

/**
 * A reader of the dictionary file, fed one line at a time: `line` reads a
 * line, `result` gives the edition and the entries read.
 */
export const tezaursDictionaryReader = () => {
  const entries: Array<TeiEntry> = [];
  let edition = "";
  let inEdition = false;
  let entry: TeiEntry | undefined;
  let form: TeiForm | undefined;
  const senses: Array<TeiSense> = [];
  const groups: Array<Group> = [];
  // An example being read (`undefined` outside one), and whether it's hidden.
  let example: { hidden: boolean; quote?: string } | undefined;
  let quote: string | undefined;

  /** Where a gram read now goes: the sense, the form, or the entry. */
  const owner = () => senses.at(-1) ?? form ?? entry;

  const gram = (name: string, value: string) => {
    // A word's own grammar: in its `properties`, not in a restriction
    // (`Formā/atvasinājumā`: "usually plural").
    if (
      groups.length !== 2 ||
      groups[0]!.type !== undefined ||
      groups[1]!.type !== "properties"
    ) {
      return;
    }
    const target = owner();
    if (target !== undefined) target.grams[name] ??= unescape(value);
  };

  const line = (text: string) => {
    if (quote !== undefined) {
      quote += ` ${text}`;
      if (text.includes("</quote>")) {
        example!.quote = quote;
        quote = undefined;
      }
      return;
    }
    if (example !== undefined) {
      if (text.includes("<quote>")) {
        if (text.includes("</quote>")) example.quote = text;
        else quote = text;
      } else if (text.includes("</cit>")) {
        const sense = senses.at(-1);
        if (!example.hidden && example.quote !== undefined && sense) {
          sense.examples.push(textOf(example.quote));
        }
        example = undefined;
      }
      return;
    }
    if (text.includes("<entry ")) {
      entry = {
        id: ID.exec(text)?.[1] ?? "",
        n: N.exec(text)?.[1] ?? "1",
        type: TYPE.exec(text)?.[1] ?? "main",
        hidden: text.includes('rend="hidden"'),
        grams: {},
        labels: [],
        forms: [],
        senses: [],
      };
      return;
    }
    if (entry === undefined) {
      if (edition === "") {
        if (text.includes("<edition>")) inEdition = true;
        else if (inEdition) {
          const title = EDITION.exec(text);
          if (title !== null) edition = textOf(title[1]!);
        }
      }
      return;
    }
    if (text.includes("</entry>")) {
      entries.push(entry);
      entry = undefined;
      return;
    }
    if (text.includes("<cit ")) {
      example = { hidden: text.includes('rend="hidden"') };
      return;
    }
    if (text.includes("<gramGrp")) {
      if (text.includes("/>")) return;
      const type = TYPE.exec(text)?.[1];
      const subtype = SUBTYPE.exec(text)?.[1];
      groups.push({
        ...(type === undefined ? {} : { type }),
        ...(subtype === undefined ? {} : { subtype }),
      });
      // How common (`reti` "rarely"): the sense's, else the entry's; not
      // another lexeme's (`viņais`, a rare spelling of `viņš`).
      if (
        type === "Vispārīgais_lietojuma_biežums" &&
        subtype !== undefined &&
        (form === undefined || form.type === "lemma")
      ) {
        const labels = (senses.at(-1) ?? entry).labels;
        const label = subtype.toLowerCase();
        if (!labels.includes(label)) labels.push(label);
      }
      if (text.includes("</gramGrp>")) groups.pop();
      return;
    }
    if (text.includes("</gramGrp>")) {
      groups.pop();
      return;
    }
    const found = GRAM.exec(text);
    if (found !== null) {
      gram(found[1]!, found[2]!);
      return;
    }
    const inline = INLINE_FORM.exec(text);
    if (inline !== null) {
      entry.forms.push({
        type: inline[1]!,
        orth: textOf(inline[2]!),
        grams: {},
      });
      return;
    }
    if (text.includes("<form ")) {
      form = { type: TYPE.exec(text)?.[1] ?? "", grams: {} };
      return;
    }
    if (text.includes("</form>")) {
      if (form !== undefined) entry.forms.push(form);
      form = undefined;
      return;
    }
    if (form !== undefined) {
      const orth = ORTH.exec(text);
      if (orth !== null) form.orth ??= textOf(orth[1]!);
      return;
    }
    if (text.includes("<sense ")) {
      const sense: TeiSense = {
        def: "",
        grams: {},
        labels: [],
        examples: [],
        senses: [],
      };
      (senses.at(-1)?.senses ?? entry.senses).push(sense);
      senses.push(sense);
      return;
    }
    if (text.includes("</sense>")) {
      senses.pop();
      return;
    }
    const def = DEF.exec(text);
    if (def !== null && senses.length > 0) {
      senses.at(-1)!.def = textOf(def[1]!);
    }
  };

  const result = () => ({ edition, entries });
  return { line, result };
};

/** The labels a sense or an entry's grammar shows: usage, style, field (`sarunvaloda`, `pārnestā nozīmē`, `medicīna`). */
const gramLabels = (grams: Grams): ReadonlyArray<string> =>
  [
    grams.Lietojums?.toLowerCase(),
    grams.Stils === undefined
      ? undefined
      : (STYLE[grams.Stils] ?? grams.Stils.toLowerCase()),
    grams.Joma?.toLowerCase(),
  ].filter((label) => label !== undefined);

const isPrefix = (grams: Grams): boolean =>
  grams["Kategorija_(vārda_daļai)"] === "Priedēklis";

/** Usage of old, regional and historical words (`OBSOLETE` and `Vēsturisks`). */
const PAST_OR_REGIONAL = new Set([...OBSOLETE, "Vēsturisks"]);

/**
 * Whether the entry goes in the dictionary: see the file's comment. Without
 * a part of speech, a capitalized old, regional or historical word is a name
 * the dictionary doesn't tag so (`Dēla`, an ancient town, which would answer
 * `dēla` of `dēls`).
 */
const isKept = (entry: TeiEntry, grams: Grams, lemma: string): boolean => {
  if (entry.hidden) return false;
  // Of the affixes, only prefixes (`ne-`, `aiz-`): the negation shows `ne-`
  // on a word written with it (`nezinu`). The rest are mostly the parts of
  // learned compounds (`-fobija`, `-cīts`).
  if (entry.type === "affix") return isPrefix(grams);
  if (grams.Vārdšķira !== undefined) return true;
  return (
    grams.Lietvārda_tips === "Īpašvārds" ||
    !(PAST_OR_REGIONAL.has(grams.Lietojums ?? "") && /^\p{Lu}/u.test(lemma))
  );
};

/**
 * A homonym's number written plainly, at the end or before a comma or
 * semicolon (`Griba 1`, `dem. → aķis 1`, `rīkot balles 1; …`).
 */
const PLAIN_HOMONYM = /(\p{L}{3,}) [1-9](?=$|[,;] )/gu;

/** Words a plain number after them is the number of (`cipars 8`, `signāls 1`). */
const NUMBER_WORD = /^(skaitl|cipar|signāl|numur)/iu;

/**
 * A homonym's number (`ara¹`, `Apvīlēt²`, `Griba 1`) and a sense reference
 * after a word (`runu (3)`, `bandas¹(1)`), which mean nothing outside
 * Tēzaurs. A number after a short word is a unit's power (`m²`, `km²`) and
 * stays.
 */
const tidyDef = (def: string): string =>
  def
    .replace(/(\p{L}{3,})[¹²³⁴⁵⁶⁷⁸⁹⁰]+(?:\s?\(\d+\))?/gu, "$1")
    .replace(PLAIN_HOMONYM, (whole, word: string) =>
      NUMBER_WORD.test(word) ? whole : word,
    )
    .replace(/\s+\(\d+\)(?=[\s,.;:]|$)/g, "")
    .trim();

/** A definition that only points at another word: its opening and the word (`dem.`, `māja`). */
const POINTER = /^([^→]{1,60}?)\s*→\s*([^\s,;()]+)$/;

/**
 * The phrase's spellings: each optional part (`(aiz)iet`, `(ak) tu piķis!`)
 * there and left out, a note in brackets (`(retāk stiklu)`) left out. The
 * spelling with every part comes first. A phrase of several words isn't
 * spelled as one word (`(tas) nekas` isn't `nekas`), which would give it
 * that word's forms.
 */
export const phraseSpellings = (phrase: string): ReadonlyArray<string> => {
  const noted = phrase.replace(/\s*\([^()]*\s[^()]*\)/g, "");
  const parts = noted.split(/(\([^()\s]+\))/);
  let spellings = [""];
  for (const part of parts) {
    const optional = /^\(([^()\s]+)\)$/.exec(part)?.[1];
    spellings =
      optional === undefined
        ? spellings.map((s) => s + part)
        : spellings.flatMap((s) => [s + optional, s]);
    if (spellings.length > 8) spellings = spellings.slice(0, 8);
  }
  const all = [
    ...new Set(
      spellings
        .map((s) => s.replace(/\s+/g, " ").trim())
        .filter((s) => s !== "" && !/[()]/.test(s)),
    ),
  ];
  return all[0]?.includes(" ") ? all.filter((s) => s.includes(" ")) : all;
};

/**
 * Each entry kept, as a wiktextract line. `edition` is the file's; pointing
 * definitions are written out with the meaning of the word they point at,
 * which needs every entry read first.
 */
export const tezaursLines = (
  entries: ReadonlyArray<TeiEntry>,
): ReadonlyArray<WiktextractEntry> => {
  // The top senses' definitions of each word, for pointing definitions.
  const meanings = new Map<string, ReadonlyArray<string>>();
  for (const entry of entries) {
    const lemma = entry.forms.find((f) => f.type === "lemma")?.orth;
    if (lemma === undefined || entry.hidden || meanings.has(lemma)) continue;
    const defs = entry.senses
      .map((sense) => tidyDef(sense.def))
      .filter((def) => def !== "" && !POINTER.test(def));
    if (defs.length > 0) meanings.set(lemma, defs);
  }
  // A definition that is only the word it comes from (`pareizi`: "Pareizs",
  // `atlētiski`: "Atlētisks"): the same stem, less an ending of at most two
  // letters. It gets that word's definition too.
  const sameStem = (word: string, base: string): boolean => {
    const stem = word.slice(0, Math.max(3, word.length - 2));
    return base !== word && base.startsWith(stem);
  };
  // `see`: the word the definition sends the reader to, linked where it has
  // an entry (`resolveSee`): a pointer's word, or a definition that is one
  // word ("Uzacis").
  const pointed = (
    def: string,
    word: string,
  ): { readonly text: string; readonly see: ReadonlyArray<string> } => {
    const named = def.toLowerCase();
    const single = /^\p{L}+$/u.test(def) && named !== word.toLowerCase();
    const see = single ? [named] : [];
    const own = single ? meanings.get(named) : undefined;
    if (own !== undefined && sameStem(word.toLowerCase(), named)) {
      return { text: `${def}: ${leadingDefinitions(own)}`, see };
    }
    const found = POINTER.exec(def);
    if (found === null) return { text: def, see };
    const opening = OPENINGS[found[1]!] ?? found[1]!;
    const base = meanings.get(found[2]!);
    const shown = `${opening} → ${found[2]!}`;
    return {
      text:
        base === undefined ? shown : `${shown}: ${leadingDefinitions(base)}`,
      see: [found[2]!],
    };
  };

  return entries.flatMap((entry): ReadonlyArray<WiktextractEntry> => {
    const lemmaForm = entry.forms.find((f) => f.type === "lemma");
    const lemma = lemmaForm?.orth;
    if (lemma === undefined) return [];
    const grams = { ...entry.grams, ...lemmaForm!.grams };
    // A usage on the lemma that another lexeme spelled alike goes without
    // is its inflection's, not the word's: `gulēt` "to lie, sleep" has an
    // old conjugation (guļu) beside the living one (gulu).
    if (
      lemmaForm!.grams.Lietojums !== undefined &&
      entry.forms.some(
        (form) =>
          form.type === "simple" &&
          form.orth === lemma &&
          form.grams.Lietojums === undefined,
      )
    ) {
      delete grams.Lietojums;
    }
    if (!isKept(entry, grams, lemma)) return [];
    const phrase = entry.type === "mwe";
    const spellings = phrase ? phraseSpellings(lemma) : [lemma];
    const word = spellings[0];
    if (word === undefined) return [];
    const pos = phrase
      ? "phrase"
      : entry.type === "affix"
        ? "prefix"
        : grams.Lietvārda_tips === "Īpašvārds"
          ? grams.Vārdšķira === "Lietvārds"
            ? "name"
            : UNTYPED_NAME
          : (POS[grams.Vārdšķira ?? ""] ?? "unknown");
    const entryLabels = [...gramLabels(grams), ...entry.labels];
    const entryObsolete = OBSOLETE.has(grams.Lietojums ?? "");

    const senses: Array<WiktextractSense> = [];
    // Every Tēzaurs sense, a subsense too (1.1), stands as a sense of its own
    // with its own examples: a parent and its subsenses merged into one read
    // as one long run of definitions. A subsense shows its parents' labels,
    // and is out of use when they are; the entry's labels show on each sense.
    const walk = (
      sense: TeiSense,
      inherited: ReadonlyArray<string>,
      obsolete: boolean,
    ) => {
      const labels = [
        ...new Set([...inherited, ...gramLabels(sense.grams), ...sense.labels]),
      ];
      const old = obsolete || OBSOLETE.has(sense.grams.Lietojums ?? "");
      const tidy = tidyDef(sense.def);
      // A definition that is only the word itself points at its other
      // homonym (`ara`'s Latin entry: "ara¹"), which has its own entry.
      const { text: def, see } =
        tidy.toLowerCase() === word.toLowerCase()
          ? { text: "", see: [] }
          : pointed(tidy, word);
      const examples = sense.examples
        .filter((text) => text !== "" && text.length <= MAX_EXAMPLE_LENGTH)
        .slice(0, MAX_EXAMPLES)
        .map((text) => ({ text }));
      if (def !== "") {
        senses.push({
          glosses: [
            labels.length === 0 ? def : `(${labels.join(", ")}) ${def}`,
          ],
          ...(old ? { tags: ["obsolete"] } : {}),
          ...(see.length > 0 ? { see } : {}),
          ...(examples.length > 0 ? { examples } : {}),
        });
      }
      for (const child of sense.senses) walk(child, labels, old);
    };
    for (const sense of entry.senses) {
      walk(sense, entryLabels, entryObsolete);
    }
    if (senses.length === 0) return [];

    const forms: Array<WiktextractForm> = [];
    const alternative = (form: string) => {
      if (form !== word && !forms.some((f) => f.form === form)) {
        forms.push({ form, tags: ["alternative"] });
      }
    };
    spellings.slice(1).forEach(alternative);
    for (const form of entry.forms) {
      if (form.orth === undefined || form === lemmaForm) continue;
      switch (form.type) {
        case "variant":
        // Another lexeme of the entry (`tā`, the feminine of `tas`; a verb's parallel spelling).
        case "simple":
        case "derivative":
        case "variantDerivative":
        case "headword":
        case "phrase":
          (phrase || form.type === "phrase"
            ? phraseSpellings(form.orth)
            : [form.orth]
          ).forEach(alternative);
          break;
        case "abbreviation":
          if ([...form.orth].length > 1) alternative(form.orth);
          break;
      }
    }
    const gender = GENDER[grams.Dzimte ?? ""];
    const tags = [
      ...(gender === undefined ? [] : [gender]),
      ...(phrase ? [] : classTags(grams)),
    ];
    return [
      {
        word,
        pos,
        lang_code: "lv",
        etymology_number: Number(entry.n) || 1,
        ...(tags.length === 0 ? {} : { tags }),
        senses,
        ...(forms.length > 0 ? { forms } : {}),
        page_url: tezaursPageUrl(entry.id),
      },
    ];
  });
};

/** The dictionary file in the zip at `path` (`tezaurs_<edition>_tei.xml.zip`): its edition and lines. */
export const readTezaursDictionary = async (
  path: string,
): Promise<{
  readonly edition: string;
  readonly lines: ReadonlyArray<WiktextractEntry>;
}> => {
  const reader = tezaursDictionaryReader();
  const stream = await zipTextStream(path, "_tei.xml");
  let rest = "";
  for await (const chunk of stream) {
    const text = rest + chunk;
    let at = 0;
    for (;;) {
      const end = text.indexOf("\n", at);
      if (end < 0) break;
      reader.line(text.slice(at, end));
      at = end + 1;
    }
    rest = text.slice(at);
  }
  if (rest !== "") reader.line(rest);
  const { edition, entries } = reader.result();
  return { edition, lines: tezaursLines(entries) };
};
