import type { Language } from "@dict/core/language";
import { lookupKey } from "@dict/core/lookupKey";
import {
  isArchaic,
  type LookupEntry,
  type LookupResult,
  weighedEntries,
} from "../common/entries.ts";
import { formRows } from "../common/forms.ts";
import { capitalisedInside } from "../common/tokenize.ts";
import type { Sentence } from "./sentence.ts";

type Rule = Language["context"]["determiners"][number];

/** Most adjectives between the determiner and its noun (`die neue rote Jacke`). */
const MAX_ADJECTIVES = 2;

const posAt = (s: Sentence, i: number): ReadonlySet<string> =>
  new Set(
    s.tokens[i] === undefined
      ? []
      : formRows(s.db, s.tokens[i]!.key).map((row) => row.pos),
  );

/** The rule of the determiner of the noun at `at`, which an adjective between keeps from being a name. */
const ruleOf = (s: Sentence, at: number): Rule | undefined => {
  for (let i = at - 1; i >= Math.max(0, at - 1 - MAX_ADJECTIVES); i--) {
    if (s.tokens[i + 1]!.breakBefore) return undefined;
    const { key, commaBefore, breakBefore } = s.tokens[i]!;
    const rules = s.language.context.determiners.filter(({ words }) =>
      words.some((word) => lookupKey(word) === key),
    );
    if (rules.length > 0) {
      // `die Frau, die Wasser trinkt`: a relative pronoun.
      if (commaBefore) return undefined;
      const before = breakBefore || i === 0 ? undefined : i - 1;
      const rule = rules.find(({ after, afterWords }) => {
        if (afterWords.length > 0) {
          return (
            before !== undefined &&
            afterWords.some((word) => lookupKey(word) === s.tokens[before]!.key)
          );
        }
        if (after === undefined) return true;
        if (before === undefined) return false;
        return after === "noun"
          ? capitalisedInside(s.context, s.tokens, [before])
          : posAt(s, before).has("ADP");
      });
      return rule && { ...rule, notNames: rule.notNames || i < at - 1 };
    }
    const pos = posAt(s, i);
    if (!pos.has("ADJ") || pos.has("ADP")) return undefined;
  }
  return undefined;
};

const genderOf = ({ features }: LookupEntry): ReadonlyArray<string> =>
  features
    ?.split("|")
    .find((one) => one.startsWith("Gender="))
    ?.slice("Gender=".length)
    .split(",") ?? [];

/** What `formGrammar.tagged` calls a plural: alone, or as one of two (`or plural`). */
const pluralLabels = ({ formGrammar }: Language) => {
  const set = formGrammar?.tagged.find(({ tags }) => tags["plural"]);
  const label = set?.tags["plural"];
  return label === undefined
    ? undefined
    : { only: `=${label}`, also: `=${set!.partly ?? ""}${label}` };
};

/** Of the entries that fit, the commonest word's (`ihren Armen`: arms, not paupers); -1 for none. */
const commonest = (
  s: Sentence,
  entries: ReadonlyArray<LookupEntry>,
  fits: (entry: LookupEntry) => boolean,
): number => {
  const weights = new Map(
    weighedEntries(s.db, s.word, s.word).map(({ entry, weight }) => [
      `${entry.lemma} ${entry.pos}`,
      weight,
    ]),
  );
  const weightOf = ({ lemma, pos }: LookupEntry) =>
    weights.get(`${lemma} ${pos}`) ?? 0;
  return entries.reduce(
    (best, entry, i) =>
      fits(entry) &&
      !isArchaic(entry) &&
      (best < 0 || weightOf(entry) > weightOf(entries[best]!))
        ? i
        : best,
    -1,
  );
};

/**
 * The word's own entries with the noun its determiner agrees with first
 * (`context.determiners`): `ans Steuer` is the wheel, `die Steuer` the tax,
 * `keine Mauern` no town. And a noun with one form for both numbers has the
 * one its determiner says (`die Sklaven`, `dem Sklaven`).
 */
export const orderByDeterminer = (
  s: Sentence,
  own: LookupResult,
): LookupResult => {
  const [first] = own.entries;
  const labels = pluralLabels(s.language);
  if (
    s.language.context.determiners.length === 0 ||
    labels === undefined ||
    (first?.pos !== "NOUN" && first?.pos !== "PROPN") ||
    own.segments !== undefined ||
    s.clicked.length !== 1
  ) {
    return own;
  }
  const found = ruleOf(s, s.clicked[0]!);
  if (found === undefined) return own;
  const key = lookupKey(s.word);
  // A noun of no known gender stays where it is.
  if (first.pos === "NOUN" && genderOf(first).length === 0) return own;
  const singular = (entry: LookupEntry): boolean =>
    entry.formGrammar !== labels.only &&
    genderOf(entry).some((one) => found.genders.includes(one));
  const rule =
    found.singularFirst &&
    own.entries.some((entry) => entry.pos === "NOUN" && singular(entry))
      ? { ...found, plural: false }
      : found;
  const plural = ({ formGrammar, features }: LookupEntry): boolean =>
    rule.plural &&
    (rule.pluralEndings.length === 0 ||
      rule.pluralEndings.some((ending) => key.endsWith(ending))) &&
    (formGrammar === labels.only ||
      formGrammar === labels.also ||
      features?.split("|").includes("Number=Ptan") === true);
  if (first.pos === "PROPN" && !rule.notNames) return own;
  const fits = (entry: LookupEntry): boolean =>
    entry.pos === "NOUN" &&
    ((first.pos === "NOUN" && singular(entry)) || plural(entry));
  // One that may be plural is no surer than another's plural (`die Kanten`:
  // edges, not crusts).
  let chosen =
    fits(first) &&
    (singular(first) ||
      first.formGrammar !== labels.also ||
      lookupKey(first.lemma) !== lookupKey(s.word))
      ? 0
      : commonest(s, own.entries, fits);
  // The old dative, spelled as the plural (`zum Zwecke`), which it isn't.
  // Nor is it a rare noun of the same headword (`an diesem Orte`: `das Ort`).
  const spelledAsPlural = (entry: LookupEntry): boolean =>
    entry.pos === "NOUN" &&
    entry.formGrammar === labels.only &&
    genderOf(entry).some((one) => rule.genders.includes(one));
  const oldDative =
    !rule.plural &&
    first.pos === "NOUN" &&
    (chosen < 0 ||
      (spelledAsPlural(first) && own.entries[chosen]!.lemma === first.lemma));
  if (oldDative) chosen = own.entries.findIndex(spelledAsPlural);
  if (chosen < 0) return own;
  const { formGrammar, ...entry } = own.entries[chosen]!;
  const settled: LookupEntry = oldDative
    ? entry
    : formGrammar !== labels.also ||
        (singular(entry) && plural({ ...entry, formGrammar }))
      ? own.entries[chosen]!
      : plural({ ...entry, formGrammar })
        ? { ...entry, formGrammar: labels.only }
        : entry;
  // The noun's other entries say the same number (`Tag`, `Bauer` have two).
  const { formGrammar: number } = settled;
  const others = own.entries.toSpliced(chosen, 1).map((other) => {
    if (
      other.pos !== "NOUN" ||
      other.lemma !== settled.lemma ||
      other.features !== settled.features
    ) {
      return other;
    }
    const { formGrammar: _, ...rest } = other;
    return number === undefined ? rest : { ...rest, formGrammar: number };
  });
  return { ...own, entries: [settled, ...others] };
};
