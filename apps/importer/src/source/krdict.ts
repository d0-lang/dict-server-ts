import { lookupKey } from "@dict/core/lookupKey";
import { toUdPos } from "../transform/pos.ts";
import type { ImportEntry } from "../transform/types.ts";
import type { SupplementEntry } from "./supplement.ts";
import { zipFiles } from "./zip.ts";

/**
 * The National Institute of Korean Language's Basic Korean Dictionary
 * (한국어기초사전, https://krdict.korean.go.kr/), text under CC BY-SA 2.0 KR: a
 * learner's dictionary that fills Wiktionary's gaps for Korean
 * (`supplements`), with English for every sense, idioms, proverbs and
 * grammar expressions. Its download is a zip of JSON files in LMF's shape;
 * this reader keeps the English and leaves out the recordings and pictures,
 * which are under terms of their own.
 */

export type KrdictSense = {
  /** The English equivalent (`edge; verge`), or for an ending its romanization (`-neunde`). */
  readonly en?: string;
  /** The English definition (`The perimeter or outer limits of a place or a thing.`). */
  readonly definition?: string;
};

export type KrdictEntry = {
  /** Its number on the site (`ParaWordNo`), for its page. */
  readonly id: string;
  /** As KRDict writes it: `-는데`, `가`, `미역국(을) 먹다`, `덜미를 잡다[쥐다]`. */
  readonly written: string;
  /** Other spellings (`셰스` of `체스`). */
  readonly variants: ReadonlyArray<string>;
  /** `단어` (word), `관용구` (idiom), `속담` (proverb), `구` (phrase), `문법‧표현` (grammar expression). */
  readonly unit: string;
  /** Its part of speech in Korean (`명사`), none for an idiom or proverb; `품사 없음` (none) for a contraction (`그러면서`, `고졸`) or a stem. */
  readonly pos?: string;
  /** A counter (`의존 명사` in `개념 > 세는 말`: 개, 명, 번). */
  readonly counter: boolean;
  readonly senses: ReadonlyArray<KrdictSense>;
};

type Node = Readonly<Record<string, unknown>>;

const list = (value: unknown): ReadonlyArray<Node> =>
  value === undefined || value === null
    ? []
    : ((Array.isArray(value) ? value : [value]) as ReadonlyArray<Node>);

/** A node's `feat` list as attribute -> value. */
const feats = (node: unknown): Readonly<Record<string, string>> => {
  const out: Record<string, string> = {};
  for (const feat of list((node as Node | undefined)?.feat)) {
    if (typeof feat.att === "string" && typeof feat.val === "string") {
      out[feat.att] = feat.val;
    }
  }
  return out;
};

const ENGLISH = "영어";

/**
 * What KRDict writes for a sense with no English word, which its definition
 * then explains, or (once) for a definition it has none of.
 */
const NO_EQUIVALENT = /^\(?no equivalent expression\)?$/i;

/** English text, cleaned (`clean`); none for KRDict's placeholder. */
const englishText = (text: string | undefined): string | undefined => {
  const out = clean(text);
  return out !== undefined && NO_EQUIVALENT.test(out) ? undefined : out;
};

/** The entries of one of the download's JSON files, and its date (`2026-11-19`). */
export const readKrdictJson = (
  json: unknown,
): {
  readonly entries: ReadonlyArray<KrdictEntry>;
  readonly created?: string;
} => {
  const resource = (json as Node | undefined)?.LexicalResource as
    Node | undefined;
  const lexicon = resource?.Lexicon as Node | undefined;
  if (lexicon === undefined) return { entries: [] };
  const date = /^(\d{4})\/(\d{2})\/(\d{2})/.exec(
    feats(resource?.GlobalInformation).creationDate ?? "",
  );
  const entries = list(lexicon.LexicalEntry).flatMap(
    (entry): Array<KrdictEntry> => {
      const own = feats(entry);
      const lemma = Object.assign(
        {},
        ...list(entry.Lemma).map(feats),
      ) as Record<string, string | undefined>;
      const written = lemma.writtenForm;
      if (typeof entry.val !== "string" || written === undefined) return [];
      const senses = list(entry.Sense).flatMap((sense) => {
        const english = list(sense.Equivalent)
          .map(feats)
          .find((equivalent) => equivalent.language === ENGLISH);
        const en = englishText(english?.lemma);
        const definition = englishText(english?.definition);
        return en === undefined && definition === undefined
          ? []
          : [
              {
                ...(en === undefined ? {} : { en }),
                ...(definition === undefined ? {} : { definition }),
              },
            ];
      });
      return [
        {
          id: entry.val,
          written,
          variants: (lemma.variant ?? "")
            .split(",")
            .map((v) => v.trim())
            .filter((v) => v !== ""),
          unit: own.lexicalUnit ?? "단어",
          ...(own.partOfSpeech === undefined ? {} : { pos: own.partOfSpeech }),
          counter:
            own.partOfSpeech === "의존 명사" &&
            (own.semanticCategory ?? "").includes("세는 말"),
          senses,
        },
      ];
    },
  );
  return {
    entries,
    ...(date === null ? {} : { created: `${date[1]}-${date[2]}-${date[3]}` }),
  };
};

