import { compoundRules } from "./features/compounds/split.ts";
import { abbreviationEntryIds } from "./features/abbreviations.ts";
import {
  type CardHit,
  constructionHits as constructionHitsOf,
} from "./features/constructions.ts";
import { hyphenEntryIds } from "./features/hyphenWords.ts";
import { phraseEntryIds } from "./features/phrases/match.ts";
import { separableEntryIds } from "./features/separableVerbs.ts";
import { analyzedLookup } from "./features/analyzedWords/lookup.ts";
import { CONSTRUCTION_LABEL, nounGloss } from "@dict/core/constructions";
import type { DictionaryDb } from "@dict/core/DictionaryDb";
import type { Language } from "@dict/core/language";
import { lookupKey } from "@dict/core/lookupKey";
import {
  dropLiteralPointers,
  loadEntries,
  type LookupEntry,
  type LookupResult,
} from "./common/entries.ts";
import { findEntriesWithCompounds } from "./features/compounds/lookup.ts";
import { elidedResult } from "./features/elision.ts";
import { negatedResult } from "./features/negationPrefix.ts";
import { orderByNeighbours } from "./features/neighbours.ts";
import { narrowedByPreposition } from "./features/prepositionCase.ts";
import {
  capitalisedInside,
  capitalisedNext,
  preceded,
  type ContextHit,
  matchStrings,
  positionsOf,
  tokenize,
} from "./common/tokenize.ts";
import { articleLookup, presentResult } from "./headword.ts";

/**
 * A lookup: the word's own entries (`common/entries.ts`), or its parts when it
 * has no entry and the language splits compounds (`features/compounds/`) or
 * writes elided words onto the next word (`features/elision.ts`). When the
 * client sends `context`, the sentence adds entries first, one feature per
 * file in `features/`. A language takes one of two paths there:
 *
 * - With an analyzer (`context.analyzer`, a script without spaces), the
 *   analyzer's features alone (`features/analyzedWords/`): the whole word the
 *   clicked piece is part of, and the phrases and constructions around it.
 * - Otherwise, the features of a language written with spaces: the
 *   construction card and the phrases the word is part of, the abbreviation or hyphen-joined word it is a piece
 *   of, the separable verb it belongs to, its neighbours' say in the
 *   order of its own entries, and the preposition's in their case.
 *
 * The two never call each other (`paths.test.ts`), so a change for one kind
 * of language leaves the other alone. Which features a language uses, and
 * how, is in its `language.toml`.
 */

type Capitals = Parameters<typeof findEntriesWithCompounds>[3];

/**
 * The word's own entries: by its forms, or by its parts as a compound, or as
 * the negation and the word it is written onto (`nesanāca`,
 * `features/negationPrefix.ts`), or as an elided word and the word it is
 * written onto (`l'homme`), where the language writes them as one
 * (`features/elision.ts`).
 */
const ownEntries = (
  db: DictionaryDb,
  language: Language,
  word: string,
  capitals?: Capitals,
): LookupResult => {
  const found = findEntriesWithCompounds(
    db,
    word,
    compoundRules(language),
    capitals,
  );
  const whole =
    negatedResult(db, language.negationPrefix, word, found, (rest) =>
      ownEntries(db, language, rest, capitals),
    ) ?? found;
  if (!language.elision) return whole;
  return (
    elidedResult(db, word, whole, (host) =>
      ownEntries(db, language, host, capitals),
    ) ?? whole
  );
};

/**
 * What labels the plain verbs of `hits`, reflexives' forms opening with
 * `context.impersonal.pronoun` (`se vende`, of `venderse`): an entry is one
 * if it is a verb whose lemma starts as the reflexive's does without the
 * pronoun (`vender`; `alzare` of `alzarsi`; `vendre` of `se vendre`), and is
 * no such reflexive itself. Undefined where there is none.
 */
const impersonalLabel = (
  db: DictionaryDb,
  language: Language,
  hits: ReadonlyArray<ContextHit>,
): ((entry: LookupEntry) => LookupEntry) | undefined => {
  const rule = language.context.impersonal;
  if (rule === undefined || hits.length === 0) return undefined;
  const pronoun = lookupKey(rule.pronoun);
  const elided = rule.elided === undefined ? undefined : lookupKey(rule.elided);
  const reflexives = new Set(
    loadEntries(
      db,
      hits.map((hit) => hit.id),
    ).map((entry) => lookupKey(entry.lemma)),
  );
  const stems = [...reflexives].flatMap((lemma) => {
    if (lemma.startsWith(`${pronoun} `))
      return [lemma.slice(pronoun.length + 1)];
    if (elided !== undefined && lemma.startsWith(elided)) {
      return [lemma.slice(elided.length)];
    }
    if (lemma.endsWith(pronoun) && lemma.length > pronoun.length) {
      return [lemma.slice(0, -pronoun.length)];
    }
    return [];
  });
  if (stems.length === 0) return undefined;
  return (entry) => {
    const lemma = lookupKey(entry.lemma);
    return entry.pos === "VERB" &&
      !reflexives.has(lemma) &&
      stems.some((stem) => lemma.startsWith(stem)) &&
      entry.labels?.includes(rule.label) !== true
      ? { ...entry, labels: [...(entry.labels ?? []), rule.label] }
      : entry;
  };
};

