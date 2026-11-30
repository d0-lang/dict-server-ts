import { formatFeatures, type Features } from "@dict/core/features";
import { hiragana, isKana } from "@dict/core/kana";
import { lookupKey } from "@dict/core/lookupKey";
import type { UdPos } from "@dict/core/schema";
import { toUdPos } from "../transform/pos.ts";
import type { ImportEntry } from "../transform/transform.ts";

/**
 * EDRDG's JMdict (https://www.edrdg.org/jmdict/j_jmdict.html), English
 * glosses only (`JMdict_e`), CC BY-SA 4.0: a Japanese dictionary that fills
 * Wiktionary's gaps (`supplements`). The file is XML with one element per
 * line, and keeps its tags as entity references (`<pos>&adv;</pos>`), which
 * this reader keeps as codes (`adv`) without reading the DTD.
 */

export type JmdictKanji = {
  readonly text: string;
  /** `ke_inf` codes: `iK` irregular, `oK` out of date, `rK` rare, `sK` search-only. */
  readonly info: ReadonlyArray<string>;
};

export type JmdictReading = {
  readonly text: string;
  /** `re_nokanji`: a kana word of its own, no reading of the kanji. */
  readonly noKanji: boolean;
  /** `re_restr`: the kanji spellings it reads, when only some. */
  readonly restr: ReadonlyArray<string>;
  readonly info: ReadonlyArray<string>;
};

export type JmdictSense = {
  /** Part-of-speech codes; a sense without any has its previous sense's. */
  readonly pos: ReadonlyArray<string>;
  readonly misc: ReadonlyArray<string>;
  readonly glosses: ReadonlyArray<string>;
};

export type JmdictEntry = {
  readonly seq: string;
  readonly kanji: ReadonlyArray<JmdictKanji>;
  readonly readings: ReadonlyArray<JmdictReading>;
  readonly senses: ReadonlyArray<JmdictSense>;
};

const unescape = (text: string): string =>
  text
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&amp;", "&");

/** `&adv;` -> `adv`; plain text unescaped. */
const code = (text: string): string => /^&([\w-]+);$/.exec(text)?.[1] ?? text;

const ELEMENT = /^<(\w+)(?:\s[^>]*)?>(.*)<\/\1>$/;

/**
 * A line reader: feed it the file's lines in order, and it returns each
 * entry at its closing tag.
 */
export const makeJmdictReader = () => {
  let seq = "";
  let kanji: Array<JmdictKanji> = [];
  let readings: Array<JmdictReading> = [];
  let senses: Array<JmdictSense> = [];
  let k: { text: string; info: Array<string> } | undefined;
  let r:
    | {
        text: string;
        noKanji: boolean;
        restr: Array<string>;
        info: Array<string>;
      }
    | undefined;
  let s:
    | { pos: Array<string>; misc: Array<string>; glosses: Array<string> }
    | undefined;
  let lastPos: ReadonlyArray<string> = [];

  return (raw: string): JmdictEntry | undefined => {
    const line = raw.trim();
    switch (line) {
      case "<entry>":
        seq = "";
        kanji = [];
        readings = [];
        senses = [];
        lastPos = [];
        return undefined;
      case "<k_ele>":
        k = { text: "", info: [] };
        return undefined;
      case "</k_ele>":
        if (k !== undefined && k.text !== "") kanji.push(k);
        k = undefined;
        return undefined;
      case "<r_ele>":
        r = { text: "", noKanji: false, restr: [], info: [] };
        return undefined;
      case "</r_ele>":
        if (r !== undefined && r.text !== "") readings.push(r);
        r = undefined;
        return undefined;
      case "<re_nokanji/>":
        if (r !== undefined) r.noKanji = true;
        return undefined;
      case "<sense>":
        s = { pos: [], misc: [], glosses: [] };
        return undefined;
      case "</sense>":
        if (s !== undefined) {
          if (s.pos.length === 0) s.pos = [...lastPos];
          lastPos = s.pos;
          senses.push(s);
        }
        s = undefined;
        return undefined;
      case "</entry>":
        return { seq, kanji, readings, senses };
    }
    const element = ELEMENT.exec(line);
    if (element === null) return undefined;
    const [, tag, body = ""] = element;
    const text = unescape(body);
    switch (tag) {
      case "ent_seq":
        seq = text;
        break;
      case "keb":
        if (k !== undefined) k.text = text;
        break;
      case "ke_inf":
        k?.info.push(code(body));
        break;
      case "reb":
        if (r !== undefined) r.text = text;
        break;
      case "re_restr":
        r?.restr.push(text);
        break;
      case "re_inf":
        r?.info.push(code(body));
        break;
      case "pos":
        s?.pos.push(code(body));
        break;
      case "misc":
        s?.misc.push(code(body));
        break;
      case "gloss":
        if (text !== "") s?.glosses.push(text);
        break;
    }
    return undefined;
  };
};

