import { FormSource } from "@dict/core/schema";
import { isDegreeGloss, isPointerGloss } from "../../transform/rules.ts";
import type { WriterContext } from "./context.ts";
import { MAX_CHAIN_STEPS } from "./context.ts";

/** Most short meanings a derived sense shows, and most words in each. */
const BRIEF_MEANINGS = 3;
const BRIEF_WORDS = 5;

/**
 * A comma part that only qualifies the meaning before it, or opens a
 * description ("especially of the face", "Specifically, a clear spirit").
 */
const QUALIFIER =
  /^(?:especially|specifically|particularly|usually|typically|often|sometimes|generally|chiefly|mostly|also|or|and|but|which|who|whose|where|including|such as|by extension|hence|thus|in particular|etc|e\.g\.|i\.e\.)(?![\p{L}-])/iu;

/** `text` without its brackets, nested ones too. */
const withoutBrackets = (text: string): string => {
  const next = text.replace(/\([^()]*\)|\[[^[\]]*\]/g, " ");
  return next === text
    ? text
        .replace(/\s+/g, " ")
        .replace(/ (?=[,;:.])/g, "")
        .trim()
    : withoutBrackets(next);
};

/**
 * The short meanings at the start of a part between semicolons: its comma
 * parts until one has more than five words or only qualifies. Later parts of a
 * description aren't meanings ("a town in Ascoli Piceno, Marche" is no
 * "Marche").
 */
const shortParts = (segment: string): ReadonlyArray<string> => {
  const parts: Array<string> = [];
  // A comma before three digits is part of a number.
  for (const part of segment.split(/,(?!\d{3})/)) {
    const text = part.trim().replace(/\.$/, "");
    if (
      text === "" ||
      text.split(" ").length > BRIEF_WORDS ||
      QUALIFIER.test(text)
    ) {
      break;
    }
    parts.push(text);
  }
  return parts;
};

/**
 * What a derived sense says its base means: up to three short meanings. A
 * semicolon starts another meaning, in a gloss as between the base's senses;
 * the first of each comes before the second of any, with the punctuation kept
 * (`to use, to utilise, to employ`; `castle; lock`). The base's first gloss is
 * its usual meaning, so it stays whole when nothing in it is short (`to give
 * a cold to somebody; to overchill`).
 */
export const briefMeanings = (meanings: ReadonlyArray<string>): string => {
  const groups = meanings.flatMap((meaning, i) => {
    const text = withoutBrackets(meaning);
    const short = text.split(";").map(shortParts);
    return i === 0 && short.every((parts) => parts.length === 0)
      ? [[(text || meaning).replace(/\.$/, "")]]
      : short;
  });
  const chosen = groups.map(() => [] as Array<string>);
  const seen = new Set<string>();
  const longest = Math.max(0, ...groups.map((parts) => parts.length));
  for (let i = 0; i < longest && seen.size < BRIEF_MEANINGS; i++) {
    groups.forEach((parts, group) => {
      const part = parts[i];
      if (part === undefined || seen.size >= BRIEF_MEANINGS) return;
      if (seen.has(part)) return;
      seen.add(part);
      chosen[group]!.push(part);
    });
  }
  return chosen
    .filter((parts) => parts.length > 0)
    .map((parts) => parts.join(", "))
    .join("; ");
};

/** An agent noun's opening says what it means ("agent noun of fahren"). */
const AGENT_NOUN = /^(?:\S+\s+)?agent noun of\b/i;

/** Meanings copied from a base word, and the entries they were read from. */
type Meanings = {
  readonly meanings: ReadonlyArray<string>;
  readonly from: ReadonlyArray<number>;
};
const NONE: Meanings = { meanings: [], from: [] };

/**
 * Add the base's meaning to each derived sense: same part of speech first,
 * then any, following chains (`koteczek` -> `kotek` -> `kot`). Every result
 * is worked out from the glosses as they were written, before any is
 * replaced, so processing order can't change it. The entry then credits the
 * pages of the entries the meanings were read from too.
 */