/** Entries that read the same: same lemma (spacing aside: `и т. д.`, `и т.д.`), part of speech and senses. */
const entryId = (entry: LookupEntry) =>
  JSON.stringify([
    entry.lemma.toLowerCase().replace(/\s+/g, ""),
    entry.pos,
    entry.senses,
  ]);

/**
 * The entries for `word`, before they become headwords: with `context`, by
 * the language's path (the analyzer's, or `spacedLookup`), else its own.
 */
const contextLookup = (
  db: DictionaryDb,
  language: Language,
  word: string,
  context?: string,
  at?: number,
): LookupResult => {
  const analyzed = language.context.analyzer !== undefined;
  if (context === undefined || context.trim() === "") {
    const plain = ownEntries(db, language, word);
    // No sentence was sent and the word has no entry. If the language has an
    // analyzer, let it split the word by itself, as it would in a sentence:
    // `お送り` has no entry, but the analyzer reads it as the prefix `お` and
    // `送り`, a form of `送る`, so the lookup shows `送る`.
    if (plain.entries.length > 0 || !analyzed) return plain;
    return analyzedLookup(db, word, word, language) ?? plain;
  }
  // The word the analyzer finds around the click; when that is just the
  // word, its own entries.
  if (analyzed) {
    return (
      analyzedLookup(db, word, context, language, at) ??
      ownEntries(db, language, word)
    );
  }
  return spacedLookup(db, language, word, context, at);
};

/** A card's entry with the noun of its slot: headword and first gloss. */
const nounCard = (entry: LookupEntry, hit: CardHit): Partial<LookupEntry> => {
  if (hit.noun === undefined) return {};
  const [first, ...rest] = entry.senses;
  return {
    lemma: hit.noun.lemma,
    senses: [
      {
        ...first!,
        glosses: first!.glosses.map((gloss) =>
          nounGloss(gloss, hit.noun!.name),
        ),
      },
      ...rest,
    ],
  };
};

/**
 * The entries for `word` in `context`, in a language written with spaces:
 * the entries that match the sentence come first: the construction card the
 * word is part of there (`мне нравится`), the phrases it is part of, then the abbreviation it is a piece of (`т` in `т.д.`), then
 * the hyphen-joined word it is part of (`что` in `что-нибудь`), then the
 * separable verb it belongs to, then the word's own entries (and their
 * segments, re-indexed), in the order its neighbours give them
 * (`features/neighbours.ts`). An own entry already shown that way is dropped.
 * A reflexive used impersonally (`si ritiene che`: `ritenersi`), or a
 * reflexive separable verb whose pronoun doesn't agree (`er lässt mich ...
 * nieder`), comes last, unless it is one of the word's own entries, which
 * keep their place; either way it says what it covers (`match`). Where a
 * reflexive's form opens with the pronoun that may make it impersonal (`se
 * vende`), its plain verb among the word's own entries (`vender`) gets
 * `context.impersonal.label`.
 */
