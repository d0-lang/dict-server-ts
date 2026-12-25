import { formatFeatures, type Features } from "@dict/core/features";
import { hasKanji, hiragana, isKana } from "@dict/core/kana";
import { lookupKey } from "@dict/core/lookupKey";
import type { UdPos } from "@dict/core/schema";
import { toUdPos } from "../transform/pos.ts";
import { priorityCount } from "./jmdictPriority.ts";
import type { ImportEntry } from "../transform/types.ts";
import type { SupplementEntry } from "./supplement.ts";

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
  /** `ke_pri`: how common the spelling is (`news1`, `ichi1`, `nf12`). */
  readonly pri: ReadonlyArray<string>;
};

export type JmdictReading = {
  readonly text: string;
  /** `re_nokanji`: a kana word of its own, no reading of the kanji. */
  readonly noKanji: boolean;
  /** `re_restr`: the kanji spellings it reads, when only some. */
  readonly restr: ReadonlyArray<string>;
  readonly info: ReadonlyArray<string>;
  /** `re_pri`: how common the reading is. */
  readonly pri: ReadonlyArray<string>;
};

export type JmdictSense = {
  /** Part-of-speech codes; a sense without any has its previous sense's. */
  readonly pos: ReadonlyArray<string>;
  readonly misc: ReadonlyArray<string>;
  /** `field` codes: the field a sense is used in (`baseb`, `mahj`). */
  readonly field: ReadonlyArray<string>;
  /** `dial` codes: the dialect a sense belongs to (`ksb`). */
  readonly dial: ReadonlyArray<string>;
  /** `s_inf`: JMdict's own notes on the sense. */
  readonly info: ReadonlyArray<string>;
  readonly glosses: ReadonlyArray<string>;
  /** `stagk`: the kanji spellings it is limited to, when only some. */
  readonly stagk: ReadonlyArray<string>;
  /** `stagr`: the readings it is limited to, when only some. */
  readonly stagr: ReadonlyArray<string>;
};

export type JmdictEntry = {
  readonly seq: string;
  readonly kanji: ReadonlyArray<JmdictKanji>;
  readonly readings: ReadonlyArray<JmdictReading>;
  readonly senses: ReadonlyArray<JmdictSense>;
  /**
   * Written in kana as a rule, as the whole entry says (`writtenInKana`),
   * kept when sense decisions leave some senses out: a word stays what it
   * is when its one sense without `uk` is dropped.
   */
  readonly kana?: boolean;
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
  let k: { text: string; info: Array<string>; pri: Array<string> } | undefined;
  let r:
    | {
        text: string;
        noKanji: boolean;
        restr: Array<string>;
        info: Array<string>;
        pri: Array<string>;
      }
    | undefined;
  let s:
    | {
        pos: Array<string>;
        misc: Array<string>;
        field: Array<string>;
        dial: Array<string>;
        info: Array<string>;
        glosses: Array<string>;
        stagk: Array<string>;
        stagr: Array<string>;
      }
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
        k = { text: "", info: [], pri: [] };
        return undefined;
      case "</k_ele>":
        if (k !== undefined && k.text !== "") kanji.push(k);
        k = undefined;
        return undefined;
      case "<r_ele>":
        r = { text: "", noKanji: false, restr: [], info: [], pri: [] };
        return undefined;
      case "</r_ele>":
        if (r !== undefined && r.text !== "") readings.push(r);
        r = undefined;
        return undefined;
      case "<re_nokanji/>":
        if (r !== undefined) r.noKanji = true;
        return undefined;
      case "<sense>":
        s = {
          pos: [],
          misc: [],
          field: [],
          dial: [],
          info: [],
          glosses: [],
          stagk: [],
          stagr: [],
        };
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
      case "ke_pri":
        k?.pri.push(text);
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
      case "re_pri":
        r?.pri.push(text);
        break;
      case "pos":
        s?.pos.push(code(body));
        break;
      case "misc":
        s?.misc.push(code(body));
        break;
      case "field":
        s?.field.push(code(body));
        break;
      case "dial":
        s?.dial.push(code(body));
        break;
      case "s_inf":
        s?.info.push(text);
        break;
      case "gloss":
        if (text !== "") s?.glosses.push(text);
        break;
      case "stagk":
        s?.stagk.push(text);
        break;
      case "stagr":
        s?.stagr.push(text);
        break;
    }
    return undefined;
  };
};

