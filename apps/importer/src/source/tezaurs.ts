import type { UdPos } from "@dict/core/schema";
import { toUdPos } from "../transform/pos.ts";
import type { WiktextractEntry, WiktextractForm } from "./wiktextract.ts";
import { zipTextStream } from "./zip.ts";

/**
 * Tēzaurs.lv (https://tezaurs.lv), the Dictionary and Thesaurus of Latvian
 * by the AI Lab of the University of Latvia's IMCS, CC BY-SA 4.0: its word
 * forms appendix (`tezaurs_<edition>_wordforms_tei.xml`, zipped), which lists
 * every inflected form of a word with its grammar. A Latvian Wiktionary line
 * without a table gets the forms of the word Tēzaurs has under its lemma and
 * part of speech (`withTezaursForms`), as table rows with wiktextract's
 * tags, so the import reads them as it reads a table.
 *
 * The forms kept are those a table gives: no negated form that is `ne` and
 * another form of the word (a reader shows `nezinu` as `ne` and `zinu`,
 * `negationPrefix`), though `nav` of `būt` and `neko` of `nekas` are kept;
 * only the dictionary form of
 * each participle (`declinedEndings` finds the rest: participles are four
 * fifths of the file), and no comparative or superlative (`derivedWords`
 * spells those). The file is TEI with one element per line, which this reads
 * line by line, without an XML parser.
 */

/** An entry's page on tezaurs.lv: its id without the edition (`runāt:1`, `mwe:34136`). */
export const tezaursPageUrl = (id: string): string => {
  const local = id.replace(/^tezaurs_[^_]+_[^_]+__/, "");
  const at = local.lastIndexOf("__");
  const path = at < 0 ? local : `${local.slice(0, at)}:${local.slice(at + 2)}`;
  return `https://tezaurs.lv/${encodeURIComponent(path).replaceAll("%3A", ":")}`;
};

/** A word of Tēzaurs: its lemma, part of speech, gender, class, and forms as table rows. */
export type TezaursWord = {
  readonly lemma: string;
  /**
   * Its dictionary entry's page (`tezaursPageUrl`), which tells homonyms
   * apart: `patikt:1` "to like", `patikt:2` "to move somewhere".
   */
  readonly page?: string;
  readonly pos: UdPos;
  readonly gender?: "masculine" | "feminine";
  /** How it declines or conjugates, as line tags (`classTags`). */
  readonly tags?: ReadonlyArray<string>;
  readonly forms: ReadonlyArray<WiktextractForm>;
  /** The forms of `forms` that are negated (`nav` of `būt`), where any is. */
  readonly negated?: ReadonlyArray<string>;
};

/** The words by lemma, and the edition they come from (`Summer 2026`). */
export type Tezaurs = {
  readonly edition: string;
  readonly words: ReadonlyMap<string, ReadonlyArray<TezaursWord>>;
};

/** What a table row's `source` is for a form from Tēzaurs. */
export const TEZAURS_SOURCE = "tezaurs";

const POS: Readonly<Record<string, UdPos>> = {
  Lietvārds: "NOUN",
  "Darbības vārds": "VERB",
  "Īpašības vārds": "ADJ",
  "Apstākļa vārds": "ADV",
  "Skaitļa vārds": "NUM",
  Vietniekvārds: "PRON",
  Prievārds: "ADP",
  Saiklis: "CCONJ",
  Partikula: "PART",
  "Izsauksmes vārds": "INTJ",
};

const GENDER: Readonly<Record<string, "masculine" | "feminine">> = {
  Vīriešu: "masculine",
  Sieviešu: "feminine",
};

/** Each grammar value's wiktextract tags, by attribute. `Nepiemīt` ("doesn't apply") has none. */
const TAGS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  Izteiksme: {
    Nenoteiksme: "infinitive",
    Īstenības: "indicative",
    Pavēles: "imperative",
    // wiktextract tags Latvian's conditional present (`runātu`)
    Vēlējuma: "conditional present",
    Vajadzības: "debitive indicative",
    "Vajadzības, atstāstījuma paveids": "debitive renarrative",
    Atstāstījuma: "renarrative",
    Divdabis: "participle",
  },
  Laiks: { Tagadne: "present", Pagātne: "past", Nākotne: "future" },
  Persona: { "1": "first-person", "2": "second-person", "3": "third-person" },
  Skaitlis: { Vienskaitlis: "singular", Daudzskaitlis: "plural" },
  Locījums: {
    Nominatīvs: "nominative",
    Ģenitīvs: "genitive",
    Datīvs: "dative",
    Akuzatīvs: "accusative",
    Instrumentālis: "instrumental",
    Lokatīvs: "locative",
    Vokatīvs: "vocative",
  },
  Dzimte: GENDER,
  Noteiktība: { Noteiktā: "definite", Nenoteiktā: "indefinite" },
};

