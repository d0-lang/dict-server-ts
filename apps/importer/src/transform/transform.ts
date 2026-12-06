import {
  type FormReading,
  tableReadings,
  taggedReadings,
} from "./formGrammar.ts";
import {
  featuresOfTags,
  FEATURE_POS,
  formatFeatures,
  parseFeatures,
} from "@dict/core/features";
import { hiragana } from "@dict/core/kana";
import { cleanWord, lookupKey } from "@dict/core/lookupKey";
import type { PronKind, UdPos } from "@dict/core/schema";
import {
  isHistorical,
  isOtherVariety,
  isLaterVariety,
  type LanguageRules,
} from "./languages.ts";
import {
  declinedForms,
  derivedWords,
  plainForms,
  type DerivationBase,
  type SpelledWord,
} from "./derivedWords.ts";
import { toUdPos } from "./pos.ts";
import { withoutInnerStress } from "./stress.ts";
import {
  grammarPointerTarget,
  hasDeadLabel,
  isBareDerivedGloss,
  isMarked,
  isMarkedAlternative,
  isMisreadFormOf,
  isMisreadTarget,
  isOtherScriptForm,
  isOwnEntryGloss,
  isPlaceholderGloss,
  isVerbalNounForm,
  keepForm,
  languagePointerTarget,
  isKeptWhenAlone,
  skipSense,
  seeTargets,
  type Degree,
  type SkippedSenseReason,
} from "./rules.ts";
import type {
  WiktextractEntry,
  WiktextractForm,
  WiktextractSense,
  WiktextractSound,
} from "../source/wiktextract.ts";

/** One sense of an entry: a parent gloss first, then what was nested under it. */
export type ImportSense = {
  readonly glosses: ReadonlyArray<string>;
  /** Words a "synonym of" gloss points at; the writer keeps those with an entry. */
  readonly see: ReadonlyArray<string>;
};

/** A dictionary entry ready to be written. */
export type ImportEntry = {
  readonly lemma: string;
  /** The Wiktionary page the entry comes from (wiktextract's `word`), credited in lookups. */
  readonly page: string;
  readonly pos: UdPos;
  readonly sourcePos: string;
  readonly etymology: number;
  readonly senses: ReadonlyArray<ImportSense>;
  readonly pronunciations: ReadonlyArray<{
    readonly kind: PronKind;
    readonly value: string;
  }>;
  /** Normalized (`lookupKey`) inflected forms, lemma excluded, deduplicated. */
  readonly forms: ReadonlyArray<string>;
  /** What forms are in the grammar (`бра́ту` `dat sg`, `formGrammar`), lemma included. */
  readonly formReadings?: ReadonlyArray<FormReading>;
  /** Senses whose gloss only names another word; the writer adds its meaning. */
  readonly derived: ReadonlyArray<DerivedSense>;
  /** Normalized verbal nouns from the table, used only if they have no entry. */
  readonly verbalNouns: ReadonlyArray<string>;
  /**
   * Declined forms of the table's participles, with
   * `participleDeclension.onlyNew`: used only where no other entry has the
   * form, so `bestehende` stays `bestehend`'s.
   */
  readonly participleForms?: ReadonlyArray<string>;
  /**
   * Normalized forms the table only ever tags comparative or superlative
   * (`besser`; not `neuer`, also a plain form of `neu`), with that degree when
   * the table gives only one (`größere` comparative, `größte` superlative).
   */
  readonly degreeForms?: ReadonlyArray<DegreeForm>;
  /** The headword's grammar as a UD feature string (`Gender=Masc`), for nouns and verbs. */
  readonly features?: string;
  /**
   * For a word `derivedWords` spelled (`izmantojot`), its base as shown
   * (`izmantot`), its part of speech, and the features the rule gives: the
   * base gives up the word's forms, and a dump entry for the word that names
   * the base gets the features.
   */
  readonly spelledFrom?: {
    readonly base: string;
    readonly pos: string;
    readonly features?: string;
    /** The base's forms it keeps showing (`plainForms`). */
    readonly plain: ReadonlyArray<string>;
  };
  /** Found by `forms` only, not by its lemma (`derivedWords.showsBase`: `palikt` with `deb`, by `jāpaliek`). */
  readonly formsOnly?: true;
  /** A verb whose page has a present tense of its own: no participle page has one. */
  readonly conjugates?: true;
  /** Of a spelled reflexive: forms it gets even when another entry has them. */
  readonly sharedForms?: ReadonlyArray<string>;
  /** `features` are final: no earlier line's grammar is taken over. */
  readonly settledFeatures?: true;
  /** Of an out-of-use entry: none of its senses is obsolete (`outOfUseEntries`). */
  readonly archaicOnly?: true;
  /** For a reflexive entry (`bawić się`), the verb it belongs to (`bawić`). */
  readonly reflexiveOf?: string;
  /**
   * Of a reflexive, forms with its pronoun (`me lève`, `levántate`,
   * `reflexiveForms`): its own, not shared with its verb as `forms` are.
   */
  readonly reflexiveForms?: ReadonlyArray<string>;
  /**
   * The word before `lemmaSuffixes` added to it (`勉強` of `勉強する`): found
   * as the lemma is, so a kana spelling's redirect reaches the verb too.
   */
  readonly bareLemma?: string;
  /**
   * The lemma in the language's other script (`otherScriptTags`: `学习` of
   * `學習`), normalized: found and ranked as the lemma is.
   */
  readonly scriptForms?: ReadonlyArray<string>;
};

/** A form a table tags comparative or superlative, and which of the two, if only one. */
export type DegreeForm = {
  readonly form: string;
  readonly degree?: Degree;
};

/** A sense like "diminutive of kotek", which needs the meaning of its base. */
export type DerivedSense = {
  readonly gloss: string;
  /** `lookupKey`s of the base words, in source order. */
  readonly bases: ReadonlyArray<string>;
  /**
   * The base's meanings as they are, instead of one sense with the gloss and
   * the short ones. See `derivedWords.meanings`.
   */
  readonly style?: "same";
};

/**
 * "X is a form of Y" taken from a `form-of` / `alt-of` sense, or from the table
 * of a word with no entry (`tańsi` in the table of `tańszy` -> `tani`). At the
 * end of the import it becomes a `forms` row `X -> Y` when Y exists, following
 * chains, as a fallback for forms missing from Y's inflection table.
 */
export type FormOfLink = {
  /** `lookupKey` of the word carrying the form-of sense. */
  readonly form: string;
  /** `lookupKey` of the lemma it points at. */
  readonly lemma: string;
  readonly sourcePos: string;
  /**
   * From a gloss like "old dative of prosty" rather than a `form-of` tag. Weaker
   * evidence, so it only resolves to the same part of speech, and only when the
   * form doesn't already reach that lemma.
   */
  readonly pointer?: true;
  /**
   * From a spelling with a usage label (obsolete, dialectal, ...). It only
   * resolves when the form reaches no entry in any other way.
   */
  readonly marked?: true;
};

export type TransformResult = {
  /** Undefined when no sense survived (pure form-of entries, archaic-only words). */
  readonly entry: ImportEntry | undefined;
  /**
   * The entry to use if the word ends up with no other entry, for words whose
   * only senses belong to a historical stage (`książę`).
   */
  readonly historicalEntry?: ImportEntry;
  /**
   * Entries of the line's out-of-use senses alone (`судья`, tagged archaic),
   * the reflexive ones apart: written only where they are part of no other
   * entry, for the forms nothing else has (`isKeptWhenAlone`).
   */
  readonly outOfUseEntries?: ReadonlyArray<ImportEntry>;
  /**
   * An entry of only `varieties.later` senses (`著` "famous", Taiwanese
   * Mandarin), written after the whole dump so it ranks after the word's
   * other entries.
   */
  readonly laterEntry?: ImportEntry;
  /** The word's reflexive senses as entries of their own (`bawić się`), for `rules.reflexive`. */
  readonly reflexiveEntries?: ReadonlyArray<ImportEntry>;
  /**
   * The verb's reflexive spelled with a suffix (`sākties` from `sākt`), for
   * `rules.reflexiveSuffix`: written only if the dump gives the word no entry,
   * with the forms no other entry has.
   */
  readonly suffixReflexive?: ImportEntry;
  /**
   * Words spelled from this one by `rules.derivedWords` (`runāšana`, "verbal
   * noun of runāt"), and from its suffix reflexive: written only if the dump
   * gives the word no entry, with the forms no other entry has.
   */
  readonly derivedWords?: ReadonlyArray<ImportEntry>;
  readonly formOf: ReadonlyArray<FormOfLink>;
  /** Distinct parent glosses of this line, to spot new templates across words. */
  readonly parentGlosses: ReadonlyArray<string>;
  readonly skippedSenses: Readonly<Record<SkippedSenseReason, number>>;
  readonly droppedForms: number;
  /** A soft redirect: the word (`form`, a lookup key) is a spelling of these lemmas (`つまり` -> `詰まり`). */
  readonly redirect?: {
    readonly form: string;
    readonly targets: ReadonlyArray<string>;
  };
  /**
   * The sounds of a line that is only form-of links (`va`, "inflection of
   * aller"), which has no entry to keep them: a grammar-file line for the
   * word takes them (`copyGrammarPronunciations`).
   */
  readonly formOfSounds?: {
    readonly form: string;
    readonly pos: UdPos;
    readonly pronunciations: ImportEntry["pronunciations"];
  };
};

