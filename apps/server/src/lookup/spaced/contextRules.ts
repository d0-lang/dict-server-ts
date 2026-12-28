import type { Language } from "@dict/core/language";
import { lookupKey } from "@dict/core/lookupKey";

export type Impersonal = {
  readonly pronoun: string;
  /** `pronoun` written onto the next word (`s'`), if it is. */
  readonly elided: string | undefined;
  readonly markers: ReadonlySet<string>;
  readonly subjects: ReadonlySet<string>;
  readonly label: string;
};

/** A language's `[context]` settings, as the matcher reads them. */
export type ContextRules = {
  /** The pronoun phrases are written with (`sich`), and what it stands for; both unset without one. */
  readonly reflexive: string | undefined;
  readonly reflexives: ReadonlySet<string> | undefined;
  /** Reflexives that are also plain objects, with the subjects that make them reflexive (`context.reflexiveSubjects`). */
  readonly reflexiveSubjects: ReadonlyMap<string, ReadonlySet<string>>;
  /** Of those, the ones an imperative takes without a subject (`context.imperativeReflexives`). */
  readonly imperativeReflexives: ReadonlySet<string>;
  /** The negation before a verb and its object pronouns (`context.preverbalNegation`). */
  readonly preverbalNegation: ReadonlySet<string>;
  /** How an imperative with one of its pronouns is told from a question (`context.imperativeStem`). */
  readonly imperativeStem:
    | {
        readonly pronouns: ReadonlySet<string>;
        readonly infinitiveEndings: ReadonlyArray<string>;
        readonly notEndings: ReadonlyArray<string>;
      }
    | undefined;
  /**
   * Verbs whose pronoun may belong to the infinitive after them, by verb, with
   * the word before the infinitive (`""` for none): `ir` -> `a`
   * (`context.cliticClimbing`).
   */
  readonly cliticClimbing: ReadonlyMap<string, ReadonlySet<string>>;
  /** Verbs whose pronoun, unless `impersonal.pronoun`, is the infinitive's doer (`context.causatives`). */
  readonly causatives: ReadonlySet<string>;
  /** The pronoun that also makes a verb impersonal, the words after the verb that say so, subjects that say not, and the plain verb's label (`context.impersonal`). */
  readonly impersonal: Impersonal | undefined;
  /** Nouns are capitalised (`context.capitalNouns`): a capitalised word inside a clause is no verb. */
  readonly capitalNouns: boolean;
  readonly maxGap: number;
  readonly negation: string | undefined;
  readonly bracket: boolean;
  readonly hyphenWords: boolean;
  readonly conjunctions: ReadonlySet<string>;
  readonly abbreviationLeads: ReadonlySet<string>;
  readonly reflexiveParticles: ReadonlySet<string>;
  /** Particles of phrasal verbs (`context.phrasalParticles`): `off` of `take off`. */
  readonly phrasalParticles: ReadonlySet<string>;
  /** Placeholders only a possessive fills (`context.possessivePlaceholders`). */
  readonly possessivePlaceholders: ReadonlySet<string>;
  /** The word is a possessive (`context.possessives`, `context.possessiveEndings`). */
  readonly isPossessive: (key: string) => boolean;
  /** Words no verb follows (`context.noVerbAfter`). */
  readonly noVerbAfter: ReadonlySet<string>;
  /**
   * The word a context word stands for as a phrase's last word, merged with
   * the word after it (`context.contractions`): `de` for `du`, `que` for
   * `qu'il`. Undefined for other words.
   */
  readonly contracted: (key: string) => string | undefined;
  /** Elided words are written onto the next word (`elision`: `l'encontre`). */
  readonly elision: boolean;
  /** The lemma is of a reflexive entry (`se passer`, `acostarse`, `darse cuenta`; `import.reflexive`). */
  readonly isReflexiveLemma: (lemma: string) => boolean;
  /** The pronouns reflexive entries are written with (`import.reflexiveForms`): `me`, `m'`. */
  readonly reflexivePronouns: ReadonlySet<string>;
  /** Short words are written onto the next or the last (`attached`: `وعلى` is `على`). */
  readonly attached: Language["attached"];
};