/** A participle's kind, by voice and tense, as the table row a Wiktionary table gives. */
const PARTICIPLE: Readonly<Record<string, string>> = {
  "Darāmā Tagadne": "participle active present",
  "Ciešamā Tagadne": "participle passive present",
  "Darāmā Pagātne": "participle active past",
  "Ciešamā Pagātne": "participle passive past",
  // -dams, whose table row is a bare `participle`
  "Nepiemīt Nepiemīt": "participle",
};

type Grams = Readonly<Record<string, string>>;

/**
 * How a word declines or conjugates, from its grammar, as line tags: a
 * noun's declension and a verb's conjugation as wiktextract tags Wiktionary's
 * (`declension-6`, `conjugation-1`), Tēzaurs' other classes in tags of our
 * own (`genitive-only`: `sešstāvu`; `reflexive-declension`: `tikšanās`;
 * `indeclinable-noun`: `kanu`; `irregular-conjugation`: `iet`), and a noun
 * whose lemma is plural (`durvis`) `plural-only`. The language's
 * `featureTags` read them. An adverb without degrees (`ļoti`) is
 * `not-comparable`, wiktextract's tag, which `derivedWords`' `unlessTags` read.
 */
export const classTags = (grams: Grams): ReadonlyArray<string> => {
  const tags: Array<string> = [];
  if (grams.Vārdšķira === "Lietvārds") {
    const declension = grams.Deklinācija ?? "";
    if (/^[1-6]$/.test(declension)) tags.push(`declension-${declension}`);
    else if (declension === "Ģenitīvenis") tags.push("genitive-only");
    else if (declension === "Atgriezenisks") {
      tags.push("reflexive-declension");
    } else if (declension === "Nepiemīt") tags.push("indeclinable-noun");
    if (grams.Leksēmas_pamatformas_īpatnības === "Daudzskaitlis") {
      tags.push("plural-only");
    }
  } else if (grams.Vārdšķira === "Darbības vārds") {
    const conjugation = grams.Konjugācija ?? "";
    if (/^[1-3]$/.test(conjugation)) tags.push(`conjugation-${conjugation}`);
    else if (conjugation === "Nekārtns") tags.push("irregular-conjugation");
  } else if (grams.Vārdšķira === "Apstākļa vārds") {
    if (grams.Pakāpe === "Nepiemīt") tags.push("not-comparable");
  }
  return tags;
};

/** Each class's tags once, shared by the words that have them. */
const classTagSets = new Map<string, ReadonlyArray<string>>();
const sharedClassTags = (grams: Grams): ReadonlyArray<string> => {
  const tags = classTags(grams);
  const key = tags.join(" ");
  const shared = classTagSets.get(key);
  if (shared !== undefined) return shared;
  classTagSets.set(key, tags);
  return tags;
};

/** The dictionary form of a participle: nominative masculine singular, indefinite (`runāts`, `runādams`). */
const isParticipleLemma = (grams: Grams) =>
  grams.Locījums === "Nominatīvs" &&
  grams.Dzimte === "Vīriešu" &&
  grams.Skaitlis === "Vienskaitlis" &&
  grams.Noteiktība !== "Noteiktā" &&
  (grams.Pakāpe ?? "Pamata") !== "Pārākā" &&
  (grams.Pakāpe ?? "Pamata") !== "Vispārākā";

/** A form's wiktextract tags, as a table row's; undefined for a form left out. */
export const formTags = (grams: Grams): ReadonlyArray<string> | undefined => {
  if (grams.Noliegums === "Jā") return undefined;
  if (grams.Pakāpe === "Pārākā" || grams.Pakāpe === "Vispārākā") {
    return undefined;
  }
  if (grams.Izteiksme === "Divdabis") {
    const kind = PARTICIPLE[`${grams.Kārta} ${grams.Laiks}`];
    return kind !== undefined && isParticipleLemma(grams)
      ? kind.split(" ")
      : undefined;
  }
  return Object.entries(grams).flatMap(([name, value]) =>
    (TAGS[name]?.[value] ?? "").split(" ").filter((tag) => tag !== ""),
  );
};