/** The page that credits an entry, by its sequence number. */
export const jmdictPage = (seq: string): string =>
  `https://www.edrdg.org/jmwsgi/entr.py?svc=jmdict&q=${seq}`;

/**
 * JMdict part-of-speech codes as wiktextract names them, so the importer's
 * and the server's rules for those apply (`counter`, `suffix`, `phrase`).
 * Codes not here (`vs`, which a noun takes, `vt`/`vi`, `adj-no`) give no
 * part of speech of their own.
 */
const POS: ReadonlyArray<readonly [RegExp, string]> = [
  [/^n-pr$/, "name"],
  [/^n-pref$/, "prefix"],
  [/^n-suf$/, "suffix"],
  [/^n(-adv|-t)?$/, "noun"],
  [/^(v1|v1-s|v5.*|vk|vz|vs-[is]|vs-c|v2.*|v4.*|vn|vr)$/, "verb"],
  [/^adj-(i|ix|na|t|f|ku|shiku|nari)$/, "adj"],
  [/^adj-pn$/, "adnominal"],
  [/^adv(-to)?$/, "adv"],
  [/^int$/, "intj"],
  [/^prt$/, "particle"],
  [/^conj$/, "conj"],
  [/^pn$/, "pron"],
  [/^num$/, "num"],
  [/^ctr$/, "counter"],
  [/^pref$/, "prefix"],
  [/^(suf|aux|aux-v|aux-adj|cop)$/, "suffix"],
  [/^exp$/, "phrase"],
];

const sourcePosOf = (codes: ReadonlyArray<string>): string | undefined => {
  for (const [pattern, name] of POS) {
    if (codes.some((c) => pattern.test(c))) return name;
  }
  // `adj-no` alone (`ちょっと`'s neighbours): a noun that takes の.
  return codes.includes("adj-no") ? "noun" : undefined;
};

const featuresOf = (
  sourcePos: string,
  codes: ReadonlyArray<string>,
): string | undefined => {
  const features: Features = {};
  if (sourcePos === "verb") {
    const verbClass = codes.some((c) => c.startsWith("v5"))
      ? "Godan"
      : codes.some((c) => c === "v1" || c === "v1-s")
        ? "Ichidan"
        : codes.includes("vk")
          ? "Irreg"
          : undefined;
    if (verbClass !== undefined) features.VerbClass = [verbClass];
    const subcat = [
      ...(codes.includes("vt") ? ["Tran"] : []),
      ...(codes.includes("vi") ? ["Intr"] : []),
    ];
    if (subcat.length > 0) features.Subcat = subcat;
  }
  if (sourcePos === "adj" && codes.includes("adj-na")) {
    features.AdjClass = ["Na"];
  }
  return formatFeatures(features);
};

/** Senses out of use: the importer keeps none for a language with an analyzer. */
const OUT_OF_USE = new Set(["arch", "obs"]);

/** Spellings only for search, or written wrongly: found, never the headword. */
const ODD_SPELLING = new Set(["sK", "iK", "oK", "rK", "ik", "ok", "sk", "rk"]);

/**
 * Parts of speech a kana word of JMdict's is left out with: particles strung
 * together (`これは`, `にも`, `ですけど`, `ってのは`), which would answer a
 * click on a plain particle. The grammar file has the constructions a reader
 * needs (`にしては`).
 */
const KANA_FUNCTION = new Set([
  "phrase",
  "conj",
  "particle",
  "suffix",
  "pron",
  "adnominal",
  "unc",
]);

/**
 * Particles that, before or after a word, make no new word of it (`ここに`,
 * `何を`, `ゼロから`, `となる`, `のように`), longest first.
 */
const PARTICLES = [
  "から",
  "まで",
  "より",
  "って",
  "だけ",
  "しか",
  "こそ",
  "でも",
  "では",
  "には",
  "とは",
  ..."はがをにでともへかやよねなぞさの",
];

