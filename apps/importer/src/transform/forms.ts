import {
  featuresOfTags,
  FEATURE_POS,
  formatFeatures,
} from "@dict/core/features";
import { lookupKey } from "@dict/core/lookupKey";
import type { UdPos } from "@dict/core/schema";
import type { LanguageRules } from "./languages.ts";
import { withoutInnerStress } from "./stress.ts";
import { keepForm, keepVerbalNoun, type Degree } from "./rules.ts";
import {
  categoryNames,
  type WiktextractEntry,
  type WiktextractForm,
} from "../source/wiktextract.ts";
import type { DegreeForm } from "./types.ts";
import { parseFeatures } from "@dict/core/features";
import { hiragana } from "@dict/core/kana";
import { declinedForms } from "./derivedWords.ts";
import {
  type FormReading,
  type MarkedReading,
  markedReadings,
  tableReadings,
  taggedReadings,
} from "./formGrammar.ts";
import {
  isMarkedAlternative,
  isOtherScriptForm,
  isOutOfUseInflection,
} from "./rules.ts";
import type { FormOfLink, Line } from "./types.ts";
import { participleForms, verbalNounForms } from "./participles.ts";

/** A line's forms from its table and headword line, and the grammar its entry has. */

/** Normalized forms to index for a lemma, declined participles apart, the raw forms they are from, and how many were dropped. */
const collectForms = (
  rules: LanguageRules,
  lemma: string,
  rawForms: ReadonlyArray<WiktextractForm>,
  pos: string,
): {
  readonly forms: ReadonlyArray<string>;
  readonly participles: ReadonlyArray<string>;
  readonly kept: ReadonlySet<WiktextractForm>;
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
  const kept = new Set<WiktextractForm>();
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
    kept.add(form);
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
    kept,
    dropped,
  };
};

const isDegreeForm = (form: WiktextractForm): boolean =>
  form.tags?.some((tag) => tag === "comparative" || tag === "superlative") ??
  false;

/** Forms the table only ever tags comparative or superlative, with the degree when only one. */
export const degreeOnlyForms = (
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
 * not plural-only because one sense is). A noun's categories say the rest
 * (`featureCategories`), its senses' too: Wiktionary's extract puts some there.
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
  const ownSenses = (raw.senses ?? []).filter(
    (sense) =>
      !sense.tags?.includes("form-of") && !sense.tags?.includes("alt-of"),
  );
  // A noun that is only named by another (`amiga` "female equivalent of
  // amigo", `moto` "clipping of motocicleta") has its gender on that sense,
  // and no article without it. Not an abbreviation or another spelling.
  const senses =
    ownSenses.length === 0 && pos === "NOUN" && rules.articles !== undefined
      ? (raw.senses ?? []).filter(
          ({ tags }) => tags?.includes("form-of") || tags?.includes("clipping"),
        )
      : ownSenses;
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
  const categories = rules.featureCategories ?? {};
  const named =
    pos === "NOUN" && Object.keys(categories).length > 0
      ? [raw, ...(raw.senses ?? [])].flatMap(categoryNames)
      : [];
  const unusual = pos === "NOUN" ? unusualGender(raw) : undefined;
  return formatFeatures({
    ...featuresOfTags(
      [
        ...[...(raw.tags ?? []), ...canonical, ...(common ?? [])].filter(
          (tag) => tag !== unusual,
        ),
        ...(rules.untaggedPlurals === true &&
        pos === "NOUN" &&
        isUntaggedPlural(raw, common)
          ? ["plural-only"]
          : []),
      ],
      own,
      sharedTags,
    ),
    ...featuresOfTags(named, categories, false),
  });
};

/** Tags of a noun that is no person, whatever else its page is about (`chłopiec` "part of a spinning wheel"). */
const THING_TAGS = ["inanimate", "animal-not-person"];

/**
 * Whether the line is a noun or a name for a person (`import.people`), by its
 * first sense: Polish masculine nouns have a tag for it (`kolega`), women and
 * names only categories (`siostra`, `Anna`).
 */