/** The entries of the download (a zip of JSON files, in their numbered order), and its date. */
export const readKrdictZip = (
  zip: Uint8Array,
): {
  readonly entries: ReadonlyArray<KrdictEntry>;
  readonly created?: string;
} => {
  const text = new TextDecoder();
  const files = zipFiles(zip)
    .filter((file) => file.name.endsWith(".json"))
    .toSorted((a, b) => parseInt(a.name, 10) - parseInt(b.name, 10));
  const entries: Array<KrdictEntry> = [];
  let created: string | undefined;
  for (const file of files) {
    const read = readKrdictJson(JSON.parse(text.decode(file.bytes())));
    entries.push(...read.entries);
    created ??= read.created;
  }
  return { entries, ...(created === undefined ? {} : { created }) };
};

const ENTITIES: Readonly<Record<string, string>> = {
  quot: '"',
  apos: "'",
  amp: "&",
  lt: "<",
  gt: ">",
};

/** Text with HTML entities read and spaces collapsed; none if empty. */
const clean = (text: string | undefined): string | undefined => {
  if (text === undefined) return undefined;
  const out = text
    .replace(/&(#\d+|\w+);/g, (whole, name: string) =>
      name.startsWith("#")
        ? String.fromCodePoint(Number(name.slice(1)))
        : (ENTITIES[name] ?? whole),
    )
    .replace(/\s+/g, " ")
    .trim();
  return out === "" ? undefined : out;
};

/** The page that credits an entry, on the English site, where its recordings are. */
export const krdictPage = (id: string): string =>
  `https://krdict.korean.go.kr/eng/dicSearch/SearchView?ParaWordNo=${id}&nation=eng&nationCode=6`;

const POS: Readonly<Record<string, string>> = {
  명사: "noun",
  "의존 명사": "noun",
  대명사: "pron",
  수사: "num",
  동사: "verb",
  "보조 동사": "verb",
  형용사: "adj",
  "보조 형용사": "adj",
  부사: "adv",
  관형사: "det",
  감탄사: "intj",
  조사: "particle",
  어미: "suffix",
};

/**
 * Its part of speech as wiktextract names it, so the server's rules for
 * those apply: Wiktionary files an ending or a construction after one as a
 * suffix (`-는데`, `-을 것 같다`), a particle as a particle (`-에서`), an
 * idiom that ends in a verb as a verb (`마음에 들다`). None for what the
 * reader leaves out: a prefix (`가-`, which Wiktionary writes `가` and a
 * click finds as its own syllable), and the stems KRDict lists apart
 * (`가까우-`, no part of speech, no English). A word KRDict gives no part of
 * speech (`품사 없음`) is a contraction as Wiktionary files one (`그러면서`
 * for `그리하면서`, `걔` for `그 아이`), or a noun if it shortens one
 * (`고졸` "high school graduation", which KRDict quotes in English) or is
 * written in two (`웨딩 숍`).
 */
const sourcePosOf = (entry: KrdictEntry): string | undefined => {
  switch (entry.unit) {
    case "관용구":
      return /다$/.test(entry.written.replace(/[\])]+$/, ""))
        ? "verb"
        : "phrase";
    case "속담":
      return "proverb";
    case "구":
      return "noun";
    case "문법‧표현":
      return entry.written.startsWith("-") ? "suffix" : "particle";
  }
  if (entry.counter) return "counter";
  if (entry.pos === "접사") {
    return entry.written.startsWith("-") ? "suffix" : undefined;
  }
  if (entry.pos === "품사 없음") {
    if (entry.written.endsWith("-")) return undefined;
    const definition = entry.senses[0]?.definition ?? "";
    return entry.written.includes(" ") || /^\S+ \S+ \S+ for "/.test(definition)
      ? "noun"
      : "contraction";
  }
  return entry.pos === undefined ? undefined : POS[entry.pos];
};

