import { lookupKey } from "@dict/core/lookupKey";
import {
  dropLiteralPointers,
  isArchaic,
  loadEntries,
  type LookupEntry,
  type LookupResult,
  type Segment,
} from "../common/entries.ts";
import { formRows } from "../common/forms.ts";
import { matchStrings } from "../common/tokenize.ts";
import type { Hit, Hits } from "./hits.ts";
import { impersonalLabel } from "./impersonal.ts";
import type { Sentence } from "./sentence.ts";
import { whoOfHit } from "./who.ts";

/** Entries that read the same: same lemma (spacing aside: `и т. д.`, `и т.д.`), part of speech and senses. */
const entryId = (entry: LookupEntry) =>
  JSON.stringify([
    entry.lemma.toLowerCase().replace(/\s+/g, ""),
    entry.pos,
    entry.senses,
  ]);

/** An elided word and the word it is written onto (`n'` + `ai`). */
const ELIDED = /^(\p{L}+['’])(?=\p{L})/u;

/**
 * What a hit covers, as offsets in the context. The clicked word is always
 * covered whole, as the client asked for it (protocol, `match`). Of another
 * word, an elided word written onto it that is no part of the entry is left
 * out: `faim` of `je n'ai plus faim` underlines `ai` and `faim`.
 */
const spansOf = (
  s: Sentence,
  hit: Hit,
  entry: LookupEntry,
): ReadonlyArray<readonly [number, number]> => {
  const clicked = s.clicked.map((i) => s.tokens[i]!);
  if (hit.spans !== undefined) {
    return hit.spans.map(([start, end]) => {
      const word = clicked.find((one) => one.start < end && start < one.end);
      return word === undefined ? [start, end] : [word.start, word.end];
    });
  }
  const words = new Set(
    entry.lemma.split(/\s+|(?<=['’])/u).map((word) => lookupKey(word)),
  );
  const reflexive = words.has("se") || words.has("s'");
  return hit.tokens.map((i) => {
    const { start, end } = s.tokens[i]!;
    const elided = ELIDED.exec(s.context.slice(start, end))?.[1];
    // A piece of a hyphen-joined word (`l'après-midi`) stays whole.
    const joined = /^[-\u2010\u2011]/u.test(s.context.slice(end));
    if (
      !s.language.elision ||
      elided === undefined ||
      joined ||
      s.clicked.includes(i)
    ) {
      return [start, end];
    }
    const rows = formRows(s.db, lookupKey(elided));
    const partOfIt =
      rows.length === 0 ||
      words.has(lookupKey(elided)) ||
      rows.some(
        ({ lemma, pos }) =>
          words.has(lookupKey(lemma)) || (reflexive && pos === "PRON"),
      );
    return [partOfIt ? start : start + elided.length, end];
  });
};

/** The hits' entries, each as its hit shows it, with what it covers in the sentence (`match`), without literal pointers. */
const entriesOf = (
  s: Sentence,
  hits: ReadonlyArray<Hit>,
): ReadonlyArray<LookupEntry> =>
  dropLiteralPointers(
    loadEntries(
      s.db,
      hits.map((hit) => hit.id),
    ).map((entry, i) => {
      const hit = hits[i]!;
      const who = whoOfHit(s, hit, entry);
      return {
        ...(who === undefined ? {} : { formGrammar: who }),
        ...(hit.mark?.(entry) ?? entry),
        match: matchStrings(s.context, spansOf(s, hit, entry)),
      };
    }),
  );

/**
 * A phrase whose words mostly mean what they say (`context.phrasesAfterWord`):
 * `elle le cherche` is "she looks for him", rarely `le chercher` "to have it
 * coming".
 */
const mostlyLiteral = (s: Sentence, entry: LookupEntry): boolean =>
  s.language.context.phrasesAfterWord.some((phrase) =>
    phrase.endsWith(" ")
      ? entry.pos === "VERB" && entry.lemma.startsWith(phrase)
      : entry.lemma === phrase,
  );

const capitalised = (text: string | undefined): boolean =>
  text !== undefined && /^\p{Lu}/u.test(text);

/**
 * A name of several words with a word the sentence writes in lowercase: `los
 * lagos` are lakes before the region `Los Lagos`, `la mattina` the morning and
 * `il libro di Marco` the book of Marco before a surname. It is still shown,
 * since people type names in lowercase.
 */
const lowercasedName = (entry: LookupEntry): boolean => {
  if (entry.pos !== "PROPN") return false;
  const lemma = entry.lemma.split(/\s+/u);
  const written = (entry.match ?? []).flatMap((text) => text.split(/\s+/u));
  return written.length === lemma.length
    ? lemma.some((word, i) => capitalised(word) && !capitalised(written[i]))
    : capitalised(lemma.at(-1)) && !capitalised(written.at(-1));
};

/** `segments` with their entries' indexes moved as `moved` says; an entry not there is gone. */
const reindexed = (
  segments: ReadonlyArray<Segment>,
  moved: ReadonlyMap<number, number>,
): ReadonlyArray<Segment> =>
  segments.map((segment) => {
    const entries = segment.entries?.flatMap((i) => {
      const to = moved.get(i);
      return to === undefined ? [] : [to];
    });
    return entries === undefined || entries.length === 0
      ? { text: segment.text }
      : { text: segment.text, entries };
  });

/**
 * `segments` with the construction shown last inside them, since outside them
 * a client shows it before the verb: first in the elided word's (`n'` of
 * `n'oublie pas`), which is its part in the click, else last in the verb's
 * (`ponerla` of `vamos a ponerla`).
 */
const withConstruction = (
  segments: ReadonlyArray<Segment>,
  at: ReadonlyArray<number>,
): ReadonlyArray<Segment> => {
  if (at.length === 0) return segments;
  const elided = segments.findIndex(({ text }) => /['’]$/u.test(text));
  return segments.map(({ text, entries = [] }, i) => {
    const shown =
      i === elided
        ? [...at, ...entries]
        : elided < 0 && i === 0
          ? [...entries, ...at]
          : entries;
    return shown.length === 0 ? { text } : { text, entries: shown };
  });
};

/**
 * The word's own entries (`own`) with what the sentence adds around them:
 * the first hits before them, the second ones after the first of them, the last
 * after them, and with those the phrases
 * `context.phrasesAfterWord` names and names written in lowercase. An own entry already
 * shown first is dropped (its segments re-indexed); a last hit that is one
 * of the own entries keeps its place there, saying what it covers (`match`).
 * Where a reflexive's form opens with the pronoun that may make it
 * impersonal (`se vende`), its plain verb among the own entries (`vender`)
 * gets `context.impersonal.label`.
 */
export const placeHits = (
  s: Sentence,
  own: LookupResult,
  hits: Hits,
): LookupResult => {
  // A hit that is one of the word's own entries (`lubiła bawić się`:
  // `lubić się`) keeps what the form is in it (`past`).
  const ownGrammar = new Map(
    own.entries.flatMap((entry) =>
      entry.formGrammar === undefined
        ? []
        : [[entryId(entry), entry.formGrammar] as const],
    ),
  );
  const seen = new Set<string>();
  const before = entriesOf(s, hits.first);
  const later = (entry: LookupEntry) =>
    mostlyLiteral(s, entry) || lowercasedName(entry);
  const first = before
    .filter((entry) => !later(entry))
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

  const ownIds = new Set(own.entries.map(entryId));
  const firstIds = new Set(first.map(entryId));
  const afterEntries = [...before.filter(later), ...entriesOf(s, hits.last)];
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
  const second = entriesOf(s, hits.second).filter(
    (entry) => !ownIds.has(entryId(entry)) && !firstIds.has(entryId(entry)),
  );
  const besides = new Set(
    entriesOf(
      s,
      hits.last.filter((hit) => hit.construction !== undefined),
    ).map(entryId),
  );
  const label = impersonalLabel(
    s.db,
    s.language,
    [...hits.first, ...hits.last].filter((hit) => hit.impersonal === true),
  );
  if (
    first.length + second.length + last.length === 0 &&
    afterMatch.size === 0
  ) {
    return label === undefined
      ? own
      : { ...own, entries: own.entries.map(label) };
  }

  // The own entries not shown first, in their order; an archaic word's after
  // the hits shown last too, after every word in use.
  const shown = new Set(first.map(entryId));
  const kept = own.entries.flatMap((entry, i) =>
    shown.has(entryId(entry)) ? [] : [{ entry, i }],
  );
  const living = kept.filter(({ entry }) => !isArchaic(entry));
  const archaic = kept.filter(({ entry }) => isArchaic(entry));
  const moved = new Map<number, number>();
  const ownCount = living.length + second.length;
  living.forEach(({ i }, k) =>
    moved.set(i, first.length + k + (k === 0 ? 0 : second.length)),
  );
  archaic.forEach(({ i }, k) =>
    moved.set(i, first.length + ownCount + last.length + k),
  );
  const finish = (entry: LookupEntry): LookupEntry => {
    const match = afterMatch.get(entryId(entry));
    const matched = match === undefined ? entry : { ...entry, match };
    return label === undefined ? matched : label(matched);
  };
  return {
    entries: [
      ...first,
      ...living.slice(0, 1).map(({ entry }) => finish(entry)),
      ...second,
      ...living.slice(1).map(({ entry }) => finish(entry)),
      ...last,
      ...archaic.map(({ entry }) => finish(entry)),
    ],
    ...(own.segments !== undefined
      ? {
          segments: withConstruction(
            reindexed(own.segments, moved),
            last.flatMap((entry, k) =>
              besides.has(entryId(entry)) ? [first.length + ownCount + k] : [],
            ),
          ),
        }
      : {}),
  };
};