export const copyDerivedMeanings = ({
  sqlite,
  counts,
  insertSense,
  addPages,
  derivedByEntry,
}: WriterContext) => {
  const entriesOf = sqlite.query<
    { id: number; source_pos: string },
    [string, number]
  >(
    `SELECT e.id, e.source_pos FROM forms f JOIN entries e ON e.id = f.entry_id
     WHERE f.form = ? AND f.source = ? ORDER BY e.id`,
  );
  // A verb that only exists as reflexive (`wydarzyć się`) still explains its
  // verbal noun (`wydarzenie`): its entry has the bare verb as a form.
  const reflexiveOf = sqlite.query<
    { id: number; source_pos: string },
    [string, number]
  >(
    `SELECT e.id, e.source_pos FROM forms f JOIN entries e ON e.id = f.entry_id
     WHERE f.form = ?1 AND f.source = ?2
       AND (e.lemma LIKE ?1 || ' %' OR e.lemma LIKE '% ' || ?1)
     ORDER BY e.id`,
  );
  const sensesOf = (id: number) =>
    sqlite
      .query<{ glosses: string; see: string | null }, [number]>(
        "SELECT glosses, see FROM senses WHERE entry_id = ? ORDER BY idx",
      )
      .all(id)
      .map((row) => ({
        glosses: JSON.parse(row.glosses) as Array<string>,
        see: row.see,
      }));
  const lemmaOf = sqlite.query<{ lemma: string }, [number]>(
    "SELECT lemma FROM entries WHERE id = ?",
  );
  const linkTargets = sqlite.query<{ lemma: string }, [string]>(
    "SELECT lemma FROM form_of_pending WHERE form = ?",
  );

  /** The entries of `word`, or of a verb that only exists as reflexive. */
  const entriesFor = (word: string) => {
    const own = entriesOf.all(word, FormSource.Lemma);
    return own.length > 0 ? own : reflexiveOf.all(word, FormSource.Inflection);
  };

  /** The `see` of a derived sense: its bases that have entries, as their lemmas. */
  const linkTo = (
    bases: ReadonlyArray<string>,
    sourcePos: string,
  ): string | null => {
    const lemmas = bases.flatMap((base) => {
      const all = entriesFor(base);
      const entry = all.find((e) => e.source_pos === sourcePos) ?? all[0];
      return entry === undefined ? [] : [lemmaOf.get(entry.id)!.lemma];
    });
    return lemmas.length > 0 ? JSON.stringify([...new Set(lemmas)]) : null;
  };

  const meaningsOf = (
    word: string,
    sourcePos: string,
    seen: ReadonlySet<string>,
  ): Meanings => {
    if (seen.has(word) || seen.size >= MAX_CHAIN_STEPS) return NONE;
    const visited = new Set(seen).add(word);
    const follow = (bases: ReadonlyArray<string>): Meanings => {
      for (const base of bases) {
        const found = meaningsOf(base, sourcePos, visited);
        if (found.meanings.length > 0) return found;
      }
      return NONE;
    };

    const all = entriesFor(word);
    if (all.length === 0) {
      return follow(linkTargets.all(word).map((row) => row.lemma));
    }
    const samePos = all.filter((e) => e.source_pos === sourcePos);
    const otherPos = all.filter((e) => e.source_pos !== sourcePos);
    for (const group of [samePos, otherPos]) {
      const from: Array<number> = [];
      const meanings = group.flatMap((entry) => {
        const own = sensesOf(entry.id).flatMap(({ glosses }) => {
          if (derivedByEntry.get(entry.id)?.has(glosses[0]!)) return [];
          const meaning = glosses
            .filter((gloss) => !isPointerGloss(gloss))
            .join("; ");
          return meaning === "" ? [] : [meaning];
        });
        if (own.length > 0) from.push(entry.id);
        return own;
      });
      if (meanings.length > 0)
        return { meanings: [...new Set(meanings)], from };
      const viaChain = follow(
        group.flatMap((entry) =>
          [...(derivedByEntry.get(entry.id)?.values() ?? [])].flatMap(
            (sense) => sense.bases,
          ),
        ),
      );
      if (viaChain.meanings.length > 0) return viaChain;
    }
    return NONE;
  };

  const sourcePosOf = sqlite.query<{ source_pos: string }, [number]>(
    "SELECT source_pos FROM entries WHERE id = ?",
  );
  const rewrites = [...derivedByEntry].map(([entryId, derived]) => {
    const sourcePos = sourcePosOf.get(entryId)!.source_pos;
    const from = new Set<number>();
    const rows = sensesOf(entryId).flatMap((row) => {
      const gloss = row.glosses[0]!;
      const sense = derived.get(gloss);
      if (sense === undefined) return [row];
      const meanings = sense.bases.flatMap((base) => {
        const found = meaningsOf(base, sourcePos, new Set());
        found.from.forEach((id) => from.add(id));
        return found.meanings;
      });
      if (meanings.length === 0) {
        counts.derivedBare++;
        return [row];
      }
      counts.derivedCopied++;
      if (sense.style === "same") {
        return meanings.map((meaning) => ({ glosses: [meaning], see: null }));
      }
      // One sense: the opening once, then a little of what the base means.
      // The base is a link for the rest.
      const opening = gloss.replace(/[\s.,;:]+$/, "");
      return [
        {
          glosses: [
            AGENT_NOUN.test(opening)
              ? opening
              : `${opening}: ${briefMeanings(meanings)}`,
          ],
          see: row.see ?? linkTo(sense.bases, sourcePos),
        },
      ];
    });
    // The word's own senses before its comparative ones (`później` "later"
    // before "comparative of późno").
    const ownFirst = [
      ...rows.filter((row) => !isDegreeGloss(row.glosses[0]!)),
      ...rows.filter((row) => isDegreeGloss(row.glosses[0]!)),
    ];
    rows.splice(0, rows.length, ...ownFirst);
    const seen = new Set<string>();
    return {
      entryId,
      from,
      rows: rows.filter(({ glosses }) => {
        const key = glosses.join("\u0000");
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      }),
    };
  });

  const pagesQuery = sqlite.query<{ pages: string | null }, [number]>(
    "SELECT pages FROM entries WHERE id = ?",
  );
  // Read before any entry's pages change, like the glosses.
  const pagesOf = (id: number): ReadonlyArray<string> => {
    const stored = pagesQuery.get(id)?.pages;
    return stored === null || stored === undefined ? [] : JSON.parse(stored);
  };
  const basePages = new Map(
    rewrites.flatMap(({ from }) => [...from]).map((id) => [id, pagesOf(id)]),
  );
  const deleteSenses = sqlite.prepare("DELETE FROM senses WHERE entry_id = ?");
  sqlite.transaction(() => {
    for (const { entryId, from, rows } of rewrites) {
      addPages(
        entryId,
        [...from].flatMap((id) => basePages.get(id) ?? []),
      );
      counts.senses -= deleteSenses.run(entryId).changes;
      rows.forEach(({ glosses, see }, idx) => {
        insertSense.run(entryId, idx, JSON.stringify(glosses), see);
        counts.senses++;
      });
    }
  })();
};