/** The most specific gloss of wiktextract's parent-to-child path. */
const senseGloss = (sense: WiktextractSense): string | undefined => {
  const glosses = sense.glosses;
  if (glosses === undefined || glosses.length === 0) return undefined;
  const gloss = glosses[glosses.length - 1]!.trim();
  return gloss === "" ? undefined : gloss;
};

/**
 * The word in kana: the first form with ruby that spells `word` (or `word`
 * and kana after it), with each
 * base replaced by its reading (`食べる` with `[["食", "た"]]` is `たべる`).
 * Words without ruby (kana, or no kanji reading given) have none. A small
 * `ヶ` or `ヵ`, which ruby leaves bare, is read by the romanization
 * (`smallKe`).
 */
export const rubyReading = (
  word: string,
  forms: ReadonlyArray<WiktextractForm>,
): string | undefined => {
  for (const form of forms) {
    // The canonical form may add kana after the word: `勉強する` for the
    // する-verb `勉強`. The reading then drops the same kana.
    if (
      !form.form.startsWith(word) ||
      form.ruby === undefined ||
      form.ruby.length === 0
    )
      continue;
    const added = form.form.slice(word.length);
    if (form.ruby.some(([base]) => base !== undefined && added.includes(base)))
      continue;
    let rest = word;
    let reading = "";
    const fits = form.ruby.every((pair) => {
      const [base, kana] = pair;
      const at =
        base === undefined || pair.length !== 2 ? -1 : rest.indexOf(base);
      if (at < 0) return false;
      reading += rest.slice(0, at) + kana;
      rest = rest.slice(at + base!.length);
      return true;
    });
    if (fits) return smallKe(reading + rest, forms);
  }
  return undefined;
};

/**
 * `reading` with each small `ヶ` or `ヵ` as it is read: か in a counter
 * (`三ヶ月` is さんかげつ), が in a name (`関ヶ原` is せきがはら). Ruby gives
 * it no reading, but the romanization tells which: read が, it has one more
 * `g` than the rest of the reading has kana of the が row (`Chigasaki` for
 * ち + さき; `sankagetsu` for さん + げつ has only げ's). か without a
 * romanization: the counter is the common word.
 */
const smallKe = (
  reading: string,
  forms: ReadonlyArray<WiktextractForm>,
): string => {
  if (!/[ヶヵ]/u.test(reading)) return reading;
  const romanization = forms.find((form) =>
    form.tags?.includes("romanization"),
  )?.form;
  const count = (text: string, letters: RegExp) =>
    text.match(letters)?.length ?? 0;
  let voiced =
    romanization === undefined
      ? 0
      : count(romanization, /g/giu) -
        count(hiragana(reading), /[がぎぐげご]/gu);
  return reading.replace(/[ヶヵ]/gu, () => (voiced-- > 0 ? "が" : "か"));
};

/**
 * The headword's reading from a form tagged as one (`readingTags`: Korean
 * `romanization`, `meokda` for `먹다`), the first such form.
 */
const taggedReading = (
  rules: LanguageRules,
  forms: ReadonlyArray<WiktextractForm>,
): string | undefined => {
  const tags = rules.readingTags ?? [];
  if (tags.length === 0) return undefined;
  const form = forms.find(
    (f) =>
      f.form.trim() !== "" && (f.tags ?? []).some((tag) => tags.includes(tag)),
  );
  return form?.form.trim();
};

/**
 * The headword's reading from its sounds (`readingSounds`: Chinese pinyin,
 * `shuō` of `shuō (shuo¹)`), each distinct one in order, joined with `, `.
 */
