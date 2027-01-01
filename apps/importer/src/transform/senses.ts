import { formatReading } from "@dict/core/formGrammar";
import { lookupKey } from "@dict/core/lookupKey";
import { taggedReadings } from "./formGrammar.ts";
import type { LanguageRules } from "./languages.ts";
import {
  grammarPointerTarget,
  hasDeadLabel,
  isBareDerivedGloss,
  isMarked,
  isMisreadFormOf,
  isMisreadTarget,
  isMadeFromGloss,
  isOwnEntryGloss,
  isPlaceholderGloss,
  languagePointerTarget,
  skipSense,
  type SkippedSenseReason,
} from "./rules.ts";
import type {
  WiktextractForm,
  WiktextractSense,
} from "../source/wiktextract.ts";
import type { SenseExample } from "@dict/core/schema";
import type { ImportSense } from "./types.ts";
import { isHistorical, isLaterVariety } from "./languages.ts";
import { isHeadingGloss, isKeptWhenAlone, seeTargets } from "./rules.ts";
import {
  hasReflexiveParticle,
  dativeReflexiveParticle,
  parentParticles,
  reflexiveParticle,
} from "./reflexive.ts";
import { prepositionNote, withPrepositions } from "./prepositionNotes.ts";
import type { DerivedSense, FormOfLink, Line } from "./types.ts";

/** What each sense of a line is: a gloss, a link to another word, a derived word's, or skipped, and why. */

/** The most specific gloss of wiktextract's parent-to-child path. */
const senseGloss = (sense: WiktextractSense): string | undefined => {
  const glosses = sense.glosses;
  if (glosses === undefined || glosses.length === 0) return undefined;
  const gloss = glosses[glosses.length - 1]!.trim();
  return gloss === "" ? undefined : gloss;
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

/** A sense's gloss path without placeholders, headings or grammar parents, parents tidied. */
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
    return !isHeadingGloss(parent) &&
      grammarPointerTarget(rules, parent, sense.links ?? []) === undefined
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
  const groups = new Map<
    string,
    {
      glosses: Set<string>;
      see: Set<string>;
      examples: Array<SenseExample>;
      /** What a gloss shows with its preposition (`prepositionNotes.ts`). */
      noted: Map<string, string>;
    }
  >();
  return {
    groups,
    /** `examples` go to the group, parent's first, until it has `MAX_EXAMPLES`. */
    add: (
      path: ReadonlyArray<string>,
      see: ReadonlyArray<string> = [],
      examples: ReadonlyArray<SenseExample> = [],
      withNote: (gloss: string) => string = (gloss) => gloss,
    ) => {
      const head = path[0];
      if (head === undefined) return;
      const group = groups.get(head) ?? {
        glosses: new Set([head]),
        see: new Set<string>(),
        examples: [],
        noted: new Map<string, string>(),
      };
      groups.set(head, group);
      path.forEach((gloss) => group.glosses.add(gloss));
      const last = path.at(-1)!;
      group.noted.set(last, withNote(group.noted.get(last) ?? last));
      see.forEach((word) => group.see.add(word));
      for (const example of examples) {
        if (group.examples.length >= MAX_EXAMPLES) break;
        if (!group.examples.some((e) => e.text === example.text)) {
          group.examples.push(example);
        }
      }
    },
    senses: (): ReadonlyArray<ImportSense> =>
      [...groups.values()].map(({ glosses, see, examples, noted }) => ({
        glosses: [...glosses].map((gloss) => noted.get(gloss) ?? gloss),
        see: [...see],
        ...(examples.length > 0 ? { examples } : {}),
      })),
  };
};

/** Most examples a sense shows, as the protocol allows. */
const MAX_EXAMPLES = 3;

/** The longest example a sense shows, as the protocol allows. */
const MAX_EXAMPLE_LENGTH = 300;

/** The longest translated example a sense shows: one line or two of a popover. */
const MAX_TRANSLATED_LENGTH = 100;

/**
 * A sense's examples, where the pair keeps them (`Pair.examples`): sentences
 * written to show the word in use, not quotations from books, which are other
 * people's text and long. In a pair with another target language, the first
 * short one with a translation: a learner can't read one without.
 */