/** Most spellings one written form expands to. */
const MAX_SPELLINGS = 32;

const HANGUL_RUN = /[가-힣]+$/;

/**
 * The spellings KRDict's written form stands for, the fullest first: `(을)`
 * may be left out (`미역국(을) 먹다`: `미역국을 먹다`, `미역국 먹다`), `[쥐다]` or `[덜컹/철렁]`
 * may replace the Hangul just before it (`덜미를 잡다[쥐다]`: `덜미를 잡다`,
 * `덜미를 쥐다`), and so may what follows a bare slash (`거리에/로 나앉다`:
 * `거리에 나앉다`, `거리로 나앉다`). Hanja in parentheses (`삼추(三秋)`) and a
 * final full stop are dropped.
 */
export const krdictSpellings = (written: string): ReadonlyArray<string> => {
  const plain = written
    .replace(/\([^)가-힣]*\)/g, "")
    .replace(/\.$/, "")
    .trim();
  const out: Array<string> = [];
  const expand = (text: string) => {
    if (out.length >= MAX_SPELLINGS) return;
    const at = text.search(/[([/]/);
    if (at < 0) {
      const spelling = text.replace(/\s+/g, " ").trim();
      if (spelling !== "" && !out.includes(spelling)) out.push(spelling);
      return;
    }
    const before = text.slice(0, at);
    const mark = text[at]!;
    if (mark === "/") {
      // `거리에/로`: what follows replaces as much of what precedes.
      const rest = text.slice(at + 1);
      const alt = /^[가-힣]+/.exec(rest)?.[0] ?? "";
      const run = HANGUL_RUN.exec(before)?.[0] ?? "";
      expand(before + rest.slice(alt.length));
      if (alt !== "" && run.length >= alt.length) {
        expand(before.slice(0, before.length - alt.length) + rest);
      }
      return;
    }
    const close = text.indexOf(mark === "(" ? ")" : "]", at);
    if (close < 0) {
      expand(before + text.slice(at + 1));
      return;
    }
    const inner = text.slice(at + 1, close).split("/");
    const rest = text.slice(close + 1);
    if (mark === "(") {
      for (const alt of inner) expand(before + alt + rest);
      expand(before + rest);
      return;
    }
    const run = HANGUL_RUN.exec(before)?.[0] ?? "";
    expand(before + rest);
    for (const alt of inner) {
      expand(before.slice(0, before.length - run.length) + alt + rest);
    }
  };
  expand(plain);
  return out;
};

const INITIALS = [
  "g",
  "kk",
  "n",
  "d",
  "tt",
  "r",
  "m",
  "b",
  "pp",
  "s",
  "ss",
  "",
  "j",
  "jj",
  "ch",
  "k",
  "t",
  "p",
  "h",
];
const VOWELS = [
  "a",
  "ae",
  "ya",
  "yae",
  "eo",
  "e",
  "yeo",
  "ye",
  "o",
  "wa",
  "wae",
  "oe",
  "yo",
  "u",
  "wo",
  "we",
  "wi",
  "yu",
  "eu",
  "ui",
  "i",
];
const FINALS = [
  "",
  "k",
  "k",
  "k",
  "n",
  "n",
  "n",
  "t",
  "l",
  "k",
  "m",
  "l",
  "l",
  "l",
  "p",
  "l",
  "m",
  "p",
  "p",
  "t",
  "t",
  "ng",
  "t",
  "t",
  "k",
  "t",
  "p",
  "t",
];

/** Hangul in the Revised Romanization, syllable by syllable (`전세` -> `jeonse`), no sound changes. */
const romanize = (hangul: string): string =>
  [...hangul]
    .map((ch) => {
      const code = ch.codePointAt(0)! - 0xac00;
      if (code < 0 || code > 11171) return "";
      return (
        INITIALS[Math.floor(code / 588)]! +
        VOWELS[Math.floor((code % 588) / 28)]! +
        FINALS[code % 28]!
      );
    })
    .join("");

/** Letters only, with the sounds the romanization writes either way (`g`/`k`, `l`/`r`) as one. */
const sounds = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^a-z]/g, "")
    .replace(/k/g, "g")
    .replace(/t/g, "d")
    .replace(/p/g, "b")
    .replace(/l/g, "r");