const soundReading = (
  rules: LanguageRules,
  sounds: ReadonlyArray<WiktextractSound>,
  earlier: ReadonlySet<string>,
  etymologyReading: string | undefined,
): string | undefined => {
  const sets = rules.readingSounds ?? [];
  if (sets.length === 0) return undefined;
  const sameSet = (tags: ReadonlyArray<string>, set: ReadonlyArray<string>) =>
    tags.length === set.length && set.every((t) => tags.includes(t));
  const readings = (all: boolean) =>
    sounds.flatMap((sound) => {
      const text = sound.zh_pron?.replace(/\s*\(.*$/u, "").trim() ?? "";
      return text !== "" &&
        (all || !earlier.has(sound.zh_pron!)) &&
        sets.some((set) => sameSet(sound.tags ?? [], set))
        ? [text]
        : [];
    });
  const own = readings(false);
  if (own.length > 0) return [...new Set(own)].join(", ");
  // A line whose every sound an earlier one gave: another part of speech of
  // an etymology read already (`安全` the verb after the noun), or an
  // etymology with no sounds of its own, which the page's sounds read only
  // when they are one (`喬` "to negotiate", qiáo; not `底` "which", of dǐ,
  // de, di).
  if (etymologyReading !== undefined) return etymologyReading;
  const all = [...new Set(readings(true))];
  return all.length === 1 ? all[0] : undefined;
};

const pickPronunciations = (
  rules: LanguageRules,
  sounds: ReadonlyArray<WiktextractSound>,
  reading?: string,
): ImportEntry["pronunciations"] => {
  const usable = sounds.filter((s) => !isHistorical(rules, s.tags));
  const required = rules.standardPronTags ?? [];
  const isStandard = (s: WiktextractSound) =>
    (s.note === undefined || rules.standardPronNotes.includes(s.note)) &&
    (required.length > 0
      ? required.every((t) => s.tags?.includes(t) === true) &&
        !(s.tags ?? []).includes("variant")
      : s.tags === undefined || s.tags.every((t) => t === "standard"));
  const withIpa = usable.filter((s) => s.ipa !== undefined && s.ipa !== "");
  const standardIpa = withIpa.filter(isStandard);
  const ipa = (standardIpa.length > 0 ? standardIpa : withIpa).map(
    (s) => s.ipa!,
  );
  const audio = usable.flatMap((s) =>
    [s.ogg_url, s.mp3_url].filter(
      (u): u is string => u !== undefined && u.startsWith("https://"),
    ),
  );
  return [
    ...[...new Set(ipa)].map((value) => ({ kind: "ipa" as const, value })),
    ...[...new Set(audio)].map((value) => ({ kind: "audio" as const, value })),
    ...(reading !== undefined
      ? [{ kind: "reading" as const, value: reading }]
      : []),
  ];
};

const toEtymology = (value: number | string | undefined): number => {
  const n = typeof value === "string" ? Number.parseInt(value, 10) : value;
  return n !== undefined && Number.isInteger(n) && n >= 0 ? n : 0;
};

/**
 * A link target as the dump writes it, without what isn't the word: a heading
 * the dump left on it (`sens==Polish==`), or the aspect Slavic form-of templates
 * write after a verb (`розташува́ти pf`, `узурпува́ти impf or pf`).
 */
const cleanTarget = (word: string): string =>
  word
    .replace(/==.*$/, "")
    .replace(/\s+(?:impf|pf)(?:\s+or\s+(?:impf|pf))?$/, "");

const isLinkSense = (
  rules: LanguageRules,
  lemma: string,
  sense: WiktextractSense,
): boolean => {
  const tags = sense.tags ?? [];
  if (!tags.includes("form-of") && !tags.includes("alt-of")) return false;
  const gloss = senseGloss(sense);
  if (gloss !== undefined && isMisreadFormOf(gloss)) return false;
  const targets = [...(sense.form_of ?? []), ...(sense.alt_of ?? [])].map(
    (link) => cleanTarget(link.word),
  );
  // Russian verbal nouns are tagged `form-of` without naming the verb
  // (`продолжение` "continuation"); their gloss is the meaning.
  if (targets.length === 0) return false;
  return !isMisreadTarget(rules, lemma, targets, sense.links ?? []);
};

const stripParentColon = (gloss: string): string =>
  gloss.replace(/\s*:\s*$/, "");

/** Targets of parents like "dative/locative singular of się", which name no meaning. */
const pointerParentTargets = (
  rules: LanguageRules,
  sense: WiktextractSense,
): ReadonlyArray<string> =>
  (sense.glosses ?? []).slice(0, -1).flatMap((gloss) => {
    const target = grammarPointerTarget(
      rules,
      stripParentColon(gloss.trim()),
      sense.links ?? [],
    );
    return target === undefined ? [] : [target];
  });

/** A sense's gloss path without placeholders or grammar parents, parents tidied. */
const glossPath = (
  rules: LanguageRules,
  sense: WiktextractSense,
): ReadonlyArray<string> => {
  const glosses = sense.glosses ?? [];
  return glosses.flatMap((gloss, i) => {
    const text = gloss.trim();
    if (text === "" || isPlaceholderGloss(text)) return [];
    if (i === glosses.length - 1) return [text];
    const parent = stripParentColon(text);
    return grammarPointerTarget(rules, parent, sense.links ?? []) === undefined
      ? [parent]
      : [];
  });
};

/** A labelled gloss of the entry, by its unlabelled path: how it shows, and its labels. */
type LabelledGlosses = Map<
  string,
  { readonly text: string; readonly labels: ReadonlyArray<string> }
>;

/**
 * `path` with the sense's `glossLabels` tags before its last gloss, in
 * brackets (`(literary) to go`), hyphens as spaces (`Mainland China`). A
 * parent gloss shows as its own sense labelled it, and a subsense leaves out
 * the labels its parent shows (`(literary) to go`, then `to sprout`), so both
 * stay one sense group.
 */
const labelled = (
  rules: LanguageRules,
  sense: WiktextractSense,
  path: ReadonlyArray<string>,
  seen: LabelledGlosses,
): ReadonlyArray<string> => {
  if (path.length === 0) return path;
  const own = (rules.glossLabels ?? []).filter((tag) =>
    (sense.tags ?? []).includes(tag),
  );
  const inherited = new Set<string>();
  const shown = path.map((gloss, i) => {
    if (i === path.length - 1) return gloss;
    const parent = seen.get(path.slice(0, i + 1).join("\u0000"));
    parent?.labels.forEach((tag) => inherited.add(tag));
    return parent?.text ?? gloss;
  });
  const labels = own.filter((tag) => !inherited.has(tag));
  const last =
    labels.length === 0
      ? path.at(-1)!
      : `(${labels.map((tag) => tag.replace(/-/gu, " ")).join(", ")}) ${path.at(-1)!}`;
  if (own.length > 0)
    seen.set(path.join("\u0000"), { text: last, labels: own });
  return [...shown.slice(0, -1), last];
};

/** Senses being built, merged by their top parent in first-seen order. */
const makeSenseGroups = () => {
  const groups = new Map<string, { glosses: Set<string>; see: Set<string> }>();
  return {
    groups,
    add: (path: ReadonlyArray<string>, see: ReadonlyArray<string> = []) => {
      const head = path[0];
      if (head === undefined) return;
      const group = groups.get(head) ?? {
        glosses: new Set([head]),
        see: new Set<string>(),
      };
      groups.set(head, group);
      path.forEach((gloss) => group.glosses.add(gloss));
      see.forEach((word) => group.see.add(word));
    },
    senses: (): ReadonlyArray<ImportSense> =>
      [...groups.values()].map(({ glosses, see }) => ({
        glosses: [...glosses],
        see: [...see],
      })),
  };
};

/**
 * What remains of a skipped sense: its parents, down to the first one labelled
 * as out of use. A level without a label is alive, whatever `tags` says.
 */
const livingParents = (
  rules: LanguageRules,
  sense: WiktextractSense,
): ReadonlyArray<string> => {
  const glosses = sense.glosses ?? [];
  if (glosses.length < 2) return [];
  const raw =
    sense.raw_glosses?.length === glosses.length ? sense.raw_glosses : [];
  const dead = glosses
    .slice(0, -1)
    .findIndex((_, i) => hasDeadLabel(rules, raw[i]));
  const kept = dead === -1 ? glosses.slice(0, -1) : glosses.slice(0, dead);
  return glossPath(rules, { glosses: [...kept, ""], links: sense.links ?? [] });
};

/** What one wiktextract sense turns into. */
type SenseOutcome =
  | { readonly kind: "skip"; readonly reason: SkippedSenseReason }
  | {
      readonly kind: "link";
      readonly targets: ReadonlyArray<string>;
      readonly pointer?: true;
      readonly marked?: true;
    }
  | {
      readonly kind: "derived";
      readonly gloss: string;
      readonly bases: ReadonlyArray<string>;
    }
  | { readonly kind: "gloss"; readonly gloss: string };

/** A sense that only links to another word, without an entry of its own. */
const isPureLink = (
  rules: LanguageRules,
  lemma: string,
  sense: WiktextractSense,
): boolean => {
  if (!isLinkSense(rules, lemma, sense)) return false;
  const gloss = senseGloss(sense);
  return gloss === undefined || !isOwnEntryGloss(gloss, rules.ownEntryForms);
};

/** The word a gloss without a `form-of` tag points at ("old dative of prosty"). */
const pointerTarget = (
  rules: LanguageRules,
  sense: WiktextractSense,
): string | undefined => {
  const gloss = senseGloss(sense);
  return gloss === undefined || sense.glosses?.length !== 1
    ? undefined
    : (grammarPointerTarget(rules, gloss, sense.links ?? []) ??
        languagePointerTarget(rules, gloss, sense.links ?? []));
};

const classifySense = (
  rules: LanguageRules,
  lemma: string,
  sense: WiktextractSense,
): SenseOutcome => {
  const tags = sense.tags ?? [];
  const reason = skipSense(rules, tags);
  if (reason !== undefined) return { kind: "skip", reason };
  const gloss = senseGloss(sense);
  // A phrase keeps its obsolete senses: its words answer it anyway, and the
  // sentence finds it by them (`ломберный стол`). A link stays, tagged
  // (`form-of`) or only worded so.
  if (
    tags.includes("obsolete") &&
    !lemma.includes(" ") &&
    !isPureLink(rules, lemma, sense) &&
    pointerTarget(rules, sense) === undefined
  ) {
    return { kind: "skip", reason: "obsolete" };
  }
  if (isLinkSense(rules, lemma, sense)) {
    const links = [...(sense.form_of ?? []), ...(sense.alt_of ?? [])].map(
      (link) => ({ word: cleanTarget(link.word) }),
    );
    if (gloss !== undefined && isOwnEntryGloss(gloss, rules.ownEntryForms)) {
      return {
        kind: "derived",
        gloss,
        bases: isBareDerivedGloss(
          gloss,
          links.map((l) => l.word),
        )
          ? links.map((l) => lookupKey(l.word))
          : [],
      };
    }
    return {
      kind: "link",
      targets: links.map((l) => lookupKey(l.word)),
      ...(isMarked(tags) ? { marked: true as const } : {}),
    };
  }
  if (gloss === undefined) return { kind: "skip", reason: "no-gloss" };
  if (glossPath(rules, sense).length === 0) {
    return { kind: "skip", reason: "placeholder" };
  }
  const target = pointerTarget(rules, sense);
  if (target !== undefined) {
    return { kind: "link", targets: [lookupKey(target)], pointer: true };
  }
  return { kind: "gloss", gloss };
};

/** Normalized forms to index for a lemma, declined participles apart, and how many raw forms were dropped. */
const collectForms = (
  rules: LanguageRules,
  lemma: string,
  rawForms: ReadonlyArray<WiktextractForm>,
  pos: string,
): {
  readonly forms: ReadonlyArray<string>;
  readonly participles: ReadonlyArray<string>;
  readonly dropped: number;
} => {
  // Tables only of a historical stage (`historicalTables`: Japanese
  // `ja-conj-bungo`, Classical) keep a formless line formless, though the
  // grammar file lists the word: Classical `ず`'s table spells `な`, `に`,
  // `ね`, `ぬ`. `たい` keeps its modern table.
  const templates = rawForms.flatMap((form) =>
    (form.tags ?? []).includes("inflection-template") ? [form.form] : [],
  );
  const historical =
    templates.length > 0 &&
    templates.every((name) => (rules.historicalTables ?? []).includes(name));
  const formRules: LanguageRules = historical
    ? { ...rules, grammarWords: new Set() }
    : rules;
  const lemmaKey = lookupKey(lemma);
  const forms = new Set<string>();
  const participles = new Set<string>();
  let dropped = 0;
  // A table whose every cell is a dash (Ukrainian `монета`), not a missing
  // table: without one, the headword line holds other words too (German `der`
  // for `CIA`), except in languages whose words have no tables
  // (`headwordInflections`: French `structure`, plural `structures`).
  const table = rawForms.filter((form) => form.source !== undefined);
  const noTable =
    table.length > 0
      ? !table.some((form) => keepForm(formRules, lemma, form))
      : rules.headwordInflections === true;
  // The cells (tag sets) that have a form without stress marks already, so
  // a marked variant beside it (`vòi` next to `vuoi`) gets no unmarked twin.
  const cell = (form: WiktextractForm) =>
    [...(form.tags ?? [])].sort().join(" ");
  const unmarkedCells = new Set(
    rules.unmarkedStressForms
      ? rawForms
          .filter((form) => {
            const key = lookupKey(form.form);
            return withoutInnerStress(key) === key;
          })
          .map(cell)
      : [],
  );
  for (const form of rawForms) {
    if (!keepForm(formRules, lemma, form, noTable, pos)) {
      dropped++;
      continue;
    }
    const key = lookupKey(form.form);
    const keys =
      rules.unmarkedStressForms && !unmarkedCells.has(cell(form))
        ? [...new Set([key, withoutInnerStress(key)])]
        : [key];
    for (const spelling of keys) {
      if (spelling !== lemmaKey) forms.add(spelling);
      for (const declined of participleForms(
        rules,
        spelling,
        form.tags ?? [],
      )) {
        (rules.participleDeclension?.onlyNew ? participles : forms).add(
          declined,
        );
      }
    }
  }
  return {
    forms: [...forms],
    participles: [...participles].filter(
      (form) => !forms.has(form) && form !== lemmaKey,
    ),
    dropped,
  };
};

/**
 * The declined forms of an adjectival participle the table lists in one form
 * only (`wymagany` -> `wymaganego`, `wymaganej`; `ausgelegt` ->
 * `ausgelegte`), for a language with `participleDeclension`.
 */
const participleForms = (
  rules: LanguageRules,
  key: string,
  tags: ReadonlyArray<string>,
): ReadonlyArray<string> => {
  const declension = rules.participleDeclension;
  if (
    declension === undefined ||
    !declension.tags.every((tag) => tags.includes(tag)) ||
    !key.endsWith(declension.ending) ||
    /\s/u.test(key)
  ) {
    return [];
  }
  const stem = key.slice(0, key.length - declension.ending.length);
  return declension.endings.map((ending) => stem + ending);
};

const isDegreeForm = (form: WiktextractForm): boolean =>
  form.tags?.some((tag) => tag === "comparative" || tag === "superlative") ??
  false;

/** Forms the table only ever tags comparative or superlative, with the degree when only one. */
const degreeOnlyForms = (
  forms: ReadonlyArray<WiktextractForm>,
): ReadonlyArray<DegreeForm> => {
  const plain = new Set(
    forms
      .filter((form) => !isDegreeForm(form))
      .map((form) => lookupKey(form.form)),
  );
  const degrees = new Map<string, Set<Degree>>();
  for (const form of forms.filter(isDegreeForm)) {
    const key = lookupKey(form.form);
    if (plain.has(key)) continue;
    const found = degrees.get(key) ?? new Set<Degree>();
    for (const tag of form.tags ?? []) {
      if (tag === "comparative" || tag === "superlative") found.add(tag);
    }
    degrees.set(key, found);
  }
  return [...degrees].map(([form, found]) =>
    found.size === 1 ? { form, degree: [...found][0]! } : { form },
  );
};

/**
 * The grammar of a noun or verb line: what the word's own tags, its canonical
 * form's tags (Russian) and the tags every sense shares (German, Polish) say.
 * A tag on only some senses describes those senses, not the word (`Apfel` is
 * not plural-only because one sense is).
 */
const lineFeatures = (
  rules: LanguageRules,
  raw: WiktextractEntry,
  pos: UdPos,
): string | undefined => {
  // The shared tags for nouns and verbs; a language's own for adjectives
  // too (a Japanese な-adjective), not for suffixes and other lines, where a
  // tag can mean something else (`-na` on the imperative `な` is its
  // romanization).
  const sharedTags = FEATURE_POS.has(pos);
  const own = sharedTags || pos === "ADJ" ? (rules.featureTags ?? {}) : {};
  if (!sharedTags && Object.keys(own).length === 0) return undefined;
  const senses = (raw.senses ?? []).filter(
    (sense) =>
      !sense.tags?.includes("form-of") && !sense.tags?.includes("alt-of"),
  );
  const common = senses.reduce<ReadonlySet<string> | undefined>(
    (common, sense) => {
      const tags = new Set(sense.tags ?? []);
      return common === undefined
        ? tags
        : new Set([...common].filter((tag) => tags.has(tag)));
    },
    undefined,
  );
  const canonical = (raw.forms ?? [])
    .filter((form) => form.tags?.includes("canonical"))
    .flatMap((form) => form.tags ?? []);
  return formatFeatures(
    featuresOfTags(
      [...(raw.tags ?? []), ...canonical, ...(common ?? [])],
      own,
      sharedTags,
    ),
  );
};

const VALENCY = /\b(?:transitive|intransitive|ambitransitive|ditransitive)\b/u;

/** A label item that makes a sense reflexive without naming its particle. */
const BARE_REFLEXIVE = /^(?:(?:dative|accusative) )?reflexive$/u;

/**
 * The particle of a sense Wiktionary labels "(reflexive with się, ...)":
 * `się`, `sobie`; or, with `reflexiveParticle`, of one labelled only
 * "(reflexive, ...)" (French `se`). Undefined for other senses, and for a
 * bare `reflexive` without the setting, which doesn't say which particle,
 * or of a word that is no verb.
 * A label that also names a valency means the plain verb too, and so does
 * "often reflexive".
 *
 * The first label on the path from the parent sense that says either
 * decides: a child's where its parent's says nothing (`to dress` >
 * `(reflexive) to get dressed`), and only for a particle a parent sense of
 * the page has (`pageParticles`). Alone, such a child makes a poor entry
 * (`venir` > `(reflexive, colloquial) to orgasm` would be all `venirse`
 * says, `te vienes conmigo` its first reading). A child going against its
 * parent is mostly a dialect's (Polish `bać się` > `(intransitive, Kalisz)
 * synonym of bać się`), so it stays with its parent.
 */
const reflexiveParticle = (
  rules: LanguageRules,
  sense: WiktextractSense,
  verb: boolean,
  pageParticles: ReadonlySet<string>,
): string | undefined => {
  const [parent, ...children] = sense.raw_glosses ?? [];
  const own =
    parent === undefined ? undefined : labelParticle(rules, parent, verb);
  if (own !== undefined) return own === PLAIN ? undefined : own;
  for (const gloss of children) {
    const said = labelParticle(rules, gloss, verb);
    if (said === undefined) continue;
    return said !== PLAIN && pageParticles.has(said) ? said : undefined;
  }
  return undefined;
};

/** The particles the parent senses of a page are labelled with. */
const parentParticles = (
  rules: LanguageRules,
  senses: ReadonlyArray<WiktextractSense>,
  verb: boolean,
): ReadonlySet<string> =>
  new Set(
    senses.flatMap((sense) => {
      const parent = sense.raw_glosses?.[0];
      const said =
        parent === undefined ? undefined : labelParticle(rules, parent, verb);
      return typeof said === "string" ? [said] : [];
    }),
  );

/** A label that makes a sense the plain verb's (`transitive`). */
const PLAIN = Symbol("plain");

/**
 * What a gloss's label says: the particle of a reflexive sense, `PLAIN` for
 * a valency ("(transitive, reflexive with się) to guard": the plain verb
 * means it too), or undefined for a label saying neither, or none.
 */
const labelParticle = (
  rules: LanguageRules,
  gloss: string,
  verb: boolean,
): string | typeof PLAIN | undefined => {
  const label = /^\(([^)]*)\)/u.exec(gloss)?.[1];
  if (label === undefined) return undefined;
  if (VALENCY.test(label)) return PLAIN;
  const named = /(?:^|,\s*)reflexive with (\p{L}+)(?:,|$)/u.exec(label)?.[1];
  // Of another word, "reflexive" says what it goes with (German `bei`
  // "(formal, reflexive) with, on"), not that it is a reflexive verb.
  if (named !== undefined || rules.reflexiveParticle === undefined || !verb) {
    return named;
  }
  return label.split(",").some((item) => BARE_REFLEXIVE.test(item.trim()))
    ? rules.reflexiveParticle
    : undefined;
};