const senseExamples = (
  rules: LanguageRules,
  sense: WiktextractSense,
): ReadonlyArray<SenseExample> => {
  if (!rules.examples) return [];
  const own = (sense.examples ?? []).flatMap((example): Array<SenseExample> => {
    const text = example.text?.trim() ?? "";
    const translation = example.translation?.trim() ?? "";
    return text === "" ||
      example.type === "quotation" ||
      example.ref !== undefined
      ? []
      : [{ text, ...(translation === "" ? {} : { translation }) }];
  });
  if (rules.target === rules.code) {
    return own
      .filter(({ text }) => text.length <= MAX_EXAMPLE_LENGTH)
      .map(({ text }) => ({ text }));
  }
  return own
    .filter(
      ({ text, translation }) =>
        translation !== undefined &&
        text.length <= MAX_TRANSLATED_LENGTH &&
        translation.length <= MAX_EXAMPLE_LENGTH,
    )
    .slice(0, 1);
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
      /** Each lemma's `lookupKey`, and how the sense writes it. */
      readonly targets: ReadonlyArray<{
        readonly key: string;
        readonly written: string;
      }>;
      readonly pointer?: true;
      readonly marked?: true;
      /** See `FormOfLink.altOf`. */
      readonly altOf?: true;
      /** See `FormOfLink.gloss`. */
      readonly gloss?: string;
      /** See `FormOfLink.reading`. */
      readonly reading?: string;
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

/** "short for X: its meaning": a pointer that says what the word means too. */
const SHORT_FOR_MEANING = /^short(?: form)? (?:for|of)\s+[^:]+:\s+\S/i;

/**
 * The word a gloss of `import.formGlosses` names, if it names one, and what
 * the form is. Undefined when no rule fits.
 */
const formGloss = (
  rules: LanguageRules,
  gloss: string,
): { readonly target?: string; readonly reading?: string } | undefined => {
  for (const rule of rules.formGlosses ?? []) {
    const match = new RegExp(`^(?:${rule.gloss})$`, "u").exec(gloss);
    if (match === null) continue;
    const target = match[1];
    return {
      ...(target === undefined ? {} : { target }),
      ...(rule.label === undefined
        ? {}
        : { reading: formatReading({ label: rule.label, tags: [] }) }),
    };
  }
  return undefined;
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
    const made = gloss === undefined ? undefined : formGloss(rules, gloss);
    // A rule that names the word is surer than the tag (`ho`, of "avere and").
    const words = made?.target === undefined ? links : [{ word: made.target }];
    return {
      kind: "link",
      ...(made?.reading === undefined ? {} : { reading: made.reading }),
      targets: words.map((l) => ({
        key: lookupKey(l.word),
        written: l.word.normalize("NFC").trim(),
      })),
      ...(isMarked(tags) ? { marked: true as const } : {}),
      ...((sense.alt_of ?? []).length > 0 ? { altOf: true as const } : {}),
      ...(rules.shortForMeanings === true &&
      gloss !== undefined &&
      SHORT_FOR_MEANING.test(gloss)
        ? { gloss }
        : {}),
    };
  }
  if (gloss === undefined) return { kind: "skip", reason: "no-gloss" };
  if (glossPath(rules, sense).length === 0) {
    return { kind: "skip", reason: "placeholder" };
  }
  const made = formGloss(rules, gloss);
  if (made?.target !== undefined) {
    return {
      kind: "link",
      targets: [
        {
          key: lookupKey(made.target),
          written: made.target.normalize("NFC").trim(),
        },
      ],
      ...(made.reading !== undefined ? { reading: made.reading } : {}),
    };
  }
  const target = pointerTarget(rules, sense);
  if (target !== undefined) {
    return {
      kind: "link",
      targets: [
        { key: lookupKey(target), written: target.normalize("NFC").trim() },
      ],
      pointer: true,
    };
  }
  return { kind: "gloss", gloss };
};

/** Senses grouped under their parent glosses (`makeSenseGroups`). */
type SenseGroups = ReturnType<typeof makeSenseGroups>;

/** No senses skipped yet, by reason. */
export const noSkips = (): Record<SkippedSenseReason, number> => ({
  archaic: 0,
  obsolete: 0,
  "historical-stage": 0,
  "other-variety": 0,
  "no-gloss": 0,
  placeholder: 0,
});

/** Where each sense of a line went (`sortSenses`). */
export type SortedSenses = {
  /** The entry's own senses. */
  readonly senses: SenseGroups;
  /** Senses of a historical stage, for an entry kept only if the word has no other. */
  readonly historicalSenses: SenseGroups;
  /** particle (`undefined` for the bare word) -> its out-of-use senses */
  readonly outOfUse: ReadonlyMap<
    string | undefined,
    { readonly senses: SenseGroups; readonly obsolete: boolean }
  >;
  /** `varieties.later` senses, after the others. */
  readonly laterSenses: SenseGroups;
  readonly parentGlosses: ReadonlySet<string>;
  readonly derived: ReadonlyArray<DerivedSense>;
  /** particle -> the reflexive senses with it, as an entry of their own */
  readonly reflexive: ReadonlyMap<
    string,
    {
      readonly senses: SenseGroups;
      readonly derived: ReadonlyArray<DerivedSense>;
    }
  >;
  /** Links the senses make to other words (`form of`, pointers). */
  readonly formOf: ReadonlyArray<FormOfLink>;
  readonly skippedSenses: Readonly<Record<SkippedSenseReason, number>>;
};

/**
 * Each sense of the line where it belongs (`classifySense`): the entry's
 * own, a reflexive's (`rules.reflexive`: its particle's entry), out of use,
 * of a historical stage or a later variety, a link to another word, or
 * skipped.
 */