/** What an entry adds, if Wiktionary has none of its `spellings`. */
export type SupplementEntry = {
  /** `lookupKey`s that, if any is a Wiktionary form, mean it has the word. */
  readonly spellings: ReadonlyArray<string>;
  /**
   * Its spellings and readings without a first or last particle: if
   * Wiktionary has any, the entry is that word and the particle, and is left
   * out.
   */
  readonly stems: ReadonlyArray<string>;
  /** One per part of speech, the headword's other spellings as `forms`. */
  readonly entries: ReadonlyArray<ImportEntry>;
};

/**
 * An entry as the importer writes it: headword the first plain kanji
 * spelling (or the first reading, for a kana word), its reading, and its
 * senses grouped by part of speech, out-of-use senses left out.
 *
 * A kanji word is found by its kanji spellings only, not its readings: the
 * analyzer gives a word written in kana its kanji lemma (`めっぽう`, `滅法`),
 * and a reading as a spelling would answer kana it isn't (`ここに` as `個々に`
 * "individually", `クッソ` as `苦蘇`, a plant).
 */
export const toSupplement = (
  entry: JmdictEntry,
): SupplementEntry | undefined => {
  const plain = entry.kanji.filter(
    (k) => !k.info.some((i) => ODD_SPELLING.has(i)),
  );
  const head = plain[0]?.text ?? entry.kanji[0]?.text;
  const readings = entry.readings.filter(
    (r) => !r.info.some((i) => ODD_SPELLING.has(i)),
  );
  const lemma = head ?? readings[0]?.text ?? entry.readings[0]?.text;
  if (lemma === undefined) return undefined;
  const reading =
    head === undefined
      ? undefined
      : readings.find(
          (r) => !r.noKanji && (r.restr.length === 0 || r.restr.includes(head)),
        )?.text;

  // Written in kana as a rule (`uk` on every sense): `此れは` is `これは`.
  const kanaWord =
    head === undefined ||
    entry.senses.every((sense) => sense.misc.includes("uk"));
  const groups = new Map<
    string,
    { codes: Set<string>; glosses: Array<string> }
  >();
  for (const sense of entry.senses) {
    if (sense.misc.some((m) => OUT_OF_USE.has(m))) continue;
    if (sense.glosses.length === 0) continue;
    const sourcePos = sourcePosOf(sense.pos) ?? "unc";
    // An expression too (`物がある`, `exp` and `v5r`), whatever else it is.
    if (
      kanaWord &&
      (KANA_FUNCTION.has(sourcePos) || sense.pos.includes("exp"))
    ) {
      continue;
    }
    const group = groups.get(sourcePos) ?? { codes: new Set(), glosses: [] };
    for (const c of sense.pos) group.codes.add(c);
    group.glosses.push(sense.glosses.join("; "));
    groups.set(sourcePos, group);
  }
  if (groups.size === 0) return undefined;

  const key = lookupKey(lemma);
  const otherSpellings = [
    ...new Set(
      (head === undefined ? entry.readings : entry.kanji)
        .map((spelling) => lookupKey(spelling.text))
        .filter((form) => form !== key),
    ),
  ];
  const page = jmdictPage(entry.seq);
  const entries = [...groups].map(
    ([sourcePos, { codes, glosses }]): ImportEntry => {
      const pos: UdPos = sourcePos === "unc" ? "X" : toUdPos(sourcePos);
      const features = featuresOf(sourcePos, [...codes]);
      return {
        lemma,
        page,
        pos,
        sourcePos,
        etymology: 0,
        senses: glosses.map((gloss) => ({ glosses: [gloss], see: [] })),
        pronunciations:
          reading === undefined ? [] : [{ kind: "reading", value: reading }],
        forms: otherSpellings,
        derived: [],
        verbalNouns: [],
        ...(features === undefined ? {} : { features }),
        settledFeatures: true,
      };
    },
  );
  const stems = [
    ...new Set(
      [lemma, ...entry.readings.map((r) => r.text)].flatMap((text) =>
        PARTICLES.flatMap((particle) =>
          text.length <= particle.length
            ? []
            : [
                ...(text.endsWith(particle)
                  ? [text.slice(0, -particle.length)]
                  : []),
                ...(text.startsWith(particle)
                  ? [text.slice(particle.length)]
                  : []),
              ],
        ).map(lookupKey),
      ),
    ),
  ];
  // A kana spelling is found in either kana (`スイカ` is Wiktionary's
  // `すいか`, 西瓜): a word in the other is the same word.
  const spellings = [key, ...otherSpellings];
  return {
    spellings: [
      ...new Set([
        ...spellings,
        ...spellings.filter(isKana).map((text) => hiragana(text)),
      ]),
    ],
    stems,
    entries,
  };
};