/** `context.contractions` by lookup key: whole forms (`du`), and elided ones (`qu'`) longest first. */
/** How the importer writes reflexive entries, read back. */
const writtenReflexives = ({
  import: { reflexive, reflexiveParticle, reflexiveForms },
}: Language): Pick<ContextRules, "isReflexiveLemma" | "reflexivePronouns"> => {
  const elided = reflexiveForms?.elided ?? {};
  const particle = reflexiveParticle ?? "";
  return {
    isReflexiveLemma: (lemma) =>
      particle !== "" &&
      (reflexive === "suffix"
        ? lemma.split(" ")[0]!.endsWith(particle)
        : lemma.startsWith(`${particle} `) ||
          (elided[particle] !== undefined &&
            lemma.startsWith(elided[particle]))),
    // The pronoun is the last word of `je me`, and written on in `-toi`.
    reflexivePronouns: new Set([
      ...(reflexiveForms?.rows ?? []).flatMap(({ before = [], after = [] }) =>
        [...before, ...after].map((words) =>
          lookupKey(words.split(/[\s-]/u).at(-1)!),
        ),
      ),
      ...Object.values(elided).map(lookupKey),
    ]),
  };
};

const contractedForms = (
  contractions: Readonly<Record<string, string>>,
): ((key: string) => string | undefined) => {
  const whole = new Map<string, string>();
  const elided: Array<readonly [string, string]> = [];
  for (const [form, word] of Object.entries(contractions)) {
    const key = lookupKey(form);
    if (key.endsWith("'")) elided.push([key, lookupKey(word)]);
    else whole.set(key, lookupKey(word));
  }
  elided.sort(([a], [b]) => b.length - a.length);
  return (key) =>
    whole.get(key) ??
    elided.find(
      ([form]) => key.startsWith(form) && key.length > form.length,
    )?.[1];
};

/** `context.cliticClimbing` as verb -> the words its infinitive may follow (`ir a`: `ir` -> `a`). */
const climbingVerbs = (
  entries: ReadonlyArray<string>,
): ReadonlyMap<string, ReadonlySet<string>> => {
  const verbs = new Map<string, Set<string>>();
  for (const entry of entries) {
    const [verb = "", link = ""] = lookupKey(entry).split(" ");
    const links = verbs.get(verb) ?? new Set<string>();
    links.add(link);
    verbs.set(verb, links);
  }
  return verbs;
};

const rulesByLanguage = new WeakMap<Language, ContextRules>();

export const contextRules = (language: Language): ContextRules => {
  const cached = rulesByLanguage.get(language);
  if (cached !== undefined) return cached;
  const { context } = language;
  const possessives = new Set(context.possessives.map(lookupKey));
  const possessiveEndings = context.possessiveEndings.map(lookupKey);
  const rules: ContextRules = {
    reflexive: context.reflexive,
    reflexives:
      context.reflexive !== undefined && context.reflexives.length > 0
        ? new Set(context.reflexives)
        : undefined,
    reflexiveSubjects: new Map(
      Object.entries(context.reflexiveSubjects).map(([pronoun, subjects]) => [
        lookupKey(pronoun),
        new Set(subjects.map(lookupKey)),
      ]),
    ),
    imperativeReflexives: new Set(context.imperativeReflexives.map(lookupKey)),
    preverbalNegation: new Set(context.preverbalNegation.map(lookupKey)),
    imperativeStem:
      context.imperativeStem === undefined
        ? undefined
        : {
            pronouns: new Set(context.imperativeStem.pronouns.map(lookupKey)),
            infinitiveEndings: [
              ...context.imperativeStem.infinitiveEndings,
            ].sort((a, b) => b.length - a.length),
            notEndings: context.imperativeStem.notEndings,
          },
    cliticClimbing: climbingVerbs(context.cliticClimbing),
    causatives: new Set(context.causatives.map(lookupKey)),
    impersonal:
      context.impersonal === undefined
        ? undefined
        : {
            pronoun: lookupKey(context.impersonal.pronoun),
            elided:
              context.impersonal.elided === undefined
                ? undefined
                : lookupKey(context.impersonal.elided),
            markers: new Set(context.impersonal.markers.map(lookupKey)),
            subjects: new Set(context.impersonal.subjects.map(lookupKey)),
            label: context.impersonal.label,
          },
    capitalNouns: context.capitalNouns,
    maxGap: context.maxGap,
    negation: context.negation,
    bracket: context.verbBracket,
    hyphenWords: context.hyphenWords,
    conjunctions: new Set(context.clauseConjunctions),
    abbreviationLeads: new Set(context.abbreviationLeads),
    reflexiveParticles: new Set(context.reflexiveParticles),
    phrasalParticles: new Set(context.phrasalParticles.map(lookupKey)),
    possessivePlaceholders: new Set(
      context.possessivePlaceholders.map(lookupKey),
    ),
    isPossessive: (key) =>
      possessives.has(key) ||
      possessiveEndings.some((ending) => key.endsWith(ending)),
    noVerbAfter: new Set(context.noVerbAfter.map(lookupKey)),
    contracted: contractedForms(context.contractions),
    elision: language.elision,
    ...writtenReflexives(language),
    attached: language.attached,
  };
  rulesByLanguage.set(language, rules);
  return rules;
};
