import {
  dropLiteralPointers,
  isArchaic,
  loadEntries,
  type LookupEntry,
  type LookupResult,
  type Segment,
} from "../common/entries.ts";
import { matchStrings } from "../common/tokenize.ts";
import type { Hit, Hits } from "./hits.ts";
import { impersonalLabel } from "./impersonal.ts";
import type { Sentence } from "./sentence.ts";

/** Entries that read the same: same lemma (spacing aside: `и т. д.`, `и т.д.`), part of speech and senses. */
const entryId = (entry: LookupEntry) =>
  JSON.stringify([
    entry.lemma.toLowerCase().replace(/\s+/g, ""),
    entry.pos,
    entry.senses,
  ]);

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
      return {
        ...(hit.mark?.(entry) ?? entry),
        match: matchStrings(s.context, s.tokens, hit.tokens),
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
 * A name of several words the sentence writes in lowercase: `los lagos` are
 * lakes before the region `Los Lagos`, `la mattina` the morning before a
 * surname. It is still shown, since people type names in lowercase.
 */
const lowercasedName = (entry: LookupEntry): boolean =>
  entry.pos === "PROPN" &&
  capitalised(entry.lemma.split(/\s+/u).at(-1)) &&
  !capitalised(entry.match?.at(-1)?.split(/\s+/u).at(-1));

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
 * The word's own entries (`own`) with what the sentence adds around them:
 * the first hits before them, the last after them, and with those the phrases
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
  const label = impersonalLabel(
    s.db,
    s.language,
    [...hits.first, ...hits.last].filter((hit) => hit.impersonal === true),
  );
  if (first.length === 0 && last.length === 0 && afterMatch.size === 0) {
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
  living.forEach(({ i }, k) => moved.set(i, first.length + k));
  archaic.forEach(({ i }, k) =>
    moved.set(i, first.length + living.length + last.length + k),
  );
  const finish = (entry: LookupEntry): LookupEntry => {
    const match = afterMatch.get(entryId(entry));
    const matched = match === undefined ? entry : { ...entry, match };
    return label === undefined ? matched : label(matched);
  };
  return {
    entries: [
      ...first,
      ...living.map(({ entry }) => finish(entry)),
      ...last,
      ...archaic.map(({ entry }) => finish(entry)),
    ],
    ...(own.segments !== undefined
      ? { segments: reindexed(own.segments, moved) }
      : {}),
  };
};