/** The file's date, from its header (`<!-- JMdict created: 2026-11-30 -->`). */
export const jmdictCreated = (line: string): string | undefined =>
  /^<!-- JMdict created: (\d{4}-\d{2}-\d{2}) -->$/.exec(line.trim())?.[1];

/** The page that credits an entry, by its sequence number. */
export const jmdictPage = (seq: string): string =>
  `https://www.edrdg.org/jmwsgi/entr.py?svc=jmdict&q=${seq}`;

/** JMdict's codes of a noun. */
const NOUN_CODE = /^n(-adv|-t)?$/;

/**
 * JMdict part-of-speech codes as wiktextract names them, so the importer's
 * and the server's rules for those apply (`counter`, `suffix`, `phrase`).
 * Codes not here (`vs`, which a noun takes, `vt`/`vi`, `adj-no`) give no
 * part of speech of their own. A sense with several takes the first here:
 * `n` and `n-suf` is a noun (`ブーム` "boom; craze", also `〜ブーム`), not a
 * suffix. A noun and a な-adjective go by JMdict's own order instead
 * (`sourcePosesOf`).
 */
const POS: ReadonlyArray<readonly [RegExp, string]> = [
  [/^n-pr$/, "name"],
  [/^(v1|v1-s|v5.*|vk|vz|vs-[is]|vs-c|v2.*|v4.*|vn|vr)$/, "verb"],
  [/^adj-(i|ix|na|t|f|ku|shiku|nari)$/, "adj"],
  [NOUN_CODE, "noun"],
  [/^n-pref$/, "prefix"],
  [/^n-suf$/, "suffix"],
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

/**
 * Every part of speech of a sense's codes, in `POS`'s order: the first is
 * the entry it is filed in, the rest its `also_pos` (番 "number (in a
 * series)", `n, n-suf`: a noun's sense, also a suffix's).
 *
 * A sense tagged both a noun and a な-adjective is the one JMdict lists
 * first, which its gloss follows: `adj-na, n` is a な-adjective (綺麗
 * "pretty"), `n, adj-na` a noun (安全 "safety"), each also the other.
 */
const sourcePosesOf = (codes: ReadonlyArray<string>): ReadonlyArray<string> => {
  const names = POS.flatMap(([pattern, name]) =>
    codes.some((c) => pattern.test(c)) ? [name] : [],
  );
  // `adj-no` alone (`ちょっと`'s neighbours): a noun that takes の.
  if (names.length === 0) return codes.includes("adj-no") ? ["noun"] : [];
  const noun = codes.findIndex((c) => NOUN_CODE.test(c));
  const na = codes.indexOf("adj-na");
  if (noun !== -1 && na !== -1 && noun < na) {
    const adj = names.indexOf("adj");
    names.splice(names.indexOf("noun"), 1);
    names.splice(adj, 0, "noun");
  }
  return [...new Set(names)];
};

const sourcePosOf = (codes: ReadonlyArray<string>): string | undefined =>
  sourcePosesOf(codes)[0];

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
export const OUT_OF_USE = new Set(["arch", "obs"]);

/** Spellings only for search, or written wrongly: found, never the headword. */
export const ODD_SPELLING = new Set([
  "sK",
  "iK",
  "oK",
  "rK",
  "ik",
  "ok",
  "sk",
  "rk",
]);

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

const KATAKANA = /[\p{Script=Katakana}ー]/u;

/**
 * Particle stems of a spelling: the spelling without a particle at its start
 * or end, where the writing shows the cut. A kanji spelling's stem keeps a
 * kanji (`何を`, `先ずは`); a kana spelling is cut only where katakana meets
 * hiragana (`ゼロから`), since kana words start and end like particles
 * (`かなり`, `がさがさ`, `あえか`).
 */
export const particleStems = (text: string): ReadonlyArray<string> => {
  const kana = isKana(text);
  const showsCut = (at: number) =>
    !kana || KATAKANA.test(text[at - 1]!) !== KATAKANA.test(text[at]!);
  return PARTICLES.flatMap((particle) =>
    text.length <= particle.length
      ? []
      : [
          ...(text.endsWith(particle) && showsCut(text.length - particle.length)
            ? [text.slice(0, -particle.length)]
            : []),
          ...(text.startsWith(particle) && showsCut(particle.length)
            ? [text.slice(particle.length)]
            : []),
        ],
  ).filter((stem) => kana || hasKanji(stem));
};

/**
 * Whether an entry is a kana word, or one written in kana as a rule (`uk` on
 * every sense: `此れは` is `これは`).
 */
export const writtenInKana = (entry: JmdictEntry): boolean =>
  entry.kana ??
  (entry.kanji.length === 0 ||
    entry.senses.every((sense) => sense.misc.includes("uk")));

/**
 * Whether the importer writes a sense of the entry: one in use, with
 * glosses, and for a word written in kana (`writtenInKana`) no expression or
 * function word.
 */
export const senseShown = (
  entry: JmdictEntry,
): ((sense: JmdictSense) => boolean) => {
  const kanaWord = writtenInKana(entry);
  return (sense) => {
    if (sense.misc.some((m) => OUT_OF_USE.has(m))) return false;
    if (sense.glosses.length === 0) return false;
    const sourcePos = sourcePosOf(sense.pos) ?? "unc";
    // An expression too (`物がある`, `exp` and `v5r`), whatever else it is.
    return !(
      kanaWord &&
      (KANA_FUNCTION.has(sourcePos) || sense.pos.includes("exp"))
    );
  };
};

/**
 * An entry as the importer writes it: headword the first plain kanji
 * spelling (or the first reading, for a kana word), its reading, and its
 * senses grouped by part of speech, out-of-use senses left out. Spellings
 * a sense is limited to (`stagk`) have an entry of their own, with the senses
 * that hold for them: none shows a sense of another spelling's. A sense
 * limited to one reading (`stagr`) is an entry of that reading.
 *
 * A kanji word is found by its kanji spellings only, not its readings: the
 * analyzer gives a word written in kana its kanji lemma (`めっぽう`, `滅法`),
 * and a reading as a spelling would answer kana it isn't (`ここに` as `個々に`
 * "individually", `クッソ` as `苦蘇`, a plant).
 */
const convert = (entry: JmdictEntry): SupplementEntry | undefined => {
  const plain = entry.kanji.filter(
    (k) => !k.info.some((i) => ODD_SPELLING.has(i)),
  );
  // A common loanword written in katakana as a rule, whose kanji are all
  // rare (`トン` "ton", only `屯`, `噸`; `アメリカ`, `亜米利加`): its
  // katakana is the word, as the analyzer has it, found by its katakana
  // spellings, and the kanji are its forms. Not a native word, whose kanji
  // is the analyzer's lemma (`彼処` あそこ), nor a sound word (`ギザギザ`,
  // Wiktionary's `ぎざぎざ`), nor a rare one, found by its hiragana too
  // (`マクリ` "red seabroom" is no `まくり` of `捲る`). None limits a sense
  // or reading to some spellings (`stagk`, `stagr`, `re_restr`): its
  // spellings are one word.
  const katakana = (text: string) => /^[\p{Script=Katakana}ー・]+$/u.test(text);
  const loanword =
    plain.length === 0 &&
    entry.kanji.length > 0 &&
    writtenInKana(entry) &&
    katakana(entry.readings[0]?.text ?? "") &&
    !entry.senses.some(
      (sense) =>
        sense.misc.includes("on-mim") ||
        sense.stagk.length > 0 ||
        sense.stagr.length > 0,
    ) &&
    entry.readings.every((r) => r.restr.length === 0) &&
    [...entry.kanji, ...entry.readings].some((s) => s.pri.length > 0);
  const rareKanji = loanword ? entry.kanji.map((k) => k.text) : [];
  const head = loanword ? undefined : (plain[0]?.text ?? entry.kanji[0]?.text);
  // Its odd kanji, where it has a plain one: a word with none (なるほど:
  // 成る程, 成程 only for search or rare) has no headword of its own but
  // them, and is found by them as before.
  const oddSpellings =
    head === undefined || plain.length === 0
      ? []
      : entry.kanji
          .filter((k) => !plain.includes(k))
          .map((k) => lookupKey(k.text));
  const readings = entry.readings.filter(
    (r) => !r.info.some((i) => ODD_SPELLING.has(i)),
  );
  const lemma = head ?? readings[0]?.text ?? entry.readings[0]?.text;
  if (lemma === undefined) return undefined;
  /** The reading of kanji spelling `spelling`, one of `among` if given. */
  const readingOf = (
    spelling: string,
    among: ReadonlyArray<string> = [],
  ): string | undefined =>
    readings.find(
      (r) =>
        !r.noKanji &&
        (r.restr.length === 0 || r.restr.includes(spelling)) &&
        (among.length === 0 || among.includes(r.text)),
    )?.text;

  // The senses shown, each with the spellings it is limited to: kanji ones,
  // or a kana word's readings (`stagk`, `stagr`); none means every one.
  const shown = senseShown(entry);
  const kept = entry.senses.flatMap((sense) =>
    shown(sense)
      ? [
          {
            sense,
            sourcePos: sourcePosOf(sense.pos) ?? "unc",
            alsoPos: sourcePosesOf(sense.pos).slice(1),
            gloss: sense.glosses.join("; "),
          },
        ]
      : [],
  );
  if (kept.length === 0) return undefined;

  // Spellings with the same senses are one entry, its headword the first of
  // them (the headword's own first): a sense limited to some spellings is
  // found by those only, and a spelling with other senses has its own entry.
  const spellings = [
    ...new Set([
      lemma,
      ...(head !== undefined
        ? entry.kanji
        : loanword
          ? entry.readings.filter((r) => katakana(r.text))
          : entry.readings
      ).map((s) => s.text),
    ]),
  ];
  /** Whether a sense holds for a spelling: by `stagk`, and by `stagr` through the spelling's readings (`re_restr`). */
  const holds = (sense: JmdictSense, spelling: string) =>
    head === undefined
      ? sense.stagr.length === 0 || sense.stagr.includes(spelling)
      : (sense.stagk.length === 0 || sense.stagk.includes(spelling)) &&
        (sense.stagr.length === 0 ||
          readingOf(spelling, sense.stagr) !== undefined);
  const clusters = new Map<string, Array<string>>();
  for (const spelling of spellings) {
    const senses = kept.flatMap(({ sense }, i) =>
      holds(sense, spelling) ? [i] : [],
    );
    if (senses.length === 0) continue;
    // Spellings read otherwise (`re_restr`) are apart too, each sense by the
    // reading it takes for the spelling: each shows its own readings.
    const reads =
      head === undefined
        ? []
        : [
            readingOf(spelling),
            ...senses.map((i) => readingOf(spelling, kept[i]!.sense.stagr)),
          ];
    const signature = `${senses.join(",")}|${reads.join(",")}`;
    clusters.set(signature, [...(clusters.get(signature) ?? []), spelling]);
  }

  const page = jmdictPage(entry.seq);
  const entries = [...clusters].flatMap(([signature, cluster]) => {
    const own = cluster[0]!;
    type Group = {
      readonly reading: string | undefined;
      readonly sourcePos: string;
      readonly codes: Set<string>;
      readonly glosses: Array<string>;
      /** Each gloss's other parts of speech. */
      readonly alsoPos: Array<ReadonlyArray<string>>;
    };
    // By reading too: a sense limited to one reading is an entry of it.
    // One for every reading is each entry's (明日 "tomorrow", read あした
    // and あす, which is also "near future").
    const groups = new Map<string, Group>();
    const members = signature.split("|")[0]!.split(",").map(Number);
    const limitedTo = members.flatMap((i) => {
      const { stagr } = kept[i]!.sense;
      return stagr.length === 0 ? [] : [readingOf(own, stagr)];
    });
    const placed = members.flatMap((i) => {
      const { sense } = kept[i]!;
      const readings =
        head === undefined
          ? [undefined]
          : sense.stagr.length > 0
            ? [readingOf(own, sense.stagr) ?? readingOf(own)]
            : [readingOf(own), ...limitedTo];
      return [...new Set(readings)].map((reading) => ({ i, reading }));
    });
    for (const { i, reading } of placed) {
      const { sense, sourcePos, alsoPos, gloss } = kept[i]!;
      const key = `${reading ?? ""}\u0000${sourcePos}`;
      const group = groups.get(key) ?? {
        reading,
        sourcePos,
        codes: new Set<string>(),
        glosses: [],
        alsoPos: [],
      };
      for (const c of sense.pos) group.codes.add(c);
      const at = group.glosses.indexOf(gloss);
      if (at === -1) {
        group.glosses.push(gloss);
        group.alsoPos.push(alsoPos);
      } else {
        group.alsoPos[at] = [...new Set([...group.alsoPos[at]!, ...alsoPos])];
      }
      groups.set(key, group);
    }
    // Entries of one headword and part of speech but other readings stay apart.
    const readingsOf = new Map<string, Array<string | undefined>>();
    return [...groups.values()].map((group): ImportEntry => {
      const pos: UdPos =
        group.sourcePos === "unc" ? "X" : toUdPos(group.sourcePos);
      const features = featuresOf(group.sourcePos, [...group.codes]);
      const seen = readingsOf.get(group.sourcePos) ?? [];
      if (!seen.includes(group.reading)) seen.push(group.reading);
      readingsOf.set(group.sourcePos, seen);
      return {
        lemma: own,
        page,
        pos,
        sourcePos: group.sourcePos,
        etymology: seen.indexOf(group.reading),
        senses: group.glosses.map((gloss, i) => ({
          glosses: [gloss],
          see: [],
          ...(group.alsoPos[i]!.length > 0
            ? { alsoPos: group.alsoPos[i]! }
            : {}),
        })),
        pronunciations:
          group.reading === undefined
            ? []
            : [{ kind: "reading", value: group.reading }],
        forms: [
          ...new Set(
            [...cluster.slice(1), ...rareKanji]
              .map(lookupKey)
              .filter((form) => form !== lookupKey(own)),
          ),
        ],
        derived: [],
        verbalNouns: [],
        ...(features === undefined ? {} : { features }),
        settledFeatures: true,
      };
    });
  });
  const priority = priorityCount([
    ...entry.kanji.flatMap((k) => k.pri),
    ...entry.readings.flatMap((r) => r.pri),
  ]);
  // Spellings only: a reading may start or end like a particle (`かね`, `鐘`).
  const stems = [...new Set(spellings.flatMap(particleStems).map(lookupKey))];
  // A kana spelling is found in either kana (`スイカ` is Wiktionary's
  // `すいか`, 西瓜): a word in the other is the same word.
  const keys = spellings.map(lookupKey);
  return {
    spellings: [
      ...new Set([...keys, ...keys.filter(isKana).map((t) => hiragana(t))]),
    ],
    stems,
    entries,
    kana: writtenInKana(entry),
    kanaFirst: entry.senses[0]?.misc.includes("uk") ?? false,
    ...(rareKanji.length === 0
      ? {}
      : { rareKanji: [...new Set(rareKanji.map(lookupKey))] }),
    ...(oddSpellings.length === 0 ? {} : { oddSpellings }),
    ...(priority === undefined ? {} : { priority }),
  };
};

/**
 * What an entry adds (`convert`), and a word of its own for each reading
 * that is no reading of its kanji (`re_nokanji`) and has senses limited to it
 * (`ケモノ` of `獣`, "animal with human characteristics"): no kanji spelling
 * shows those.
 */
export const toSupplement = (
  entry: JmdictEntry,
): ReadonlyArray<SupplementEntry> => {
  const own = convert(entry);
  const kanaWords =
    entry.kanji.length === 0
      ? []
      : entry.readings.flatMap((reading) => {
          const senses = entry.senses.filter(
            (sense) => reading.noKanji && sense.stagr.includes(reading.text),
          );
          if (senses.length === 0) return [];
          const word = convert({
            seq: entry.seq,
            kanji: [],
            readings: [reading],
            senses,
          });
          return word === undefined ? [] : [word];
        });
  return [...(own === undefined ? [] : [own]), ...kanaWords];
};