/** The names of a line's categories (wiktextract gives strings or `{ name }`). */
const categoryNames = (raw: WiktextractEntry): ReadonlyArray<string> =>
  (raw.categories ?? []).flatMap((category) =>
    typeof category === "string"
      ? [category]
      : typeof category === "object" &&
          category !== null &&
          "name" in category &&
          typeof category.name === "string"
        ? [category.name]
        : [],
  );

/**
 * Join `words` to the word after them, eliding the last where
 * `reflexiveForms.elided` says (`se` + `est` -> `s'est`, `se` + `habiller`
 * -> `s'habiller`), unless `noElision` (`se hâter`).
 */
const joinElided = (
  rules: LanguageRules,
  words: string,
  next: string,
  noElision = false,
): string => {
  const spec = rules.reflexiveForms;
  const parts = words.split(" ");
  const last = parts.at(-1)!;
  const elided = spec?.elided[last];
  const first = next.normalize("NFC").charAt(0).toLowerCase();
  if (
    elided !== undefined &&
    !noElision &&
    first !== "" &&
    spec!.elidesBefore.includes(first)
  ) {
    return [...parts.slice(0, -1), `${elided}${next}`].join(" ");
  }
  return `${words} ${next}`;
};

/**
 * `before` (words, as `se est`) in front of `word`, each joined to the next
 * with `joinElided`: `s'est levé`, `nous nous levons`.
 */