export const isPerson = (
  { people }: LanguageRules,
  raw: WiktextractEntry,
  pos: UdPos,
): boolean => {
  if (people === undefined || (pos !== "NOUN" && pos !== "PROPN")) return false;
  const tags = new Set([...(raw.tags ?? []), ...(raw.senses?.[0]?.tags ?? [])]);
  if (people.tag !== undefined && tags.has(people.tag)) return true;
  return (
    !THING_TAGS.some((tag) => tags.has(tag)) &&
    [raw, ...(raw.senses ?? [])]
      .flatMap(categoryNames)
      .some((name) => people.categories.includes(name))
  );
};

const GENDER_TAGS: Readonly<Record<string, string>> = {
  m: "masculine",
  f: "feminine",
  n: "neuter",
};

/**
 * The tag of a second gender the headword line marks as unusual, in brackets:
 * `fin m or (archaic) f`, `légume m or (Louisiana) f`. The noun is learned
 * with the first alone (`el fin`, not `el/la fin`).
 */
const unusualGender = (raw: WiktextractEntry): string | undefined => {
  for (const { expansion } of raw.head_templates ?? []) {
    const [, first, second] =
      / ([mfn])(?:,| or|, or) \([^)]*\) ([mfn])(?!\p{L})/u.exec(
        expansion ?? "",
      ) ?? [];
    if (second !== undefined && second !== first) return GENDER_TAGS[second];
  }
  return undefined;
};

const WORD = /^\p{L}{2,}$/u;

/**
 * Whether a noun is plural-only though no tag says so
 * (`import.untaggedPlurals`): its line lists no plural, and its senses are all
 * plural (`spaghetti`), or it is another word's plural too (`soldi`), which
 * the headword line may be all that says (`dati`, a "noun form"). A noun that
 * is the same in the plural is not one.
 */
const isUntaggedPlural = (
  raw: WiktextractEntry,
  common: ReadonlySet<string> | undefined,
): boolean =>
  raw.forms?.some((form) => form.tags?.includes("plural")) !== true &&
  common?.has("invariable") !== true &&
  (common?.has("plural") === true ||
    raw.head_templates?.some(
      ({ args }) =>
        (args as Record<string, unknown> | undefined)?.["2"] === "noun form",
    ) === true ||
    raw.senses?.some(
      ({ tags }) => tags?.includes("form-of") && tags.includes("plural"),
    ) === true);

/**
 * A row of the headword line that is the headword itself, not a form: how it
 * is said, one row for each way (`за́вжди`, `завжди́`).
 */
const spellsHeadword = (
  lemmaKey: string,
  { form, source, tags = [] }: WiktextractForm,
): boolean =>
  source === undefined &&
  tags.some((tag) => tag === "canonical" || tag === "alternative") &&
  lookupKey(form) === lemmaKey;

/** What `readForms` finds in a line's forms. */
export type LineForms = {
  /** The table rows read, those that spell the word when something is added to it. */
  readonly rawForms: ReadonlyArray<WiktextractForm>;
  /** The forms the entry is found by. */
  readonly forms: ReadonlyArray<string>;
  readonly dropped: number;
  /** Variants on the headword line marked as such (`man` of `Mann`), pointing here. */
  readonly alternatives: ReadonlyArray<FormOfLink>;
  /** The grammar the line's tags give the entry (`formatFeatures`). */
  readonly features: string | undefined;
  /** What each form is in the grammar, from tags (`taggedReadings`). */
  readonly tagged: ReadonlyArray<FormReading>;
  /** ... from the table and from tags. */
  readonly formReadings: ReadonlyArray<FormReading>;
  readonly participles: ReadonlyArray<string>;
  /** How the forms and the lemma are said (`markedReadings`). */
  readonly marked: ReadonlyArray<MarkedReading>;
  /** The word written in the language's other script (`otherScriptTags`). */
  readonly scriptForms: ReadonlyArray<string>;
};