const distance = (a: string, b: string): number => {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next.push(
        Math.min(
          row[j]! + 1,
          next[j - 1]! + 1,
          row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1),
        ),
      );
    }
    row = next;
  }
  return row[b.length]!;
};

/**
 * Whether an English equivalent is only the word in Latin letters (`jeonse`
 * for `전세`, `madang` for the pansori `마당`): such a word has no English
 * one, and its definition says what it is.
 */
export const romanizes = (en: string, word: string): boolean => {
  const first = sounds(en.split(/[;,]/)[0]!);
  const own = sounds(romanize(word));
  if (first === "" || own === "") return false;
  return distance(first, own) <= Math.max(1, Math.floor(own.length / 4));
};

const withoutStop = (text: string) => text.replace(/\.$/, "");

/** What the definitions of grammar words say first, for the popover. */
const PLAINER: ReadonlyArray<readonly [RegExp, string]> = [
  [
    /^An? (?:bound )?noun that serves as a unit for counting (?:the number of )?/i,
    "counter for ",
  ],
  [
    /^An? (?:bound )?noun that serves as a unit (for|of|indicating|to)\b/i,
    "unit $1",
  ],
  [
    /\b(act|action|state|statement|word|verb|adjective)s? mentioned in the (?:preceding|present) (?:statement|word)\b/gi,
    "$1 before it",
  ],
  [/\bthe preceding (statement|word|noun)\b/gi, "the $1 before it"],
];

/** A definition of the kind `An expression used to indicate that …`, with its verb. */
const USED_TO =
  /^(?:An?|The) (?:[a-z-]+ )*?(?:expression|particle|ending|suffix|prefix|pronoun|noun|verb|adjective|determiner)s? (?:that is )?used (?:to ([a-z]+)|when|for|as|in)\b/i;

/**
 * A grammar word's definition without what a reader sees already: `An
 * expression used to indicate that the statement is a guess.` is `indicates
 * that the statement is a guess`, `A bound noun that serves as a unit for
 * counting the number of years.` is `counter for years`.
 */
export const plainDefinition = (definition: string): string => {
  const text = PLAINER.reduce(
    (said, [pattern, plain]) => said.replace(pattern, plain),
    definition,
  );
  const found = USED_TO.exec(text);
  if (found === null) return text;
  const verb = found[1];
  if (verb === undefined) return text.slice(text.search(/\bused\b/));
  const third = /(?:s|sh|ch|x)$/.test(verb)
    ? `${verb}es`
    : /[^aeiou]y$/.test(verb)
      ? `${verb.slice(0, -1)}ies`
      : `${verb}s`;
  return third + text.slice(found[0].length);
};

/** A definition that only says what a word shortens (`An abbreviated word for "college graduation."`). */
const SHORTENED = /^(an abbreviated|a shortened|a contraction)\b/i;

/**
 * A sense as the popover shows it. A word's English equivalent (`edge;
 * verge`), with its definition when the equivalent only spells the word
 * (`jeonse (A housing lease …)`). An ending, particle, suffix or grammar
 * expression is romanized in KRDict (`-neunde`): its definition (`A
 * connective ending used to …`). An idiom or proverb is its meaning, with
 * the words' own sense after it (`To fail an exam (literally "eat
 * miyeokguk, seaweed soup")`).
 */