const ORTH = /<orth>([^<]*)<\/orth>/;
/** The id of the dictionary entry a word is of (`tezaurs_2026_3__patikt__2__lexeme_245983`). */
const ENTRY = /<ptr target="([^"]*)__lexeme_/;
const LEMMA = /<orth type="lemma">([^<]*)<\/orth>/;
const GRAM = /<gram type="([^"]*)">([^<]*)<\/gram>/;
const EDITION = /<title>([^<]*)<\/title>/;

/**
 * The text of an element, unescaped, in a string of its own: a regex match
 * is a slice of the line, which is a slice of the file's chunk, and a kept
 * slice keeps the whole chunk.
 */
const textOf = (text: string): string =>
  [
    ...text
      .replaceAll("&lt;", "<")
      .replaceAll("&gt;", ">")
      .replaceAll("&quot;", '"')
      .replaceAll("&apos;", "'")
      .replaceAll("&amp;", "&"),
  ].join("");

/**
 * A reader of the word forms file, fed one line at a time: `line` reads a
 * line, `result` gives the words read.
 */
export const tezaursReader = () => {
  const words = new Map<string, Array<TezaursWord>>();
  // Each tag set once, shared by the rows that have it.
  const tagSets = new Map<string, ReadonlyArray<string>>();
  let edition = "";
  let inEdition = false;
  let lemma: string | undefined;
  let page: string | undefined;
  let word: Record<string, string> = {};
  let rows: Array<WiktextractForm> = [];
  // Negated forms, kept at the entry's end unless `ne` and one of its rows.
  let negated: Array<WiktextractForm> = [];
  // The form being read: an inflected form, or another kind (`derivative`:
  // `runājoši`, an adverb of `runājošs`), which is skipped.
  let form:
    { orth?: string; grams: Record<string, string>; skip: boolean } | undefined;
  // Whether the entry's own grammar is read: what comes before its forms.
  let inForms = false;

  const finishEntry = () => {
    const plain = new Set(rows.map((row) => row.form));
    const kept = negated.filter(
      (row) => !(row.form.startsWith("ne") && plain.has(row.form.slice(2))),
    );
    for (const row of kept) addRow(rows, row.form, row.tags!);
    const pos = POS[word.Vārdšķira ?? ""];
    if (lemma === undefined || pos === undefined || rows.length === 0) return;
    const gender = GENDER[word.Dzimte ?? ""];
    const tags = sharedClassTags(word);
    const entry: TezaursWord = {
      lemma,
      ...(page === undefined ? {} : { page }),
      pos:
        pos === "NOUN" && word.Lietvārda_tips === "Īpašvārds" ? "PROPN" : pos,
      ...(gender === undefined ? {} : { gender }),
      ...(tags.length === 0 ? {} : { tags }),
      forms: rows,
      ...(kept.length === 0 ? {} : { negated: kept.map((row) => row.form) }),
    };
    const list = words.get(lemma);
    if (list === undefined) words.set(lemma, [entry]);
    else list.push(entry);
  };

  const addRow = (
    list: Array<WiktextractForm>,
    orth: string,
    tags: ReadonlyArray<string>,
  ) => {
    const key = tags.join(" ");
    let shared = tagSets.get(key);
    if (shared === undefined) {
      shared = tags;
      tagSets.set(key, shared);
    }
    if (!list.some((row) => row.form === orth && row.tags === shared)) {
      list.push({ form: orth, tags: shared, source: TEZAURS_SOURCE });
    }
  };

  const finishForm = () => {
    if (form === undefined || form.skip || form.orth === undefined) return;
    const isNegated = form.grams.Noliegums === "Jā";
    const tags = formTags(
      isNegated ? { ...form.grams, Noliegums: "Nē" } : form.grams,
    );
    if (tags === undefined) return;
    addRow(isNegated ? negated : rows, form.orth, tags);
  };

  const line = (text: string) => {
    if (text.includes("<entry ")) {
      lemma = undefined;
      page = undefined;
      word = {};
      rows = [];
      negated = [];
      form = undefined;
      inForms = false;
      return;
    }
    if (form !== undefined) {
      if (form.skip) {
        if (text.includes("</form>")) form = undefined;
        return;
      }
      const gram = GRAM.exec(text);
      if (gram !== null) {
        form.grams[gram[1]!] = gram[2]!;
        return;
      }
      const orth = ORTH.exec(text);
      if (orth !== null) {
        form.orth = textOf(orth[1]!);
        return;
      }
      if (text.includes("</form>")) {
        finishForm();
        form = undefined;
      }
      return;
    }
    if (text.includes("<form type=")) {
      form = { grams: {}, skip: !text.includes('type="inflection"') };
      inForms = true;
      return;
    }
    if (text.includes("</entry>")) {
      finishEntry();
      return;
    }
    if (lemma === undefined) {
      const target = ENTRY.exec(text);
      if (target !== null) {
        page = tezaursPageUrl(textOf(target[1]!));
        return;
      }
      const found = LEMMA.exec(text);
      if (found !== null) {
        lemma = textOf(found[1]!);
        return;
      }
    }
    if (!inForms) {
      const gram = GRAM.exec(text);
      if (gram !== null) {
        word[gram[1]!] ??= textOf(gram[2]!);
        return;
      }
    }
    if (edition === "") {
      if (text.includes("<edition>")) inEdition = true;
      else if (inEdition) {
        const title = EDITION.exec(text);
        if (title !== null) edition = textOf(title[1]!);
      }
    }
  };

  const result = (): Tezaurs => ({ edition, words });
  return { line, result };
};

