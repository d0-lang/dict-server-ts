import type { UdPos } from "./schema.ts";

/**
 * Grammar a learner needs with a headword (a noun's gender, a verb's aspect),
 * as Universal Dependencies features (https://universaldependencies.org/u/feat/).
 * Stored in `entries.features` as a UD feature string, `Animacy=Anim|Gender=Masc`,
 * with several values of one feature joined by a comma (`Aspect=Imp,Perf`).
 * Mirrored in `spec/dictionary/features.json` (checked by `features.test.ts`).
 */
export const FEATURES = {
  Gender: ["Masc", "Fem", "Neut", "Com"],
  Animacy: ["Anim", "Inan"],
  Aspect: ["Imp", "Perf"],
  Number: ["Ptan"],
  // How a noun declines, where its lemma doesn't tell (UD's `NounClass` is
  // for noun classes, Bantu's; this is a language's declension): Latvian's
  // six declensions, and nouns used only in the genitive (`sešstāvu`
  // "six-storey"), reflexive nouns of three cases (`tikšanās` "meeting"),
  // and indeclinable ones (`kanu`).
  NounClass: [
    "Decl1",
    "Decl2",
    "Decl3",
    "Decl4",
    "Decl5",
    "Decl6",
    "GenOnly",
    "ReflDecl",
    "Indecl",
  ],
  // Not UD's: how a verb conjugates (a Japanese godan verb, a Latvian
  // 2nd-conjugation one), and whether it takes an object (UD's `Subcat`,
  // which some treebanks use), and a な-adjective.
  VerbClass: ["Godan", "Ichidan", "Conj1", "Conj2", "Conj3", "Irreg"],
  Subcat: ["Tran", "Intr"],
  AdjClass: ["Na"],
  // Words spelled from another by a rule (`import.derivedWords`): a verbal
  // noun (UD's `VerbForm`), a diminutive (UD's `Degree=Dim`).
  VerbForm: ["Vnoun"],
  Degree: ["Dim"],
  // Latvian's debitive, jā + the present (`jāiet` "must go"): UD's `Mood=Nec`.
  Mood: ["Nec"],
  // Not UD's, which splits a participle over `VerbForm`, `Tense` and `Voice`:
  // which participle, as one label. `Semi`: Baltic half-participles, which
  // agree with the subject (Latvian `-dams`); `Conv`: adverbial ones (`-ot`).
  Participle: ["PresAct", "PresPass", "PastAct", "PastPass", "Semi", "Conv"],
  // Not UD's: a noun made from a verb for who does it (Latvian `-tājs`).
  Derivation: ["Agent"],
  // Not UD's: whether an article elides before the word, where its first
  // letter doesn't tell (French mute h, `l'homme`, and aspirated h, `le
  // héros`). Never a label: `headword.elision` reads it.
  Elision: ["Elides", "NoElision"],
  // Not UD's: a noun or name for a person (Polish `kolega`, `siostra`), where
  // the language's file marks them (`import.people`). Never a label: a lookup
  // reads it to tell `wyjść za kolegę` "marry a colleague" from `za drzwi`
  // "out the door".
  Referent: ["Person"],
  // UD's `Style=Arch`: a word whose every sense Wiktionary labels archaic
  // (Polish `tuszyć` "to hope"). Lookups show it after the living words
  // that share its form (`tuszę`, also `tusza`).
  Style: ["Arch"],
} as const;

export type FeatureName = keyof typeof FEATURES;
export type Features = Partial<Record<FeatureName, ReadonlyArray<string>>>;