const spacedLookup = (
  db: DictionaryDb,
  language: Language,
  word: string,
  context: string,
  at?: number,
): LookupResult => {
  // The features' token indexes are into this same tokenization.
  const tokens = tokenize(context, language.code);
  const clicked = positionsOf(tokens, word, language.code, { context, at });
  const capitalInside =
    language.context.capitalNouns &&
    capitalisedInside(context, tokens, clicked);
  // The word's own entries, ordered by its neighbours where the language
  // says how (`je passe` opens on `passer`), their case narrowed by a
  // preposition before (`у брата`: genitive).
  const base = narrowedByPreposition(
    db,
    language,
    tokens,
    clicked,
    orderByNeighbours(
      db,
      language,
      word,
      tokens,
      clicked,
      ownEntries(db, language, word, {
        capitalInside,
        capitalNext: capitalInside && capitalisedNext(tokens, clicked),
        nominalized:
          capitalInside &&
          preceded(tokens, clicked, new Set(language.context.nominalizers)),
      }),
    ),
  );

  const among = (hits: ReadonlyArray<ContextHit>) => (hit: ContextHit) =>
    hits.some((other) => other.id === hit.id);
  const constructionHits = constructionHitsOf(db, word, context, language, at);
  const allPhraseHits = phraseEntryIds(db, word, context, language, at);
  // An impersonal `se dice` is shown after the word's own entries.
  const phraseHits = allPhraseHits.filter((hit) => hit.after !== true);
  const abbreviationHits = abbreviationEntryIds(
    db,
    word,
    context,
    language,
    at,
  ).filter((hit) => !among(phraseHits)(hit));
  const hyphenHits = hyphenEntryIds(db, word, context, language, at).filter(
    (hit) => !among(phraseHits)(hit) && !among(abbreviationHits)(hit),
  );
  const allSeparableHits = language.context.separableVerbs
    ? separableEntryIds(db, word, context, language, at).filter(
        (hit) => !among(phraseHits)(hit),
      )
    : [];
  const separableHits = allSeparableHits.filter((hit) => hit.after !== true);
  const afterHits = [...allPhraseHits, ...allSeparableHits].filter(
    (hit) => hit.after === true,
  );
  const hits = [
    ...constructionHits,
    ...phraseHits,
    ...abbreviationHits,
    ...hyphenHits,
    ...separableHits,
  ];
  // A hit that is one of the word's own entries (`lubiła bawić się`:
  // `lubić się`) keeps what the form is in it (`past`).
  const ownGrammar = new Map(
    base.entries.flatMap((entry) =>
      entry.formGrammar === undefined
        ? []
        : [[entryId(entry), entry.formGrammar] as const],
    ),
  );
  const seen = new Set<string>();
  const first = dropLiteralPointers(
    loadEntries(
      db,
      hits.map((hit) => hit.id),
    ).map((entry, i) => ({
      ...entry,
      // A card says what it is (`languages/<lang>/labels.toml`), and with a
      // noun in its slot, says it of the noun (`брату нравится`, `брат likes`).
      ...(i < constructionHits.length
        ? {
            labels: [...(entry.labels ?? []), CONSTRUCTION_LABEL],
            ...nounCard(entry, constructionHits[i]!),
          }
        : {}),
      match: matchStrings(context, tokens, hits[i]!.tokens),
    })),
  )
    // Matched without literal pointers, as the own entries were read and as
    // `shown` below compares them.
    .map((entry) => {
      const grammar = ownGrammar.get(entryId(entry));
      return grammar === undefined ? entry : { ...entry, formGrammar: grammar };
    })
    .filter((entry) => {
      const id = entryId(entry);
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    });
  const ownIds = new Set(base.entries.map(entryId));
  const firstIds = new Set(first.map(entryId));
  const afterEntries = dropLiteralPointers(
    loadEntries(
      db,
      afterHits.map((hit) => hit.id),
    ).map((entry, i) => ({
      ...entry,
      match: matchStrings(context, tokens, afterHits[i]!.tokens),
    })),
  );
  // What an own entry shown last would cover, had it not kept its place.
  const afterMatch = new Map(
    afterEntries.map((entry) => [entryId(entry), entry.match] as const),
  );
  const last = afterEntries.filter((entry) => {
    const id = entryId(entry);
    if (ownIds.has(id) || firstIds.has(id)) return false;
    firstIds.add(id);
    return true;
  });
  const label = impersonalLabel(
    db,
    language,
    allPhraseHits.filter((hit) => hit.impersonal === true),
  );
  if (first.length === 0 && last.length === 0 && afterMatch.size === 0) {
    return label === undefined
      ? base
      : { ...base, entries: base.entries.map(label) };
  }

  const shown = new Set(first.map(entryId));
  const newIndex = new Map<number, number>();
  const rest = base.entries
    .filter((entry, i) => {
      if (shown.has(entryId(entry))) return false;
      newIndex.set(i, first.length + newIndex.size);
      return true;
    })
    .map((entry) => {
      const match = afterMatch.get(entryId(entry));
      const matched = match === undefined ? entry : { ...entry, match };
      return label === undefined ? matched : label(matched);
    });
  const segments = base.segments?.map((segment) => {
    const entries = segment.entries?.flatMap((i) => {
      const moved = newIndex.get(i);
      return moved === undefined ? [] : [moved];
    });
    return entries === undefined || entries.length === 0
      ? { text: segment.text }
      : { text: segment.text, entries };
  });
  return {
    entries: [...first, ...rest, ...last],
    ...(segments !== undefined ? { segments } : {}),
  };
};

/**
 * A `/v1/lookup` result, with headwords as the protocol sends them
 * (`presentResult`). A headword with its article (`der See`, how `see` names
 * it) finds the entries with that headword.
 */
export const lookupWord = (
  db: DictionaryDb,
  language: Language,
  word: string,
  context?: string,
  at?: number,
): LookupResult => {
  const article = articleLookup(language, word);
  if (article !== undefined) {
    const found = presentResult(
      db,
      language,
      findEntriesWithCompounds(db, article.word, compoundRules(language)),
    ).entries.filter((entry) => entry.lemma === article.headword);
    if (found.length > 0) return { entries: found };
  }
  return presentResult(
    db,
    language,
    contextLookup(db, language, word, context, at),
    { word, ...(context !== undefined ? { context } : {}) },
  );
};