export const krdictGloss = (
  entry: KrdictEntry,
  sourcePos: string,
  sense: KrdictSense,
): string | undefined => {
  const { en, definition } = sense;
  if (entry.unit === "관용구" || entry.unit === "속담") {
    if (definition === undefined) return en;
    return en === undefined || en === definition
      ? definition
      : `${withoutStop(definition)} (literally "${withoutStop(en)}")`;
  }
  if (
    entry.unit === "문법‧표현" ||
    sourcePos === "suffix" ||
    sourcePos === "particle"
  ) {
    return definition === undefined ? en : plainDefinition(definition);
  }
  if (en === undefined) return definition;
  if (definition === undefined || !romanizes(en, entry.written)) return en;
  // A contraction's romanization says nothing its definition does not
  // (`An abbreviated word for '그 아이' (that child).`).
  if (sourcePos === "contraction" || SHORTENED.test(definition)) {
    return definition;
  }
  // Nor does a grammar word's (`hada (An auxiliary verb used to …)`).
  const plain = plainDefinition(definition);
  return plain === definition
    ? `${en} (${withoutStop(definition)})`
    : withoutStop(plain);
};

/**
 * What an entry adds where Wiktionary has none of its spellings: one entry,
 * its headword the first spelling of KRDict's written form (`미역국을 먹다`
 * for `미역국(을) 먹다`; a particle with Wiktionary's hyphen, `-에서`), its
 * other spellings as forms (a noun written in two also as one: `가정교사`
 * for `가정 교사`), its senses' English, credited to its page; apart from
 * Wiktionary's entries for good (`apart`), and kept out only by a
 * Wiktionary headword or a form of its own part of speech (`pos`). A grammar expression that starts with a particle (`에 대한`) is
 * also found with a hyphen (`-에 대한`). None for an entry without English or
 * a part of speech the reader leaves out (`sourcePosOf`).
 */
export const krdictSupplement = (
  entry: KrdictEntry,
  etymology = 0,
): SupplementEntry | undefined => {
  const sourcePos = sourcePosOf(entry);
  if (sourcePos === undefined) return undefined;
  const glosses = [
    ...new Set(
      entry.senses.flatMap(
        (sense) => krdictGloss(entry, sourcePos, sense) ?? [],
      ),
    ),
  ];
  if (glosses.length === 0) return undefined;
  const hyphen = (text: string) => (text.startsWith("-") ? text : `-${text}`);
  const particle = entry.unit === "단어" && sourcePos === "particle";
  const spellings = [entry.written, ...entry.variants].flatMap(krdictSpellings);
  const written = spellings[0] ?? entry.written;
  const lemma = particle ? hyphen(written) : written;
  // A noun written in two (`가정 교사`) is often written as one, as
  // Wiktionary writes it (`가정교사`).
  const closed =
    sourcePos === "noun"
      ? spellings.filter((s) => s.includes(" ")).map((s) => s.replace(/ /g, ""))
      : [];
  const keys = [
    ...new Set(
      (particle
        ? spellings.map(hyphen)
        : entry.unit === "문법‧표현"
          ? [...spellings, ...spellings.map(hyphen)]
          : [...spellings, ...closed]
      ).map(lookupKey),
    ),
  ];
  const own: ImportEntry = {
    lemma,
    page: krdictPage(entry.id),
    pos: toUdPos(sourcePos),
    sourcePos,
    etymology,
    senses: glosses.map((gloss) => ({ glosses: [gloss], see: [] })),
    pronunciations: [],
    forms: keys.filter((key) => key !== lookupKey(lemma)),
    derived: [],
    verbalNouns: [],
  };
  return {
    spellings: keys,
    stems: [],
    entries: [own],
    apart: true,
    pos: own.pos,
  };
};

/**
 * What the entries add (`krdictSupplement`), homonyms (`이` "tooth", `이`
 * "louse") apart: each its own etymology, by its order in the file.
 */
export const krdictSupplements = (
  entries: ReadonlyArray<KrdictEntry>,
): ReadonlyArray<SupplementEntry> => {
  const seen = new Map<string, number>();
  return entries.flatMap((entry) => {
    const sourcePos = sourcePosOf(entry);
    const key = `${entry.written}\u0000${sourcePos}`;
    const etymology = seen.get(key) ?? 0;
    const item = krdictSupplement(entry, etymology);
    if (item === undefined) return [];
    seen.set(key, etymology + 1);
    return [item];
  });
};
