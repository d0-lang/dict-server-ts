import type { DictionaryDb } from "@dict/core/DictionaryDb";
import type { Language } from "@dict/core/language";
import { lookupKey } from "@dict/core/lookupKey";
import { parseReadings } from "@dict/core/formGrammar";
import {
  findEntriesByForm,
  type LookupEntry,
  type LookupResult,
} from "../common/entries.ts";
import { formRows, isInfinitive } from "../common/forms.ts";
import { reflexiveOf } from "../common/reflexives.ts";

type Settings = NonNullable<Language["attachedPronouns"]>;

const VERBS: ReadonlySet<string> = new Set(["VERB", "AUX"]);
const NO_NUMBERS: ReadonlySet<string> = new Set();

/** What a form is labelled in its entry (`3rd person`, `or command`). */
const labelsOf = (grammar: string | null | undefined): ReadonlyArray<string> =>
  parseReadings(grammar, NO_NUMBERS).flatMap(({ label }) => label ?? []);

/**
 * The form may be a verb with a pronoun written onto it: nothing says who
 * does it or when, only that it is an infinitive (no label), a command or a
 * gerund. Spanish `hablase` "I, he or she spoke" is no `habla` + `se`.
 */
const mayCarryPronoun = (
  settings: Settings,
  grammar: string | null | undefined,
): boolean =>
  labelsOf(grammar).every((label) => settings.hostLabels.includes(label));

/** Pronouns `key` ends in: one, or two together (`me` + `lo`). */
const endings = (
  settings: Settings,
  key: string,
): ReadonlyArray<ReadonlyArray<string>> => {
  const last = (word: string) =>
    settings.words.filter(
      (one) => word.endsWith(one) && word.length >= one.length + 2,
    );
  const ones = last(key);
  return [
    ...ones.map((one) => [one]),
    ...ones.flatMap((one) =>
      last(key.slice(0, -one.length)).map((before) => [before, one]),
    ),
  ];
};

/** The ones that make up most of the word (`nos` of `vámonos`, not `os`). */
const longest = (
  ends: ReadonlyArray<ReadonlyArray<string>>,
): ReadonlyArray<string> | undefined =>
  ends.toSorted((a, b) => b.join("").length - a.join("").length)[0];

/** The spellings the verb form `host` may have on its own: `quéda` is `queda`, `usar` `usare`. */
const spellings = (settings: Settings, host: string): ReadonlyArray<string> => {
  const plain = host
    .normalize("NFD")
    .replace(/\u0301/gu, "")
    .normalize("NFC");
  return [
    ...new Set([
      host,
      plain,
      ...settings.restored.flatMap(([ending, whole]) =>
        plain.endsWith(ending)
          ? [plain.slice(0, plain.length - ending.length) + whole]
          : [],
      ),
    ]),
  ];
};

/**
 * The spelling of `host` that is a verb form pronouns are written onto: an
 * infinitive, or a form with one of `hostLabels`. Not one with a pronoun of
 * its own (`dáme` of `dámelo`).
 */
const hostForm = (
  db: DictionaryDb,
  settings: Settings,
  host: string,
): string | undefined =>
  spellings(settings, host).find((spelling) =>
    formRows(db, spelling).some(
      (row) =>
        VERBS.has(row.pos) &&
        (lookupKey(row.lemma) === spelling ||
          (labelsOf(row.grammar).some((label) =>
            settings.hostLabels.includes(label),
          ) &&
            !(
              mayCarryPronoun(settings, row.grammar) &&
              endings(settings, spelling).length > 0
            ))),
    ),
  );

/**
 * `key` is an infinitive with pronouns written onto it (`hacerlo`,
 * `arrepentirme`, `farlo`), or cut short before the next word (`far`).
 */
export const isCutInfinitive = (
  db: DictionaryDb,
  language: Language,
  key: string,
): boolean => {
  const settings = language.attachedPronouns;
  if (settings === undefined) return false;
  return [[], ...endings(settings, key)]
    .flatMap((pronouns) =>
      spellings(settings, key.slice(0, key.length - pronouns.join("").length)),
    )
    .flatMap((host) => [host, lookupKey(reflexiveOf(language, host))])
    .some((host) => isInfinitive(formRows(db, host), host));
};