/** Every word of the word forms file in the zip at `path` (`tezaurs_<edition>_wordforms_tei.xml.zip`). */
export const readTezaurs = async (path: string): Promise<Tezaurs> => {
  const reader = tezaursReader();
  const stream = await zipTextStream(path, "_wordforms_tei.xml");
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
  return reader.result();
};

/** The tags of a Wiktionary line's own gender, where every sense has it or its headword says. */
const lineGender = (raw: WiktextractEntry): string | undefined => {
  const senses = raw.senses ?? [];
  for (const gender of ["masculine", "feminine"]) {
    if (
      (raw.tags ?? []).includes(gender) ||
      (senses.length > 0 &&
        senses.every((sense) => (sense.tags ?? []).includes(gender)))
    ) {
      return gender;
    }
  }
  return undefined;
};

/** Every form of Tēzaurs' words other than names, in lower case, once per edition read. */
const commonForms = new WeakMap<Tezaurs, ReadonlySet<string>>();
const commonFormsOf = (tezaurs: Tezaurs): ReadonlySet<string> => {
  const known = commonForms.get(tezaurs);
  if (known !== undefined) return known;
  const forms = new Set<string>();
  for (const words of tezaurs.words.values()) {
    for (const word of words) {
      if (word.pos === "PROPN") continue;
      for (const row of word.forms) forms.add(row.form.toLowerCase());
    }
  }
  commonForms.set(tezaurs, forms);
  return forms;
};

/**
 * How many of Tēzaurs' words other than names have each form or lemma, in
 * lower case, once per edition read: two homonyms (`tikt` "get" and "like")
 * count as two.
 */
const formOwners = new WeakMap<Tezaurs, ReadonlyMap<string, number>>();
const formOwnersOf = (tezaurs: Tezaurs): ReadonlyMap<string, number> => {
  const known = formOwners.get(tezaurs);
  if (known !== undefined) return known;
  const owners = new Map<string, number>();
  for (const words of tezaurs.words.values()) {
    for (const word of words) {
      if (word.pos === "PROPN") continue;
      const own = new Set([
        word.lemma.toLowerCase(),
        ...word.forms.map((row) => row.form.toLowerCase()),
      ]);
      for (const form of own) owners.set(form, (owners.get(form) ?? 0) + 1);
    }
  }
  formOwners.set(tezaurs, owners);
  return owners;
};

/**
 * Whether a name keeps Tēzaurs' row: a name's plural is rare, and a name's
 * form spelled like a common word's is that word in a sentence (`Maijā`,
 * `maijā` "in May"; `Jutās`, `jutās` "felt", which a word spelled from
 * another then doesn't get).
 */
const isNameRow = (tezaurs: Tezaurs, row: WiktextractForm): boolean =>
  !(row.tags ?? []).includes("plural") &&
  !commonFormsOf(tezaurs).has(row.form.toLowerCase());