const spellBefore = (
  rules: LanguageRules,
  before: string,
  word: string,
  noElision = false,
): string => {
  const [first, ...rest] = before.split(" ");
  const words = rest.reduce(
    (spelled, next) => joinElided(rules, spelled, next),
    first!,
  );
  return joinElided(rules, words, word, noElision);
};

/**
 * A reflexive entry's lemma: the verb with `particle` before or after it, or
 * written onto it (`suffix`: `levantar` -> `levantarse`, `porre` -> `porsi`
 * by `reflexiveForms.lemmaEndings`), onto a phrase's first word, its verb
 * (`sacar de la manga` -> `sacarse de la manga`).
 */
const reflexiveLemma = (
  rules: LanguageRules,
  particle: string,
  lemma: string,
  noElision: boolean,
): string => {
  switch (rules.reflexive) {
    case "suffix": {
      const [verb = "", ...rest] = lemma.split(" ");
      const fit = (rules.reflexiveForms?.lemmaEndings ?? []).find(([ending]) =>
        verb.endsWith(ending),
      );
      const spelled =
        fit === undefined
          ? `${verb}${particle}`
          : `${verb.slice(0, verb.length - fit[0].length)}${fit[1]}`;
      return [spelled, ...rest].join(" ");
    }
    case "before":
      return spellBefore(rules, particle, lemma, noElision);
    default:
      return `${lemma} ${particle}`;
  }
};

/**
 * `lemma` already has the reflexive `particle` where `reflexive` puts it
 * (`carcajearse`, `farsi carico`, `s'enfuir`, `se la péter`, `sich aus den
 * Fingern saugen`, `bać się`): the page is the reflexive, so its senses
 * labelled "(reflexive)" are its own, not a reflexive entry's of their own.
 */
const hasReflexiveParticle = (
  rules: LanguageRules,
  lemma: string,
  particle: string,
): boolean => {
  const words = lemma.split(" ");
  switch (rules.reflexive) {
    case "suffix":
      return words[0]!.endsWith(particle) && words[0]!.length > particle.length;
    case "before": {
      if (lemma.startsWith(`${particle} `)) return true;
      const elided = rules.reflexiveForms?.elided[particle];
      return (
        elided !== undefined &&
        lemma.startsWith(elided) &&
        lemma.length > elided.length
      );
    }
    default:
      return words.includes(particle);
  }
};

/**
 * The verb of a reflexive page (`se souvenir` -> `souvenir`, `alzarsi` ->
 * `alzar`), or undefined for a page that isn't one. With `reflexive =
 * "before"`, also an elided particle (`s'enfuir`).
 */
const reflexivePageVerb = (
  rules: LanguageRules,
  word: string,
): string | undefined => {
  const particle = rules.reflexiveParticle;
  if (particle === undefined || rules.reflexiveForms === undefined) {
    return undefined;
  }
  if (rules.reflexive === "suffix") {
    return word.endsWith(particle) && word.length > particle.length
      ? word.slice(0, -particle.length)
      : undefined;
  }
  if (rules.reflexive !== "before") return undefined;
  if (word.startsWith(`${particle} `)) return word.slice(particle.length + 1);
  const elided = rules.reflexiveForms.elided[particle];
  return elided !== undefined &&
    word.startsWith(elided) &&
    word.length > elided.length
    ? word.slice(elided.length)
    : undefined;
};

/**
 * A reflexive's forms with its pronoun, from its verb's table rows
 * (`reflexiveForms`): `rows` (`me lève`, `lève-toi`, `levántate`) and
 * `compound` (`s'est levé`). On a reflexive page (`se souvenir`, `alzarsi`)
 * the rows already have the pronoun, so only the compound tenses are
 * spelled, from its participle without the particle (`alzàtosi` ->
 * `alzàto`), and the rows with one of `pronouns` are kept (`mi àlzo`).
 * With `unmarkedStressForms`, each also without its inner stress marks.
 */
export const reflexiveTableForms = (
  rules: LanguageRules,
  rows: ReadonlyArray<WiktextractForm>,
  noElision: boolean,
  page = false,
): ReadonlyArray<string> => {
  const spec = rules.reflexiveForms;
  if (spec === undefined) return [];
  const spelled = new Set<string>();
  const add = (form: string) => {
    const key = lookupKey(form);
    spelled.add(key);
    if (rules.unmarkedStressForms) {
      spelled.add(key.split(" ").map(withoutInnerStress).join(" "));
    }
  };
  const has = (form: WiktextractForm, tags: ReadonlyArray<string>) =>
    tags.every((tag) => form.tags?.includes(tag) === true);
  for (const row of rows) {
    if (row.source === undefined) continue;
    const word = cleanWord(row.form);
    if (word === "" || word === "-" || word === "—") continue;
    const tags = row.tags ?? [];
    if (tags.includes("multiword-construction")) continue;
    // The rows `keepForm` drops for any form (`error-unrecognized-form`, an
    // older stage, another variety); not for having a space, as `me lève` has.
    if (
      tags.some((tag) => rules.untrustedFormTags?.includes(tag)) ||
      isHistorical(rules, tags) ||
      isOtherVariety(rules, tags)
    ) {
      continue;
    }
    const compound = spec.compound;
    if (compound !== undefined && has(row, compound.tags)) {
      const particle = rules.reflexiveParticle ?? "";
      const participle =
        page &&
        rules.reflexive === "suffix" &&
        particle !== "" &&
        word.endsWith(particle)
          ? word.slice(0, -particle.length)
          : word;
      if (!/\s/u.test(participle) && participle.endsWith(compound.ending)) {
        const stem = participle.slice(
          0,
          participle.length - compound.ending.length,
        );
        for (const before of compound.before) {
          for (const ending of compound.endings) {
            add(spellBefore(rules, before, stem + ending));
          }
        }
      }
    }
    if (page) {
      const [first, ...rest] = word.split(" ");
      if (rest.length > 0 && spec.pronouns.includes(first!)) add(word);
      continue;
    }
    if (/\s/u.test(word)) continue;
    const rule = spec.rows.find((r) => has(row, r.tags));
    if (rule === undefined) continue;
    if (rule.endings !== undefined) {
      if (rule.endings.some((ending) => word.endsWith(ending))) add(word);
      continue;
    }
    for (const before of rule.before) {
      add(spellBefore(rules, before, word, noElision));
    }
    for (const after of rule.after) add(`${word}${after}`);
  }
  return [...spelled];
};

