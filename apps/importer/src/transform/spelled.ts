import { formatFeatures, parseFeatures } from "@dict/core/features";
import { lookupKey } from "@dict/core/lookupKey";
import type { UdPos } from "@dict/core/schema";
import {
  type DerivationBase,
  derivedWords,
  plainForms,
  type SpelledWord,
} from "./derivedWords.ts";
import type { MakeEntry } from "./entry.ts";
import type { LanguageRules } from "./languages.ts";
import { suffixReflexive } from "./reflexive.ts";
import { principalPartsOf } from "./principalParts.ts";
import { taggedReadings } from "./formGrammar.ts";
import type { ImportEntry, Line } from "./types.ts";

/**
 * A spelled word's entry (`derivedWords`): the rule's gloss and the base's
 * meanings, the base a link unless the entry shows the base itself.
 */
const spelledEntry = (
  line: Line,
  makeEntry: MakeEntry,
  word: SpelledWord,
  base: string,
): ImportEntry => {
  const { rule } = word;
  const gloss = `${rule.gloss} ${base}`;
  const {
    features: _features,
    scriptForms: _scriptForms,
    bareLemma: _bareLemma,
    // the base's: a participle or the debitive has none of its own
    principalParts: _principalParts,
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
    forms: rule.showsBase ? [lookupKey(word.lemma), ...word.forms] : word.forms,
    verbalNouns: [],
    degreeForms: [],
    participleForms: [],
    spelledFrom: {
      base,
      pos: rule.of,
      ...(own !== undefined ? { features: own } : {}),
      plain: plainForms(line.raw.forms ?? []),
      ...(word.declined.length > 0 ? { declined: word.declined } : {}),
      ...(rule.unlessFormOf !== undefined
        ? { unlessFormOf: rule.unlessFormOf }
        : {}),
    },
    ...(rule.showsBase ? { formsOnly: true as const } : {}),
    ...(own !== undefined ? { features: own } : {}),
  };
};

/**
 * Words spelled from a line with senses of its own: a verb's reflexive
 * spelled with a suffix (`reflexiveSuffix`: `sākties` from `sākt`), and the
 * words `derivedWords` spells from the line's word and from that reflexive
 * (`runāšana`, "verbal noun of runāt").
 */
/** An entry without the base's `principalParts`, which a word spelled from it hasn't. */
const withoutPrincipalParts = ({
  principalParts: _principalParts,
  ...entry
}: ImportEntry): ImportEntry => entry;

export const spelledWords = (
  rules: LanguageRules,
  line: Line,
  features: string | undefined,
  makeEntry: MakeEntry,
): {
  readonly suffixReflexive: ImportEntry | undefined;
  readonly derivedWords: ReadonlyArray<ImportEntry>;
} => {
  const { raw, lemma, lemmaKey, shownLemma } = line;
  const reflexive =
    line.pos === "VERB"
      ? suffixReflexive(rules, lemma, raw.forms ?? [], raw.pos)
      : undefined;
  // With the verb's stress mark, which `reflexive.lemma` hasn't (`ла́ятися`).
  const { ending = "", reflexive: suffixed = "" } =
    rules.reflexiveSuffix?.infinitive ?? {};
  const shownReflexive =
    reflexive !== undefined && suffixed.startsWith(ending)
      ? shownLemma + suffixed.slice(ending.length)
      : (reflexive?.lemma ?? "");
  // Of a verb that takes no object the reflexive is no passive (`горі́ти` "to
  // burn", `загорітися` "to catch fire"), so its gloss is no `madeMeaning`.
  const noObject =
    rules.meaningsFirst === true &&
    (raw.senses ?? []).every(
      ({ tags = [] }) =>
        tags.includes("intransitive") && !tags.includes("transitive"),
    );
  const ofVerb = `${noObject ? "reflexive form of" : rules.reflexiveGloss} ${shownLemma}`;
  const bases: ReadonlyArray<readonly [DerivationBase, string]> = [
    [
      {
        lemma,
        pos: line.pos,
        features: parseFeatures(features),
        tags: raw.tags ?? [],
        rows: raw.forms ?? [],
      },
      shownLemma,
    ],
    ...(reflexive === undefined
      ? []
      : [
          [
            { lemma: reflexive.lemma, pos: "VERB", features: {}, rows: [] },
            shownReflexive,
          ] as const,
        ]),
  ];
  const reflexiveParts =
    reflexive === undefined
      ? undefined
      : principalPartsOf(
          rules,
          "VERB",
          shownReflexive,
          features,
          reflexive.rows,
        );
  return {
    suffixReflexive:
      reflexive === undefined
        ? undefined
        : {
            ...withoutPrincipalParts(
              makeEntry(
                [{ glosses: [ofVerb], see: [shownLemma] }],
                [{ gloss: ofVerb, bases: [lemmaKey] }],
              ),
            ),
            // its own, spelled as its forms are (`sākos` of `sāku`)
            ...(reflexiveParts === undefined
              ? {}
              : { principalParts: reflexiveParts }),
            lemma: shownReflexive,
            forms: reflexive.forms,
            // Its own forms', not the verb's: `ла́явся` is past as `ла́яв` is.
            formReadings: taggedReadings(
              rules,
              reflexive.lemma,
              raw.pos,
              // The headword's own row says a verb of both aspects is one.
              [
                ...(raw.forms ?? []).filter(({ tags = [] }) =>
                  tags.includes("canonical"),
                ),
                ...reflexive.rows,
              ],
              new Set(reflexive.forms),
              () => true,
            ),
            sharedForms: reflexive.shared,
            pronunciations: [],
            verbalNouns: [],
            degreeForms: [],
            participleForms: [],
          },
    derivedWords: bases.flatMap(([base, shown]) =>
      derivedWords(rules, base).map((word) =>
        spelledEntry(line, makeEntry, word, shown),
      ),
    ),
  };
};