/**
 * The rows of Tēzaurs' `word` none of the line's `forms` has, which are
 * another spelling of a form it has: tagged as one of its rows, or less (`bij`
 * "was", third person, beside the `table`'s `bija`, third person singular;
 * `esu` beside `esmu`). Not a negated form (`nav`, a word of its own), a
 * vocative (`man` of `mans` is "to me"), nor a form another word has, and
 * a name's only as `isNameRow` keeps them.
 */
const missingRows = (
  tezaurs: Tezaurs,
  forms: ReadonlyArray<WiktextractForm>,
  table: ReadonlyArray<WiktextractForm>,
  word: TezaursWord,
): ReadonlyArray<WiktextractForm> => {
  const owners = formOwnersOf(tezaurs);
  const have = new Set(forms.map((form) => form.form.toLowerCase()));
  const tagSets = table.map((form) => new Set(form.tags ?? []));
  const negated = new Set(word.negated ?? []);
  const added = new Set<string>();
  return word.forms.filter((row) => {
    const key = row.form.toLowerCase();
    const tags = row.tags ?? [];
    if (
      have.has(key) ||
      added.has(key) ||
      key === word.lemma.toLowerCase() ||
      negated.has(row.form) ||
      tags.length === 0 ||
      tags.includes("vocative") ||
      (owners.get(key) ?? 0) > 1 ||
      (word.pos === "PROPN" && !isNameRow(tezaurs, row)) ||
      !tagSets.some((set) => tags.every((tag) => set.has(tag)))
    ) {
      return false;
    }
    added.add(key);
    return true;
  });
};

/**
 * A gloss that names a form of another word, which Wiktionary didn't tag as
 * one: "of that; genitive singular masculine of tas", "accusative/vocative
 * singular of alva".
 */
const FORM_GLOSS =
  /\b(?:nominative|genitive|dative|accusative|instrumental|locative|vocative|singular|plural|masculine|feminine|definite)\b[^;:]* of \S+$/;

/**
 * Whether the line is a form's (`cerot` "present conjunctive of cerēt";
 * "hoping; adverbial participle of cerēt"), no word of its own, though
 * Tēzaurs may have a word spelled so (the rare verb `cerot`; `tā`, the
 * feminine of `tas`, for the line "of that; genitive singular masculine of
 * tas").
 */
const isFormLine = (raw: WiktextractEntry): boolean => {
  const senses = raw.senses ?? [];
  return (
    senses.some(
      (sense) =>
        sense.form_of !== undefined ||
        sense.alt_of !== undefined ||
        (sense.tags ?? []).some(
          (tag) =>
            tag === "form-of" || tag === "alt-of" || tag === "participle",
        ),
    ) ||
    (senses.length > 0 &&
      senses.every((sense) =>
        (sense.glosses ?? []).some((gloss) => FORM_GLOSS.test(gloss)),
      ))
  );
};

/**
 * Tēzaurs' words the line is: its lemma, part of speech, and gender where
 * both say; for a line of Tēzaurs' own dictionary only those of its entry,
 * where there are any (`patikt` "to like" has `patīk`, `patikt` "to move
 * somewhere" `patiek`).
 */
const tezaursWordsOf = (
  tezaurs: Tezaurs,
  raw: WiktextractEntry,
): ReadonlyArray<TezaursWord> => {
  const pos = toUdPos(raw.pos);
  const gender = lineGender(raw);
  const words = (tezaurs.words.get(raw.word) ?? []).filter(
    (word) =>
      word.pos === pos &&
      (gender === undefined ||
        word.gender === undefined ||
        word.gender === gender),
  );
  const own =
    raw.page_url === undefined
      ? []
      : words.filter((word) => word.page === raw.page_url);
  return own.length > 0 ? own : words;
};

/** A tag that says how a word declines or conjugates (`classTags`, Wiktionary's `declension-2`). */
const isClassTag = (tag: string): boolean =>
  tag.startsWith("declension-") ||
  tag.startsWith("conjugation-") ||
  tag === "genitive-only" ||
  tag === "reflexive-declension" ||
  tag === "indeclinable-noun" ||
  tag === "irregular-conjugation";

/**
 * The line with the class Tēzaurs gives its word (`classTags`: `durvis`
 * `declension-6`, `plural-only`), where the line says none (Wiktionary tags
 * the declension on most noun pages, the conjugation on few verb pages), a
 * sense of it isn't a form's, and Tēzaurs' words for it agree. A plural
 * lemma (`plural-only`) is no class: a line gets it beside its own
 * declension too (`durvis`, `declension-6` on Wiktionary).
 */