/**
 * A table's locative without the preposition some tables write before it:
 * Russian `в саду́` is `саду́`, a form of its own beside the dative `са́ду`.
 */
const withoutPreposition = (
  lemma: string,
  form: WiktextractForm,
): WiktextractForm => {
  if (form.source === undefined || !form.tags?.includes("locative")) {
    return form;
  }
  const word = /^\p{L}{1,2} (\S+)$/u.exec(form.form.trim())?.[1];
  return word === undefined || /\s/u.test(lemma)
    ? form
    : { ...form, form: word };
};

/**
 * The line's forms: those its entry is found by, the readings of each form
 * in the grammar, declined participles, spellings in the other script, and
 * variants that point here. With a suffix added (`addedToLemma`), a table
 * form must spell the word or its `reading` (`勉強した`, `べんきょうした`):
 * `カール`'s table also gives `し`, `しろ`. The bare word stays a lemma
 * (`bareLemma`).
 */
export const readForms = (
  rules: LanguageRules,
  line: Line,
  reading: string | undefined,
): LineForms => {
  const { raw, lemma, lemmaKey, added, shownLemma } = line;
  const spellsWord = (form: WiktextractForm) => {
    // In either kana script: `ハッとした` of `はっと`.
    const key = hiragana(lookupKey(form.form));
    return (
      form.source === undefined ||
      key.startsWith(hiragana(lemmaKey)) ||
      (reading !== undefined && key.startsWith(hiragana(lookupKey(reading))))
    );
  };
  const rawForms = (raw.forms ?? [])
    .map((form) => withoutPreposition(lemma, form))
    .filter((form) => added === "" || spellsWord(form));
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
  const alternatives: Array<FormOfLink> = [];
  for (const form of raw.forms ?? []) {
    if (!isMarkedAlternative(form, rules, raw.pos)) continue;
    const key = lookupKey(form.form);
    if (key !== "" && key !== lemmaKey && !/\s/.test(key)) {
      alternatives.push({
        form: key,
        lemma: lemmaKey,
        sourcePos: raw.pos,
        marked: true,
        ...(isOutOfUseInflection(rules, form.tags ?? [], raw.pos)
          ? { outOfUse: true as const }
          : {}),
      });
    }
  }
  const features = lineFeatures(rules, raw, line.pos);
  const keepTableForm = (form: WiktextractForm) =>
    keepForm(rules, lemma, form, false, raw.pos);
  // The noun made from a verb is no form of it, but the verb answers for it
  // where it has no entry, its declined forms too (`verbalNounDeclension`),
  // and then the label says what it is.
  const nouns = new Map(
    rules.verbalNounDeclension === undefined
      ? []
      : rawForms
          .filter((form) => keepVerbalNoun(rules, lemma, form, raw.pos))
          .map((form) => [form, lookupKey(form.form)] as const),
  );
  const nounForms = [...nouns].flatMap(([{ tags }, key]) =>
    verbalNounForms(rules, key, tags ?? []),
  );
  const tagged = taggedReadings(
    rules,
    lemma,
    raw.pos,
    rawForms,
    new Set([...forms, ...nouns.values(), ...nounForms]),
    (form) => nouns.has(form) || keepTableForm(form),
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
  const marked = markedReadings(
    rules,
    raw.pos,
    rawForms,
    new Set([...forms, lemmaKey]),
    features,
    (form) => collected.kept.has(form) || spellsHeadword(lemmaKey, form),
  );
  // A page without a table (`arhitektūra`) gets the forms `declensions`
  // spells, kept, like declined participles, only where no other entry has them.
  const participles = [
    ...collected.participles,
    ...nounForms,
    ...(collected.forms.length === 0
      ? declinedForms(rules, lemma, line.pos, parseFeatures(features))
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
  return {
    rawForms,
    forms,
    dropped,
    alternatives,
    features,
    tagged,
    formReadings,
    participles,
    marked,
    scriptForms,
  };
};