export const sortSenses = (rules: LanguageRules, line: Line): SortedSenses => {
  const { raw, lemma, lemmaKey } = line;
  const skippedSenses = noSkips();
  const formOf: Array<FormOfLink> = [];
  const senses = makeSenseGroups();
  const historicalSenses = makeSenseGroups();
  const outOfUse = new Map<
    string | undefined,
    { senses: SenseGroups; obsolete: boolean }
  >();
  const laterSenses = makeSenseGroups();
  const parentGlosses = new Set<string>();
  const derived: Array<DerivedSense> = [];
  const labelledGlosses: LabelledGlosses = new Map();
  const reflexive = new Map<
    string,
    { senses: SenseGroups; derived: Array<DerivedSense> }
  >();

  /** The senses that link the page to each word it is a form of, by their tags. */
  const formTags = new Map<string, Array<WiktextractForm>>();
  const isVerb = line.pos === "VERB";
  const pageParticles =
    rules.reflexive === undefined
      ? new Set<string>()
      : parentParticles(rules, raw.senses ?? [], isVerb);
  // `aparecer` has only "(intransitive, reflexive) to appear": the verb means
  // it alone too, and it is `aparecer` to a learner, not `aparecerse`.
  const reflexiveRules =
    rules.reflexiveIntransitive === true &&
    (raw.senses ?? []).every(
      (sense) =>
        reflexiveParticle(rules, sense, isVerb, pageParticles) !== undefined,
    )
      ? { ...rules, reflexiveIntransitive: false }
      : rules;
  for (const sense of raw.senses ?? []) {
    const outcome = classifySense(rules, lemma, sense);
    const named =
      rules.reflexive === undefined
        ? undefined
        : reflexiveParticle(reflexiveRules, sense, isVerb, pageParticles);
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
        // Without its marks a word can be spelled as what it is made from
        // (`عِلْم` "knowledge" of `عَلِمَ` "to know"): the marks tell them apart.
        const madeFrom =
          rules.meaningsFirst === true && isMadeFromGloss(outcome.gloss);
        const bases = outcome.bases.filter(
          (b) => b !== "" && (b !== lemmaKey || madeFrom),
        );
        if (bases.length > 0) own.derived.push({ gloss: outcome.gloss, bases });
        break;
      }
      case "link":
        for (const { key: target, written } of outcome.targets) {
          if (target !== "" && target !== lemmaKey) {
            if (outcome.pointer !== true) {
              const row = {
                form: lemma,
                tags: sense.tags ?? [],
                source: "form-of",
              };
              formTags.set(target, [...(formTags.get(target) ?? []), row]);
            }
            formOf.push({
              form: lemmaKey,
              lemma: target,
              written,
              sourcePos: raw.pos,
              ...(outcome.pointer ? { pointer: true as const } : {}),
              ...(outcome.marked ? { marked: true as const } : {}),
              ...(outcome.altOf ? { altOf: true as const } : {}),
              ...(outcome.gloss !== undefined ? { gloss: outcome.gloss } : {}),
              ...(outcome.reading !== undefined
                ? { reading: outcome.reading }
                : {}),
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
        const see = [
          ...seeTargets(rules, outcome.gloss, sense.links ?? []),
          ...(sense.see ?? []),
        ].filter((word) => lookupKey(word) !== lemmaKey);
        const examples = senseExamples(rules, sense);
        const note = prepositionNote(rules, sense, line.pos);
        const withNote = (text: string) =>
          note === undefined
            ? text
            : withPrepositions(rules, lemma, text, note);
        (later ? laterSenses : own.senses).add(path, see, examples, withNote);
        // With its pronoun too: `sich vorstellen` "to imagine".
        const also =
          particle === undefined && !later && rules.reflexive !== undefined
            ? dativeReflexiveParticle(rules, sense, isVerb)
            : undefined;
        if (also !== undefined && !hasReflexiveParticle(rules, lemma, also)) {
          const reflexives = reflexive.get(also) ?? {
            senses: makeSenseGroups(),
            derived: [],
          };
          reflexive.set(also, reflexives);
          reflexives.senses.add(path, see, examples, withNote);
        }
        break;
      }
    }
  }
  return {
    senses,
    historicalSenses,
    outOfUse,
    laterSenses,
    parentGlosses,
    derived,
    reflexive,
    formOf: formOf.map((link) => {
      if (link.reading !== undefined || link.pointer) return link;
      const reading = taggedReadings(
        rules,
        link.lemma,
        raw.pos,
        formTags.get(link.lemma) ?? [],
        new Set([lemmaKey]),
        () => true,
      )
        // not the lemma's own (`infinitive`)
        .filter((one) => one.form === lemmaKey)
        .map((one) => one.reading)
        .join(", ");
      return reading === "" ? link : { ...link, reading };
    }),
    skippedSenses,
  };
};