export const withTezaursClass = (
  tezaurs: Tezaurs,
  raw: WiktextractEntry,
): WiktextractEntry => {
  const own = [
    ...(raw.tags ?? []),
    ...(raw.senses ?? []).flatMap((sense) => sense.tags ?? []),
  ];
  // A line of a word that is also a form (`zināt`, "you know" of `zīt`)
  // is the word's still.
  const senses = raw.senses ?? [];
  if (senses.every((sense) => isFormLine({ ...raw, senses: [sense] }))) {
    return raw;
  }
  const classes = new Set(
    tezaursWordsOf(tezaurs, raw).map((word) => (word.tags ?? []).join(" ")),
  );
  const [only] = classes;
  if (classes.size !== 1 || only === undefined || only === "") return raw;
  const added = only
    .split(" ")
    .filter((tag) =>
      tag === "plural-only" ? !own.includes(tag) : !own.some(isClassTag),
    );
  return added.length === 0
    ? raw
    : { ...raw, tags: [...(raw.tags ?? []), ...added] };
};

/**
 * The line with Tēzaurs' forms as its table, when it has none of its own
 * (a Latvian verb page without a conjugation, a diminutive's page), or with
 * the forms its table leaves out (`missingRows`, a word of Tēzaurs' alone
 * with its part of speech), when it is no
 * form of another word, is no word the grammar file lists (`grammar`, its
 * lines' words and other spellings: `frakcija` NOUN, whose line has its
 * forms), and
 * Tēzaurs has the word with its part of speech (and gender, where both say):
 * every such word's forms (`tezaursWordsOf`), once each, a name's in the
 * singular only and none a common word has too.
 */
export const withTezaursForms = (
  tezaurs: Tezaurs,
  raw: WiktextractEntry,
  grammar: ReadonlySet<string> = new Set(),
): WiktextractEntry => {
  const table = (raw.forms ?? []).filter(
    (form) =>
      form.source !== undefined &&
      !(form.tags ?? []).includes("table-tags") &&
      !(form.tags ?? []).includes("inflection-template"),
  );
  const hasTable = table.length > 0;
  if (isFormLine(raw) || grammar.has(raw.word)) return raw;
  const pos = toUdPos(raw.pos);
  const words = tezaursWordsOf(tezaurs, raw);
  if (hasTable) {
    const [word, ...others] = words;
    if (word === undefined || others.length > 0) return raw;
    const rows = missingRows(tezaurs, raw.forms ?? [], table, word);
    return rows.length === 0
      ? raw
      : { ...raw, forms: [...(raw.forms ?? []), ...rows] };
  }
  if (words.length === 0) return raw;
  const seen = new Set<string>();
  const rows = words
    .flatMap((word) => word.forms)
    .filter((row) => pos !== "PROPN" || isNameRow(tezaurs, row))
    .filter((row) => {
      const key = `${row.form}\t${(row.tags ?? []).join(" ")}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  return { ...raw, forms: [...(raw.forms ?? []), ...rows] };
};

/**
 * The line with the forms of its other spellings and derived words
 * (`alternative` headword rows: `dzejniece` of `dzejnieks`, `noziedzīgi` of
 * `noziedzīgs`) as table rows too, which Tēzaurs' dictionary lists in its
 * entry (`tezaursDictionary.ts`), so `dzejnieces` finds `dzejnieks`. Names'
 * forms only for a name.
 */
export const withVariantForms = (
  tezaurs: Tezaurs,
  raw: WiktextractEntry,
): WiktextractEntry => {
  const variants = (raw.forms ?? []).filter(
    (form) =>
      form.source === undefined && (form.tags ?? []).includes("alternative"),
  );
  if (variants.length === 0) return raw;
  const name = toUdPos(raw.pos) === "PROPN";
  const seen = new Set(
    (raw.forms ?? []).map(
      (row) => `${row.form}\t${(row.tags ?? []).join(" ")}`,
    ),
  );
  const rows = variants.flatMap((variant) =>
    (tezaurs.words.get(variant.form) ?? [])
      .filter((word) => (word.pos === "PROPN") === name)
      .flatMap((word) => word.forms)
      .filter((row) => {
        const key = `${row.form}\t${(row.tags ?? []).join(" ")}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      }),
  );
  return rows.length === 0
    ? raw
    : { ...raw, forms: [...(raw.forms ?? []), ...rows] };
};
