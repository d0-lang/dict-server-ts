import { CONSTRUCTION_LABEL, nounGloss } from "@dict/core/constructions";
import { lookupKey } from "@dict/core/lookupKey";
import type { LookupEntry } from "../common/entries.ts";
import { type ContextHit, copyOf } from "../common/tokenize.ts";
import { abbreviationEntryIds } from "./abbreviations.ts";
import { type CardHit, constructionHits } from "./constructions.ts";
import { hyphenEntryIds } from "./hyphenWords.ts";
import { phraseEntryIds } from "./phrases/match.ts";
import { patternHits } from "./patterns.ts";
import type { Sentence } from "./sentence.ts";
import { separableEntryIds } from "./separableVerbs.ts";
import { verbFormHits } from "./verbForms.ts";

/**
 * An entry the sentence adds around the clicked word, with the words it
 * covers there; `mark` says how the entry is shown (a construction card's).
 */
export type Hit = ContextHit & {
  readonly mark?: (entry: LookupEntry) => LookupEntry;
};

/**
 * A card's entry, labelled as a card (`languages/<lang>/labels.toml`), and
 * with a noun in its slot, said of the noun (`брату нравится`: `брат likes`).
 */
const cardEntry = (entry: LookupEntry, hit: CardHit): LookupEntry => {
  const labels = [...(entry.labels ?? []), CONSTRUCTION_LABEL];
  if (hit.noun === undefined) return { ...entry, labels };
  const { lemma, name } = hit.noun;
  const [first, ...rest] = entry.senses;
  return {
    ...entry,
    labels,
    lemma,
    senses: [
      { ...first!, glosses: first!.glosses.map((g) => nounGloss(g, name)) },
      ...rest,
    ],
  };
};

/**
 * The phrase is a verb with a reflexive particle that a construction card
 * around another verb has: in `nie chce mi się gotować`, `się` is `chce mi
 * się`'s, "I don't feel like", so the verb isn't `gotować się`, "to boil".
 */
const takesCardsParticle = (s: Sentence, { tokens }: ContextHit): boolean => {
  const particles = s.language.context.reflexiveParticles ?? [];
  const at = tokens.find((i) =>
    particles.some((word) => lookupKey(word) === s.tokens[i]?.key),
  );
  if (at === undefined) return false;
  const particle = s.tokens[at]!;
  return constructionHits(
    s.db,
    s.context.slice(particle.start, particle.end),
    s.context,
    s.language,
    copyOf(s.context, particle),
  ).some((card) => tokens.every((i) => i === at || !card.tokens.includes(i)));
};

/**
 * The phrase is a reflexive verb whose words a separable one has with its
 * particle: `ich stelle mich vor` is `sich vorstellen`, not `sich stellen`.
 */
const lacksItsParticle = (s: Sentence, { tokens }: ContextHit): boolean =>
  s.language.context.separableVerbs &&
  separableEntryIds(s.db, s.word, s.context, s.language, s.at).some(
    (hit) =>
      hit.tokens.length > tokens.length &&
      hit.tokens.length > 2 &&
      tokens.every((i) => hit.tokens.includes(i)),
  );

/**
 * The features that find entries the sentence adds, in the order their
 * entries are shown. Each finds nothing in a language whose `language.toml`
 * doesn't turn it on.
 */
const FEATURES: ReadonlyArray<(s: Sentence) => ReadonlyArray<Hit>> = [
  // The construction card the word is part of (`мне нравится`).
  (s) =>
    constructionHits(s.db, s.word, s.context, s.language, s.at).map((hit) => ({
      ...hit,
      mark: (entry) => cardEntry(entry, hit),
    })),
  // What it means before a verb's form (`is sleeping`).
  (s) =>
    verbFormHits(s).map((hit) => ({
      ...hit,
      mark: (entry) => cardEntry(entry, hit),
    })),
  // The construction it is part of, its words apart or not (`ne … plus`).
  (s) =>
    patternHits(s).map((hit) => ({
      ...hit,
      mark: (entry) => ({
        ...entry,
        labels: [...(entry.labels ?? []), CONSTRUCTION_LABEL],
        ...(hit.grammar === undefined ? {} : { formGrammar: hit.grammar }),
      }),
    })),
  // The phrases it is part of (`и так далее`).
  (s) =>
    phraseEntryIds(s.db, s.word, s.context, s.language, s.at).filter(
      (hit) => !takesCardsParticle(s, hit) && !lacksItsParticle(s, hit),
    ),
  // The abbreviation it is a piece of (`т` in `т.д.`).
  (s) => abbreviationEntryIds(s.db, s.word, s.context, s.language, s.at),
  // The hyphen-joined word it is part of (`что` in `что-нибудь`).
  (s) => hyphenEntryIds(s.db, s.word, s.context, s.language, s.at),
  // The separable verb it belongs to (`fängt ... an`).
  (s) =>
    separableEntryIds(s.db, s.word, s.context, s.language, s.at).map((hit) =>
      hit.grammar === undefined
        ? hit
        : {
            ...hit,
            mark: (entry) => ({ ...entry, formGrammar: hit.grammar! }),
          },
    ),
];

/**
 * What the sentence adds: `first`, shown before the word's own entries,
 * `second`, after the first of them (a use of a preposition, `za rok`), and
 * `last`, after them (`after`: a reflexive used impersonally, `si ritiene
 * che`, or a reflexive separable verb whose pronoun doesn't agree, `er lässt
 * mich ... nieder`).
 */
export type Hits = {
  readonly first: ReadonlyArray<Hit>;
  readonly second: ReadonlyArray<Hit>;
  readonly last: ReadonlyArray<Hit>;
};

/**
 * `hits` as they stand with a construction among them: a phrase of only its
 * words says the same again (`venir de`) and is left out, one that has all of
 * them and more says more (`laisser tomber`, `je ne sais pas`) and comes first.
 */
const aroundConstruction = (
  hits: ReadonlyArray<Hit>,
  construction: ReadonlySet<number>,
): ReadonlyArray<Hit> => {
  const rest = hits.filter(
    (hit) =>
      hit.construction !== undefined ||
      !hit.tokens.every((i) => construction.has(i)),
  );
  const saysMore = (hit: Hit) =>
    hit.construction === undefined &&
    [...construction].every((i) => hit.tokens.includes(i));
  return [...rest.filter(saysMore), ...rest.filter((hit) => !saysMore(hit))];
};

/** Every feature's hits, in order; an entry an earlier feature shows first is not found again. */
export const collectHits = (s: Sentence): Hits => {
  const first: Array<Hit> = [];
  const second: Array<Hit> = [];
  const last: Array<Hit> = [];
  const shown = new Set<number>();
  for (const feature of FEATURES) {
    const found = feature(s).filter((hit) => !shown.has(hit.id));
    for (const hit of found) {
      (hit.after === true ? last : hit.second === true ? second : first).push(
        hit,
      );
    }
    for (const hit of found) if (hit.after !== true) shown.add(hit.id);
  }
  const constructions = [...first, ...second, ...last].flatMap(
    (hit) => hit.construction ?? [],
  );
  return {
    first: constructions.reduce<ReadonlyArray<Hit>>(aroundConstruction, first),
    second,
    last,
  };
};