/** `hosts`, the verb's entries, with its reflexive's placed as `pronouns` say (`attachedPronounsResult`). */
const withReflexive = (
  db: DictionaryDb,
  language: Language,
  settings: Settings,
  hosts: ReadonlyArray<LookupEntry>,
  pronouns: ReadonlyArray<string>,
): ReadonlyArray<LookupEntry> => {
  const particle = language.import.reflexiveParticle;
  if (particle === undefined) return hosts;
  const isReflexive = (entry: LookupEntry) => entry.lemma.endsWith(particle);
  const plain = hosts.filter((entry) => !isReflexive(entry));
  // Only a reflexive has the form (`arrepentirme`).
  if (plain.length === 0) return hosts;
  const labels = new Set(plain.flatMap((entry) => labelsOf(entry.formGrammar)));
  const own = pronouns.flatMap((one) => settings.reflexive[one] ?? []);
  const sure = own.some((label) => label === "*" || labels.has(label));
  const may = pronouns.some((one) => settings.reflexive[one] !== undefined);
  // A command with another's pronoun (`dime`) is not the reflexive's.
  const settled = Object.values(settings.reflexive)
    .flat()
    .some((label) => labels.has(label));
  if (!sure && (!may || settled)) return plain;
  const known = hosts.filter(isReflexive);
  const reflexives =
    known.length > 0
      ? known
      : [...new Set(plain.map((entry) => entry.lemma))].flatMap((lemma) => {
          const reflexive = reflexiveOf(language, lemma);
          return findEntriesByForm(db, lookupKey(reflexive))
            .filter((entry) => entry.lemma === reflexive)
            .map((entry) =>
              plain[0]!.formGrammar === undefined
                ? entry
                : { ...entry, formGrammar: plain[0]!.formGrammar },
            );
        });
  // Nothing else says who does it: `meterme` is meterse, by "I".
  const who = own.find(
    (label) =>
      label !== "*" && !settled && !labels.has(label) && label.includes(": "),
  );
  const labelled =
    who === undefined
      ? reflexives
      : reflexives.map((entry) => ({
          ...entry,
          formGrammar: [
            `=${who}`,
            ...(entry.formGrammar === undefined ? [] : [entry.formGrammar]),
          ].join(", "),
        }));
  return sure ? [...labelled, ...plain] : [...plain, ...labelled];
};

/**
 * A verb and the object pronouns written onto it, for a language with
 * `attachedPronouns`: Spanish `verlo` is `ver` and `lo`, Italian `dammelo`
 * `dare`, `me` and `lo`, with a segment each, the verb's entries first.
 *
 * Which pronouns: one where what is left is a verb form that takes them
 * (`fate` + `lo`), else two (`da` + `me` + `lo`), else, for a form the
 * dictionary has of a verb though its spelling changed (`dim` + `mi`), as
 * many as it ends in. A form no verb has (`parlandoci`, which Wiktionary may
 * not list) is split only where what is left is such a verb form.
 *
 * The verb's reflexive comes before it where the pronoun can only be its
 * subject's own (`quédate` is `quedarse`), after it where it may be
 * (`alzarmi`, `verme`), and is left out where it can't (`dime`, `verlo`):
 * `attachedPronouns.reflexive`.
 *
 * Undefined when the word has another entry of its own (`quedarse`, a noun)
 * or is a form of something else too. An interjection (`¡dale!`) stays before
 * the split.
 */
export const attachedPronounsResult = (
  db: DictionaryDb,
  language: Language,
  word: string,
  whole: LookupResult,
  lookupHost: (host: string) => LookupResult,
): LookupResult | undefined => {
  const settings = language.attachedPronouns;
  if (settings === undefined || whole.segments !== undefined) return undefined;
  const written = word.trim();
  const key = lookupKey(written);
  // Pronouns are cut off the word as written, so both must end alike.
  if (key.length !== written.length) return undefined;
  const calls = whole.entries.filter(
    (entry) => entry.pos === "INTJ" && lookupKey(entry.lemma) === key,
  );
  const verbs = whole.entries.filter((entry) => !calls.includes(entry));
  if (
    verbs.some(
      (entry) =>
        !VERBS.has(entry.pos) ||
        lookupKey(entry.lemma) === key ||
        !mayCarryPronoun(settings, entry.formGrammar),
    )
  ) {
    return undefined;
  }
  const ends = endings(settings, key);
  const hostOf = (pronouns: ReadonlyArray<string>) =>
    key.slice(0, key.length - pronouns.join("").length);
  const fits = ends.find(
    (pronouns) => hostForm(db, settings, hostOf(pronouns)) !== undefined,
  );
  const pronouns = fits ?? (verbs.length > 0 ? longest(ends) : undefined);
  if (pronouns === undefined) return undefined;
  const hosts =
    verbs.length > 0
      ? verbs
      : lookupHost(hostForm(db, settings, hostOf(pronouns))!).entries.filter(
          (entry) => VERBS.has(entry.pos),
        );
  if (hosts.length === 0) return undefined;
  const first = withReflexive(db, language, settings, hosts, pronouns);
  const entries: Array<LookupEntry> = [...calls, ...first];
  const segments = [
    {
      text: written.slice(0, hostOf(pronouns).length),
      entries: first.map((_, i) => calls.length + i),
    },
  ];
  let at = hostOf(pronouns).length;
  for (const pronoun of pronouns) {
    const found = findEntriesByForm(db, pronoun).filter(
      (entry) => entry.pos === "PRON",
    );
    const own = found.filter((entry) => lookupKey(entry.lemma) === pronoun);
    const shown = own.length > 0 ? own : found;
    if (shown.length === 0) return undefined;
    segments.push({
      text: written.slice(at, at + pronoun.length),
      entries: shown.map((_, i) => entries.length + i),
    });
    entries.push(...shown);
    at += pronoun.length;
  }
  return { entries, segments };
};