/** The label each value shows as, the same for every language (Wiktionary's abbreviations). */
export const FEATURE_LABELS: Readonly<Record<string, string>> = {
  Masc: "m",
  Fem: "f",
  Neut: "n",
  Com: "c",
  Anim: "anim",
  Inan: "inan",
  Imp: "impf",
  Perf: "pf",
  Ptan: "pl",
  Decl1: "1st decl",
  Decl2: "2nd decl",
  Decl3: "3rd decl",
  Decl4: "4th decl",
  Decl5: "5th decl",
  Decl6: "6th decl",
  GenOnly: "gen only",
  ReflDecl: "refl noun",
  Indecl: "indecl",
  Godan: "godan",
  Ichidan: "ichidan",
  Conj1: "1st conj",
  Conj2: "2nd conj",
  Conj3: "3rd conj",
  Irreg: "irregular",
  Tran: "vt",
  Intr: "vi",
  Na: "na-adj",
  Vnoun: "vn",
  Dim: "dim",
  Nec: "deb",
  PresAct: "pres act ptcp",
  PresPass: "pres pass ptcp",
  PastAct: "past act ptcp",
  PastPass: "past pass ptcp",
  Semi: "semi ptcp",
  Conv: "conv",
  Agent: "agent",
  Arch: "archaic",
};

/**
 * Parts of speech that get features from the shared tags: names don't need
 * grammar on the headword. A language's own tags (`featureTags`) give
 * features to adjectives too (a Japanese な-adjective).
 */
export const FEATURE_POS: ReadonlySet<UdPos> = new Set(["NOUN", "VERB"]);

/** wiktextract tags that give a feature, the same for every language. */
export const FEATURE_TAGS: Readonly<
  Record<string, readonly [FeatureName, string]>
> = {
  masculine: ["Gender", "Masc"],
  feminine: ["Gender", "Fem"],
  neuter: ["Gender", "Neut"],
  common: ["Gender", "Com"],
  animate: ["Animacy", "Anim"],
  // Polish masculine animals (not persons)
  "animal-not-person": ["Animacy", "Anim"],
  inanimate: ["Animacy", "Inan"],
  imperfective: ["Aspect", "Imp"],
  perfective: ["Aspect", "Perf"],
  "plural-only": ["Number", "Ptan"],
};

const NAMES = Object.keys(FEATURES) as Array<FeatureName>;

/**
 * The features `tags` give, values in `FEATURES` order: by the shared tags,
 * and by a language's own (`own`, which `shared: false` keeps alone).
 */
export const featuresOfTags = (
  tags: Iterable<string>,
  own: Readonly<Record<string, readonly [FeatureName, string]>> = {},
  shared = true,
): Features => {
  const found = new Map<FeatureName, Set<string>>();
  for (const tag of tags) {
    const feature = own[tag] ?? (shared ? FEATURE_TAGS[tag] : undefined);
    if (feature === undefined) continue;
    const [name, value] = feature;
    found.set(name, (found.get(name) ?? new Set()).add(value));
  }
  return Object.fromEntries(
    NAMES.flatMap((name) => {
      const values = found.get(name);
      return values === undefined
        ? []
        : [[name, FEATURES[name].filter((v) => values.has(v))]];
    }),
  );
};

/** The UD feature string of `features`, names sorted; undefined when empty. */
export const formatFeatures = (features: Features): string | undefined => {
  const parts = Object.keys(features)
    .sort()
    .flatMap((name) => {
      const values = features[name as FeatureName];
      return values === undefined || values.length === 0
        ? []
        : [`${name}=${values.join(",")}`];
    });
  return parts.length > 0 ? parts.join("|") : undefined;
};

/** Features from a stored UD feature string; unknown names and values are dropped. */
export const parseFeatures = (text: string | null | undefined): Features => {
  if (text === null || text === undefined || text === "") return {};
  const features: Features = {};
  for (const part of text.split("|")) {
    const [name, values = ""] = part.split("=");
    if (name === undefined || !(name in FEATURES)) continue;
    const known: ReadonlyArray<string> = FEATURES[name as FeatureName];
    features[name as FeatureName] = values
      .split(",")
      .filter((value) => known.includes(value));
  }
  return features;
};