/** Pure mapping of one wiktextract line (already known to be `rules.code`). */
export const transformEntry = (
  rules: LanguageRules,
  raw: WiktextractEntry,
  /** Sounds earlier lines of the same page gave (`readingSounds`). */
  earlierSounds: ReadonlySet<string> = new Set(),
  /** The reading an earlier line of this etymology got (`readingSounds`). */
  etymologyReading?: string,
): TransformResult => {
  const lemma = cleanWord(raw.word);
  const lemmaKey = lookupKey(lemma);
  /** Nothing from this line (but a soft redirect's targets). */
  const noEntry = (): TransformResult => ({
    entry: undefined,
    formOf: [],
    parentGlosses: [],
    skippedSenses: {
      archaic: 0,
      obsolete: 0,
      "historical-stage": 0,
      "other-variety": 0,
      "no-gloss": 0,
      placeholder: 0,
    },
    droppedForms: 0,
    ...(raw.pos === "soft-redirect" && lemma !== ""
      ? {
          redirect: {
            form: lemmaKey,
            targets: (raw.redirects ?? []).map(cleanWord),
          },
        }
      : {}),
  });
  // A page about a space (French has one for the narrow no-break space) has
  // no word to look up, nor a line the language skips (a kana's `syllable`,
  // a letter's `character` line; a noun that only names the letter is
  // skipped below, by the senses it keeps).
  if (
    raw.pos === "soft-redirect" ||
    lemma === "" ||
    rules.skippedPos?.includes(raw.pos)
  ) {
    return noEntry();
  }
  const added = addedToLemma(rules, raw);
  const shownLemma = rules.stressedLemmas
    ? stressedLemma(lemma, raw.forms ?? [])
    : lemma + added;
  const skippedSenses: Record<SkippedSenseReason, number> = {
    archaic: 0,
    obsolete: 0,
    "historical-stage": 0,
    "other-variety": 0,
    "no-gloss": 0,
    placeholder: 0,
  };
  const formOf: Array<FormOfLink> = [];
  const senses = makeSenseGroups();
  const historicalSenses = makeSenseGroups();
  /** particle (`undefined` for the bare word) -> its out-of-use senses */
  const outOfUse = new Map<
    string | undefined,
    { senses: ReturnType<typeof makeSenseGroups>; obsolete: boolean }
  >();
  /** `varieties.later` senses, after the others. */
  const laterSenses = makeSenseGroups();
  const parentGlosses = new Set<string>();
  const derived: Array<DerivedSense> = [];
  const labelledGlosses: LabelledGlosses = new Map();
  /** particle -> the reflexive senses with it, as an entry of their own */
  const reflexive = new Map<
    string,
    { senses: ReturnType<typeof makeSenseGroups>; derived: Array<DerivedSense> }
  >();

  const isVerb = toUdPos(raw.pos) === "VERB";
  const pageParticles =
    rules.reflexive === undefined
      ? new Set<string>()
      : parentParticles(rules, raw.senses ?? [], isVerb);
  for (const sense of raw.senses ?? []) {
    const outcome = classifySense(rules, lemma, sense);
    const named =
      rules.reflexive === undefined
        ? undefined
        : reflexiveParticle(rules, sense, isVerb, pageParticles);
    const particle =
      named !== undefined && hasReflexiveParticle(rules, lemma, named)
        ? undefined
        : named;
    let own = { senses, derived };
    if (
      particle !== undefined &&
      (outcome.kind === "gloss" || outcome.kind === "derived")
    ) {
      own = reflexive.get(particle) ?? {
        senses: makeSenseGroups(),
        derived: [],
      };
      reflexive.set(particle, own);
    }
    switch (outcome.kind) {
      case "skip": {
        skippedSenses[outcome.reason]++;
        if (!isLinkSense(rules, lemma, sense)) {
          senses.add(livingParents(rules, sense));
        }
        if (outcome.reason === "historical-stage") {
          if (!isLinkSense(rules, lemma, sense)) {
            historicalSenses.add(glossPath(rules, sense));
          }
        } else if (
          isKeptWhenAlone(rules, outcome.reason) &&
          // An archaic sense of a historical stage stays out.
          !isHistorical(rules, sense.tags) &&
          !isPureLink(rules, lemma, sense)
        ) {
          // A reflexive's old sense is no meaning of the bare verb.
          const old = outOfUse.get(particle) ?? {
            senses: makeSenseGroups(),
            obsolete: false,
          };
          old.obsolete ||= outcome.reason === "obsolete";
          old.senses.add(glossPath(rules, sense));
          outOfUse.set(particle, old);
        }
        break;
      }
      case "derived": {
        own.senses.add([outcome.gloss]);
        const bases = outcome.bases.filter((b) => b !== "" && b !== lemmaKey);
        if (bases.length > 0) own.derived.push({ gloss: outcome.gloss, bases });
        break;
      }
      case "link":
        for (const target of outcome.targets) {
          if (target !== "" && target !== lemmaKey) {
            formOf.push({
              form: lemmaKey,
              lemma: target,
              sourcePos: raw.pos,
              ...(outcome.pointer ? { pointer: true as const } : {}),
              ...(outcome.marked ? { marked: true as const } : {}),
            });
          }
        }
        break;
      case "gloss": {
        const path = labelled(
          rules,
          sense,
          glossPath(rules, sense),
          labelledGlosses,
        );
        for (const target of pointerParentTargets(rules, sense)) {
          const lemma = lookupKey(target);
          if (lemma !== lemmaKey) {
            formOf.push({
              form: lemmaKey,
              lemma,
              sourcePos: raw.pos,
              pointer: true,
            });
          }
        }
        path.slice(0, -1).forEach((parent) => parentGlosses.add(parent));
        const later =
          particle === undefined &&
          isLaterVariety(rules, sense.tags) &&
          !senses.groups.has(path[0] ?? "");
        (later ? laterSenses : own.senses).add(
          path,
          seeTargets(rules, outcome.gloss, sense.links ?? []).filter(
            (word) => lookupKey(word) !== lemmaKey,
          ),
        );
        break;
      }
    }
  }

  // With a suffix added, a table form must spell the word or its reading
  // (`勉強した`, `べんきょうした`): `カール`'s table also gives `し`, `しろ`.
  // The bare word stays a lemma (`bareLemma`).
  const reading =
    rubyReading(raw.word, raw.forms ?? []) ??
    taggedReading(rules, raw.forms ?? []) ??
    soundReading(rules, raw.sounds ?? [], earlierSounds, etymologyReading);
  const spellsWord = (form: WiktextractForm) => {
    // In either kana script: `ハッとした` of `はっと`.
    const key = hiragana(lookupKey(form.form));
    return (
      form.source === undefined ||
      key.startsWith(hiragana(lemmaKey)) ||
      (reading !== undefined && key.startsWith(hiragana(lookupKey(reading))))
    );
  };
  const rawForms = (raw.forms ?? []).filter(
    (form) => added === "" || spellsWord(form),
  );
  const collected = collectForms(rules, lemma, rawForms, raw.pos);
  const forms =
    added === ""
      ? collected.forms
      : collected.forms.filter(
          (form) => form !== lemmaKey && form !== lookupKey(shownLemma),
        );
  const dropped =
    collected.dropped + (raw.forms ?? []).length - rawForms.length;
  // `man` on the headword line of `Mann` ("obsolete"): the variant points here
  // only if it turns out to be no word of its own.
  for (const form of raw.forms ?? []) {
    if (!isMarkedAlternative(form, rules)) continue;
    const key = lookupKey(form.form);
    if (key !== "" && key !== lemmaKey && !/\s/.test(key)) {
      formOf.push({
        form: key,
        lemma: lemmaKey,
        sourcePos: raw.pos,
        marked: true,
      });
    }
  }
  const features = lineFeatures(rules, raw, toUdPos(raw.pos));
  const keepTableForm = (form: WiktextractForm) =>
    keepForm(rules, lemma, form, false, raw.pos);
  const tagged = taggedReadings(
    rules,
    lemma,
    raw.pos,
    rawForms,
    new Set(forms),
    keepTableForm,
  );
  const formReadings = [
    ...tableReadings(
      rules,
      lemma,
      raw.pos,
      rawForms,
      new Set(forms),
      features,
      keepTableForm,
    ),
    ...tagged,
  ];
  // A page without a table (`arhitektūra`) gets the forms `declensions`
  // spells, kept, like declined participles, only where no other entry has them.
  const participles = [
    ...collected.participles,
    ...(collected.forms.length === 0
      ? declinedForms(rules, lemma, toUdPos(raw.pos), parseFeatures(features))
      : []),
  ];
  const scriptForms = [
    ...new Set(
      (raw.forms ?? [])
        .filter((form) => isOtherScriptForm(rules, form))
        .map((form) => lookupKey(form.form))
        .filter((key) => key !== "" && key !== lemmaKey && !/\s/u.test(key)),
    ),
  ];
  // A reflexive's forms with its pronoun (`reflexiveForms`): spelled from
  // the verb's table for its reflexive senses (`me lève` of `lever`), or a
  // reflexive page's own compound tenses (`s'est souvenu`). The ones the
  // verb's table also has (`levántate`) are the reflexive's alone.
  const noElision =
    rules.reflexiveForms?.noElisionCategory !== undefined &&
    categoryNames(raw).includes(rules.reflexiveForms.noElisionCategory);
  const reflexivePage = isVerb && reflexivePageVerb(rules, lemma) !== undefined;
  const hasReflexive = [...reflexive.values()].some(
    (own) => own.senses.groups.size > 0,
  );
  const pronounForms =
    isVerb && hasReflexive && !reflexivePage
      ? reflexiveTableForms(rules, rawForms, noElision)
      : [];
  const pageForms = reflexivePage
    ? reflexiveTableForms(rules, rawForms, noElision, true)
    : [];
  const verbForms =
    pronounForms.length > 0
      ? forms.filter((form) => !pronounForms.includes(form))
      : forms;
  const makeEntry = (
    entrySenses: ReadonlyArray<ImportSense>,
    derivedSenses: ReadonlyArray<DerivedSense>,
    particle?: string,
  ): ImportEntry => ({
    lemma:
      particle === undefined
        ? shownLemma
        : reflexiveLemma(rules, particle, shownLemma, noElision),
    page: lemma,
    pos: toUdPos(raw.pos),
    sourcePos: isLetterName(lemma, entrySenses) ? LETTER_NAME_POS : raw.pos,
    etymology: toEtymology(raw.etymology_number),
    senses: entrySenses,
    pronunciations: pickPronunciations(
      rules,
      raw.sounds ?? [],
      withAdded(reading, added),
    ),
    // A reflexive entry is found by the verb's forms, the verb itself included.
    forms:
      particle === undefined
        ? verbForms
        : [...new Set([lemmaKey, ...verbForms])],
    ...(particle !== undefined && pronounForms.length > 0
      ? { reflexiveForms: pronounForms }
      : particle === undefined && pageForms.length > 0
        ? { reflexiveForms: pageForms }
        : {}),
    derived: derivedSenses,
    verbalNouns: (raw.forms ?? [])
      .filter(isVerbalNounForm)
      .map((form) => lookupKey(form.form)),
    degreeForms: degreeOnlyForms(raw.forms ?? []),
    ...(participles.length > 0 ? { participleForms: participles } : {}),
    // A reflexive verb's forms are the verb's, and so are their tenses
    // (`lubiła` is past of `lubić się` too); cases belong to the bare verb.
    ...(particle === undefined && formReadings.length > 0
      ? { formReadings }
      : particle !== undefined && tagged.length > 0
        ? { formReadings: tagged }
        : {}),
    ...(features !== undefined ? { features } : {}),
    ...(particle !== undefined ? { reflexiveOf: shownLemma } : {}),
    ...(added !== "" ? { bareLemma: lemma } : {}),
    ...(scriptForms.length > 0 ? { scriptForms } : {}),
    ...(toUdPos(raw.pos) === "VERB" &&
    (raw.forms ?? []).some((form) => form.tags?.includes("present"))
      ? { conjugates: true as const }
      : {}),
  });

  const reflexiveEntries = [...reflexive].flatMap(([particle, own]) =>
    own.senses.groups.size > 0
      ? [makeEntry(own.senses.senses(), own.derived, particle)]
      : [],
  );
  const withReflexive = reflexiveEntries.length > 0 ? { reflexiveEntries } : {};
  // A language that skips letter names skips them in every entry it keeps,
  // an out-of-use or historical one too (`makeEntry` labels them).
  const keptPos = (entry: ImportEntry) =>
    !(
      entry.sourcePos === LETTER_NAME_POS &&
      rules.skippedPos?.includes(LETTER_NAME_POS) === true
    );
  const outOfUseEntries = [...outOfUse]
    .flatMap(([particle, old]): ReadonlyArray<ImportEntry> =>
      old.senses.groups.size === 0
        ? []
        : [
            {
              ...makeEntry(old.senses.senses(), [], particle),
              ...(old.obsolete ? {} : { archaicOnly: true as const }),
            },
          ],
    )
    .filter(keptPos);
  const historicalEntry =
    historicalSenses.groups.size > 0
      ? makeEntry(historicalSenses.senses(), [])
      : undefined;
  const withOutOfUse = outOfUseEntries.length > 0 ? { outOfUseEntries } : {};

  if (
    senses.groups.size === 0 &&
    laterSenses.groups.size === 0 &&
    reflexiveEntries.length === 0
  ) {
    // No entry here, so this word's table belongs to the word it points at.
    const targets = new Map(dedupeLinks(formOf).map((l) => [l.lemma, l]));
    const tableLinks = forms.flatMap((form) =>
      [...targets.values()]
        .filter((link) => link.lemma !== form)
        .map((link) => ({ ...link, form })),
    );
    const sounds = pickPronunciations(
      rules,
      raw.sounds ?? [],
      withAdded(reading, added),
    );
    return {
      entry: undefined,
      ...(sounds.length > 0
        ? {
            formOfSounds: {
              form: lemmaKey,
              pos: toUdPos(raw.pos),
              pronunciations: sounds,
            },
          }
        : {}),
      ...(historicalEntry !== undefined && keptPos(historicalEntry)
        ? { historicalEntry }
        : {}),
      ...withOutOfUse,
      formOf: dedupeLinks([...formOf, ...tableLinks]),
      parentGlosses: [...parentGlosses],
      skippedSenses,
      droppedForms: dropped,
      // A page of no meaning that points elsewhere, as a soft redirect does,
      // though its line has a part of speech (Chinese `说`, a `character`
      // line pointing at `說`). Only in a language written in two scripts:
      // Japanese has such lines too (`いみ` -> `意味`, but also `39` ->
      // `未来`), not yet checked.
      ...((raw.redirects ?? []).length > 0 &&
      (rules.otherScriptTags ?? []).length > 0
        ? {
            redirect: {
              form: lemmaKey,
              targets: (raw.redirects ?? []).map(cleanWord),
            },
          }
        : {}),
    };
  }

  // A noun that only names its letter (`letter-name`, as `makeEntry` tells
  // by its first kept sense), for a language that skips them.
  if (
    rules.skippedPos?.includes(LETTER_NAME_POS) === true &&
    isLetterName(
      lemma,
      senses.groups.size > 0 ? senses.senses() : laterSenses.senses(),
    )
  ) {
    return noEntry();
  }

  const links = dedupeLinks(formOf);
  const reflexiveSpelled =
    senses.groups.size > 0 && toUdPos(raw.pos) === "VERB"
      ? suffixReflexive(rules, lemma, raw.forms ?? [], raw.pos)
      : undefined;
  const ofVerb = `reflexive of ${shownLemma}`;
  // A spelled word's entry: the rule's gloss and the base's meanings.
  const spelledEntry = (word: SpelledWord, base: string): ImportEntry => {
    const { rule } = word;
    const gloss = `${rule.gloss} ${base}`;
    const {
      features: _features,
      scriptForms: _scriptForms,
      bareLemma: _bareLemma,
      ...entry
    } = makeEntry(
      // The base is a link unless the entry shows the base itself.
      [{ glosses: [gloss], see: rule.meanings === "same" ? [] : [base] }],
      rule.meanings === "link"
        ? []
        : [
            {
              gloss,
              bases: [lookupKey(base)],
              ...(rule.meanings === "same" ? { style: rule.meanings } : {}),
            },
          ],
    );
    const own = formatFeatures(
      Object.fromEntries(
        Object.entries(rule.features).map(([name, value]) => [name, [value]]),
      ),
    );
    return {
      ...entry,
      lemma: rule.showsBase ? base : word.lemma,
      pos: rule.pos as UdPos,
      sourcePos: rule.pos.toLowerCase(),
      pronunciations: [],
      forms: rule.showsBase
        ? [lookupKey(word.lemma), ...word.forms]
        : word.forms,
      verbalNouns: [],
      degreeForms: [],
      participleForms: [],
      spelledFrom: {
        base,
        pos: rule.of,
        ...(own !== undefined ? { features: own } : {}),
        plain: plainForms(raw.forms ?? []),
      },
      ...(rule.showsBase ? { formsOnly: true as const } : {}),
      ...(own !== undefined ? { features: own } : {}),
    };
  };
  const bases: ReadonlyArray<readonly [DerivationBase, string]> =
    senses.groups.size === 0
      ? []
      : [
          [
            {
              lemma,
              pos: toUdPos(raw.pos),
              features: parseFeatures(features),
              rows: raw.forms ?? [],
            },
            shownLemma,
          ],
          ...(reflexiveSpelled === undefined
            ? []
            : [
                [
                  {
                    lemma: reflexiveSpelled.lemma,
                    pos: "VERB",
                    features: {},
                    rows: [],
                  },
                  reflexiveSpelled.lemma,
                ] as const,
              ]),
        ];
  const spelled = bases.flatMap(([base, shown]) =>
    derivedWords(rules, base).map((word) => spelledEntry(word, shown)),
  );
  return {
    ...(spelled.length > 0 ? { derivedWords: spelled } : {}),
    entry:
      senses.groups.size > 0
        ? makeEntry([...senses.senses(), ...laterSenses.senses()], derived)
        : undefined,
    ...(reflexiveSpelled !== undefined
      ? {
          suffixReflexive: {
            ...makeEntry(
              [{ glosses: [ofVerb], see: [shownLemma] }],
              [{ gloss: ofVerb, bases: [lemmaKey] }],
            ),
            lemma: reflexiveSpelled.lemma,
            forms: reflexiveSpelled.forms,
            sharedForms: reflexiveSpelled.shared,
            pronunciations: [],
            verbalNouns: [],
            degreeForms: [],
            participleForms: [],
          },
        }
      : {}),
    ...(senses.groups.size === 0 && laterSenses.groups.size > 0
      ? { laterEntry: makeEntry(laterSenses.senses(), derived) }
      : {}),
    ...withReflexive,
    ...withOutOfUse,
    formOf: links,
    parentGlosses: [...parentGlosses],
    skippedSenses,
    droppedForms: dropped,
  };
};

