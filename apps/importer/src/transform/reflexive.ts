import { cleanWord, lookupKey } from "@dict/core/lookupKey";
import {
  isHistorical,
  isOtherVariety,
  type LanguageRules,
} from "./languages.ts";
import { withoutInnerStress } from "./stress.ts";
import { keepForm } from "./rules.ts";
import {
  categoryNames,
  type WiktextractEntry,
  type WiktextractForm,
  type WiktextractSense,
} from "../source/wiktextract.ts";
import type { LineForms } from "./forms.ts";
import type { SortedSenses } from "./senses.ts";
import type { Line } from "./types.ts";

/** Reflexive verbs (`rules.reflexive`): which senses are a reflexive's, its lemma, and the forms spelled with its pronoun. */

const VALENCY = /\b(?:transitive|intransitive|ambitransitive|ditransitive)\b/u;

/** ... that takes an object. */
const TAKES_OBJECT = /\b(?:transitive|ambitransitive|ditransitive)\b/u;

/** A label item that makes a sense reflexive without naming its particle: Spanish and French pages say `pronominal` as often (`llamarse`, `sentarse`). */
const BARE_REFLEXIVE = /^(?:(?:dative|accusative) )?(?:reflexive|pronominal)$/u;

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
export const reflexiveParticle = (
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

/** A label item that says the verb has the sense with its pronoun as an indirect object. */
const DATIVE_REFLEXIVE = /(?:^| or )dative reflexive$/u;

/**
 * The particle of a sense labelled "(transitive, dative reflexive)": it takes
 * an object besides its pronoun, so the label's valency doesn't make it the
 * plain verb's alone. German `ich kann mir das vorstellen` is `sich
 * vorstellen` "to imagine", which the plain verb's entry has too, as
 * Wiktionary files it there. Undefined for other senses.
 */
export const dativeReflexiveParticle = (
  rules: LanguageRules,
  sense: WiktextractSense,
  verb: boolean,
): string | undefined => {
  const label = /^\(([^)]*)\)/u.exec(sense.raw_glosses?.[0] ?? "")?.[1];
  return verb &&
    label?.split(",").some((item) => DATIVE_REFLEXIVE.test(item.trim()))
    ? rules.reflexiveParticle
    : undefined;
};

/** The particles the parent senses of a page are labelled with. */
export const parentParticles = (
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
 * means it too; but `reflexiveIntransitive`), or undefined for a label saying neither, or none.
 */
const labelParticle = (
  rules: LanguageRules,
  gloss: string,
  verb: boolean,
): string | typeof PLAIN | undefined => {
  const label = /^\(([^)]*)\)/u.exec(gloss)?.[1];
  if (label === undefined) return undefined;
  const intransitive =
    rules.reflexiveIntransitive === true && !TAKES_OBJECT.test(label);
  if (
    VALENCY.test(label) &&
    !(intransitive && /\b(?:reflexive|pronominal)\b/u.test(label))
  ) {
    return PLAIN;
  }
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
export const reflexiveLemma = (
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
export const hasReflexiveParticle = (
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
const reflexiveTableForms = (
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
      /** Its forms as table rows, with the verb's rows' tags (`sākos` first person present). */
      readonly rows: ReadonlyArray<WiktextractForm>;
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
  const rows: Array<WiktextractForm> = [];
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
    const written =
      word.slice(0, word.length - rule.ending.length) + rule.reflexive;
    rows.push({ form: written, tags, source: form.source });
    const reflexive = lookupKey(written);
    if (rule.keepsShared === true) shared.push(reflexive);
    return [reflexive];
  });
  const key = lookupKey(reflexiveLemma);
  return {
    lemma: reflexiveLemma,
    forms: [...new Set(spelled)].filter((form) => form !== key),
    shared: [...new Set(shared)].filter((form) => form !== key),
    rows,
  };
};

/** A reflexive's forms with its pronoun (`pronounForms`). */
export type PronounForms = {
  /** The page is in `reflexiveForms.noElisionCategory` (`se hâter`). */
  readonly noElision: boolean;
  /** Spelled from the verb's table for its reflexive senses (`me lève` of `lever`). */
  readonly pronounForms: ReadonlyArray<string>;
  /** A reflexive page's own (`s'est souvenu`). */
  readonly pageForms: ReadonlyArray<string>;
  /** The verb's forms, without those its reflexive has alone (`levántate`). */
  readonly verbForms: ReadonlyArray<string>;
};

/**
 * A reflexive's forms with its pronoun (`reflexiveForms`): spelled from the
 * verb's table for its reflexive senses (`me lève` of `lever`), or a
 * reflexive page's own compound tenses (`s'est souvenu`). The ones the verb's
 * table also has (`levántate`) are the reflexive's alone.
 */
export const pronounForms = (
  rules: LanguageRules,
  line: Line,
  sorted: SortedSenses,
  read: LineForms,
): PronounForms => {
  const isVerb = line.pos === "VERB";
  const noElision =
    rules.reflexiveForms?.noElisionCategory !== undefined &&
    categoryNames(line.raw).includes(rules.reflexiveForms.noElisionCategory);
  const reflexivePage =
    isVerb && reflexivePageVerb(rules, line.lemma) !== undefined;
  const hasReflexive = [...sorted.reflexive.values()].some(
    (own) => own.senses.groups.size > 0,
  );
  const pronoun =
    isVerb && hasReflexive && !reflexivePage
      ? reflexiveTableForms(rules, read.rawForms, noElision)
      : [];
  const pageForms = reflexivePage
    ? reflexiveTableForms(rules, read.rawForms, noElision, true)
    : [];
  const verbForms =
    pronoun.length > 0
      ? read.forms.filter((form) => !pronoun.includes(form))
      : read.forms;
  return { noElision, pronounForms: pronoun, pageForms, verbForms };
};