/**
 * A verb's reflexive spelled with a suffix (`reflexiveSuffix`): the reflexive
 * infinitive (`sākt` -> `sākties`) and the forms the rules spell from the
 * table rows kept as forms (`sāka` -> `sākās`, `sāk` -> `sākas`). Undefined
 * for a language without the rules, or a verb its infinitive rule doesn't fit,
 * such as one that is already reflexive (`smieties`).
 */
export const suffixReflexive = (
  rules: LanguageRules,
  lemma: string,
  forms: ReadonlyArray<WiktextractForm>,
  pos: string,
):
  | {
      readonly lemma: string;
      readonly forms: ReadonlyArray<string>;
      /** Those of `forms` the reflexive gets even when another entry has them. */
      readonly shared: ReadonlyArray<string>;
    }
  | undefined => {
  const spec = rules.reflexiveSuffix;
  if (spec === undefined || !lemma.endsWith(spec.infinitive.ending)) {
    return undefined;
  }
  const reflexiveLemma =
    lemma.slice(0, lemma.length - spec.infinitive.ending.length) +
    spec.infinitive.reflexive;
  const shared: Array<string> = [];
  const spelled = forms.flatMap((form) => {
    if (
      form.source === undefined ||
      !keepForm(rules, lemma, form, false, pos)
    ) {
      return [];
    }
    const word = cleanWord(form.form);
    const tags = form.tags ?? [];
    const rule = spec.rules.find(
      (r) => r.tags.every((t) => tags.includes(t)) && word.endsWith(r.ending),
    );
    if (rule === undefined) return [];
    const reflexive = lookupKey(
      word.slice(0, word.length - rule.ending.length) + rule.reflexive,
    );
    if (rule.keepsShared === true) shared.push(reflexive);
    return [reflexive];
  });
  const key = lookupKey(reflexiveLemma);
  return {
    lemma: reflexiveLemma,
    forms: [...new Set(spelled)].filter((form) => form !== key),
    shared: [...new Set(shared)].filter((form) => form !== key),
  };
};

/**
 * What `lemmaSuffixes` adds to this line's lemma (`する` for a `ja-verb-suru`
 * line), or "" when nothing is, or the word already ends with it (`以てする`).
 */
const addedToLemma = (rules: LanguageRules, raw: WiktextractEntry): string => {
  const suffixes = rules.lemmaSuffixes ?? {};
  const added =
    (raw.head_templates ?? [])
      .map((template) => suffixes[template.name])
      .find((suffix) => suffix !== undefined) ?? "";
  return raw.word.endsWith(added) ? "" : added;
};

/** A reading with the added suffix, when the suffix is kana and so its own reading. */
const withAdded = (
  reading: string | undefined,
  added: string,
): string | undefined =>
  reading === undefined || !/^[\p{scx=Hiragana}\p{scx=Katakana}]*$/u.test(added)
    ? reading
    : reading + added;

/** Combining acute and grave, the stress marks of Russian and other Cyrillic dictionaries. */
const STRESS_MARKS = /[\u0300\u0301]/gu;

/**
 * The first `canonical` headword form that is `lemma` with stress marks
 * (`соба́ка`), or `lemma` itself. A canonical form that differs otherwise
 * (`к (k)`, a stray mark after a space) is not the lemma.
 */
const stressedLemma = (
  lemma: string,
  forms: ReadonlyArray<WiktextractForm>,
): string => {
  for (const form of forms) {
    if (!(form.tags ?? []).includes("canonical")) continue;
    const written = cleanWord(form.form);
    const plain = written
      .normalize("NFD")
      .replace(STRESS_MARKS, "")
      .normalize("NFC");
    if (plain === lemma && written !== lemma) return written;
  }
  return lemma;
};

/**
 * `entries.source_pos` of a one-letter noun about the letter: its first sense
 * names it (Russian `а` "the name of the Cyrillic letter А", then "the sound
 * expressed by the letter", "the first item in a list"). Lookups rank it with
 * the letter entries, after the word (`а` "but, and").
 */
export const LETTER_NAME_POS = "letter-name";

const LETTER_NAME = /^the name of the .*\bletter\b/i;

const isLetterName = (
  lemma: string,
  senses: ReadonlyArray<ImportSense>,
): boolean =>
  [...lemma].length === 1 && LETTER_NAME.test(senses[0]?.glosses[0] ?? "");

/** How weak a link is: a pointer or a marked spelling is weaker than a plain link. */
const weakness = (link: FormOfLink): number =>
  (link.pointer ? 1 : 0) + (link.marked ? 1 : 0);

/** One link per form and lemma; the strongest link to the same word wins. */
const dedupeLinks = (links: ReadonlyArray<FormOfLink>) => {
  if (links.length < 2) return links;
  const byKey = new Map<string, FormOfLink>();
  for (const link of links) {
    const k = `${link.form}\u0000${link.lemma}`;
    const seen = byKey.get(k);
    if (seen === undefined || weakness(link) < weakness(seen)) {
      byKey.set(k, link);
    }
  }
  return [...byKey.values()];
};
