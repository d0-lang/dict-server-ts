import { parseFeatures } from "@dict/core/features";
import { withArticle } from "@dict/core/headword";
import { lookupKey, withoutStress } from "@dict/core/lookupKey";
import { FormSource, GRAMMAR_SOURCE_POS } from "@dict/core/schema";
import {
  isDegreeGloss,
  isDerivationNote,
  isMadeFromGloss,
  isPointerGloss,
} from "../../transform/rules.ts";
import type { WriterContext } from "./context.ts";
import { MAX_CHAIN_STEPS } from "./context.ts";
import { madeMeaning } from "./madeWords.ts";

/** Most short meanings a derived sense shows, and most words in each. */
const BRIEF_MEANINGS = 3;
const BRIEF_WORDS = 5;
/** Words past which a first gloss with nothing short is cut to its first part. */
const LONG_GLOSS_WORDS = 12;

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

/** A comma that is no part of a number (`1,000`). */
const COMMA = String.raw`,(?!\d{3})`;

/**
 * The short meanings at the start of a part between semicolons: its comma
 * parts until one has more than five words or only qualifies. Later parts of a
 * description aren't meanings ("a town in Ascoli Piceno, Marche" is no
 * "Marche").
 */
const shortParts = (segment: string): ReadonlyArray<string> => {
  const parts: Array<string> = [];
  for (const part of segment.split(new RegExp(COMMA))) {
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

const wordCount = (text: string) => text.split(" ").length;

/** A first gloss with nothing short: whole, or a long one up to its first comma. */
const firstGloss = (text: string): string => {
  const head = text.split(new RegExp(`${COMMA}|;`))[0]!.trim();
  return wordCount(text) > LONG_GLOSS_WORDS && wordCount(head) > BRIEF_WORDS
    ? head
    : text.replace(/\.$/, "");
};

/**
 * What a derived sense says its base means: up to three short meanings. A
 * semicolon starts another meaning, in a gloss as between the base's senses;
 * the first of each comes before the second of any, with the punctuation kept
 * (`to use, to utilise, to employ`; `castle; lock`). The base's first gloss is
 * its usual meaning, so it stays when nothing in it is short (`to give a cold
 * to somebody; to overchill`), a long one up to its first comma (`a title or
 * form of address for a woman; madam`).
 */
export const briefMeanings = (meanings: ReadonlyArray<string>): string => {
  const groups = meanings.flatMap((meaning, i) => {
    const text = withoutBrackets(meaning);
    const short = text.split(";").map(shortParts);
    return i === 0 && short.every((parts) => parts.length === 0)
      ? [[firstGloss(text || meaning)]]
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

/**
 * `as` between `before` and `after`, which may already hold the punctuation it
 * starts or ends with (the hyphen of `-eur`, the period of `п. п.`).
 */
const replaced = (before: string, as: string, after: string): string => {
  const lead = /^[^\p{L}\p{M}\p{N}]*/u.exec(as)![0];
  const tail = /[^\p{L}\p{M}\p{N}]*$/u.exec(as)![0];
  return [
    before.endsWith(lead)
      ? before.slice(0, before.length - lead.length)
      : before,
    as,
    after.startsWith(tail) ? after.slice(tail.length) : after,
  ].join("");
};

/** Words at the even indexes, what separates them at the odd ones. */
const wordsAndGaps = (text: string) => text.split(/([^\p{L}\p{M}\p{N}]+)/u);

/**
 * `opening` with the words spelling `name` (stress marks and case aside)
 * written as `as`; as it is when they differ from `as` only in capitals.
 */
const rewriteName = (
  opening: string,
  name: string,
  as: string,
  spelled: (word: string) => string = lookupKey,
): string | undefined => {
  const wanted = wordsAndGaps(name)
    .filter((word, i) => i % 2 === 0 && word !== "")
    .map(spelled);
  const parts = wordsAndGaps(opening);
  // The base follows the kind ("diminutive of"), whose words aren't it.
  const of = parts.indexOf("of");
  for (let start = of + 1; start < parts.length; start++) {
    if (
      start % 2 === 0 &&
      wanted.length > 0 &&
      wanted.every((word, k) => spelled(parts[start + 2 * k] ?? "") === word)
    ) {
      const end = start + 2 * wanted.length - 1;
      const written = replaced(
        parts.slice(0, start).join(""),
        as,
        parts.slice(end).join(""),
      );
      return written.toLowerCase() === opening.toLowerCase()
        ? opening
        : written;
    }
  }
  return undefined;
};

/** The base a derived sense links: its lemma, and its headword. */
type Link = { readonly lemma: string; readonly headword: string };

/**
 * The opening with the base written as its headword (`diminutive of das
 * Feuer`, `verbal noun of uwziąć się`), or undefined when it doesn't name the
 * base. A client links the words of a sense that spell the `see` word, and
 * the whole sense when none do, so a base the opening doesn't name isn't
 * linked.
 */
/** The longest a second definition may make `leadingDefinitions`' text. */
const MAX_DEFINITIONS_LENGTH = 160;

/**
 * What a derived sense says its base means where the glosses are
 * definitions (`Pair.definitions`): sentences (`tāds, kas pārvietojoties spēj
 * veikt lielu attālumu`) that short parts would cut to nothing. The base's
 * first definition whole, without its labels, and the second where both fit
 * in `MAX_DEFINITIONS_LENGTH`.
 */
export const leadingDefinitions = (
  definitions: ReadonlyArray<string>,
): string => {
  const texts = [
    ...new Set(
      definitions
        .map((text) =>
          text
            .replace(/^\([^()]*\)\s*/, "")
            .trim()
            .replace(/[.;:]$/, ""),
        )
        .filter((text) => text !== ""),
    ),
  ];
  const [first, second] = texts;
  if (first === undefined) return "";
  return second !== undefined &&
    first.length + second.length + 2 <= MAX_DEFINITIONS_LENGTH
    ? `${first}; ${second}`
    : first;
};

export const nameBase = (
  opening: string,
  { lemma, headword }: Link,
  particles: ReadonlyArray<string> = [],
): string | undefined => {
  // Capitals the lemma doesn't have name a title or a person (`abbreviation
  // of Madame`), which `la madame` isn't.
  const capital = lemma.charAt(0).toUpperCase() + lemma.slice(1);
  if (
    capital !== lemma &&
    rewriteName(opening, capital, capital, (word) => word) !== undefined
  ) {
    return opening;
  }
  const words = lemma.split(" ");
  const bare =
    words.length > 1 && particles.includes(words.at(-1)!)
      ? [words.slice(0, -1).join(" ")]
      : [];
  for (const name of [headword, lemma, ...bare]) {
    const named = rewriteName(opening, name, headword);
    if (named !== undefined) return named;
  }
  return undefined;
};

/**
 * The base to link of those spelled like it: the one the opening writes just
 * so (`вене́ц` "crown", not `ве́нец` "Viennese"; `Anglais` the person, not
 * `anglais`), else with the same capitals, stress marks aside, else the first.
 */
export const pickLink = (
  opening: string,
  links: ReadonlyArray<Link>,
): Link | undefined => {
  const writtenAs = (spelled: (word: string) => string) =>
    links.find(
      ({ lemma }) => rewriteName(opening, lemma, lemma, spelled) !== undefined,
    );
  return writtenAs((word) => word) ?? writtenAs(withoutStress) ?? links[0];
};

/** Meanings copied from a base word, and the entries they were read from. */
type Meanings = {
  readonly meanings: ReadonlyArray<string>;
  readonly from: ReadonlyArray<number>;
  /**
   * The entries `see` may link, best first: the base's, or those of the word
   * it is only a link to.
   */
  readonly links?: ReadonlyArray<Link>;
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
  addPages,
  derivedByEntry,
  naming,
  definitions,
}: WriterContext) => {
  const entriesOf = sqlite.query<{ id: number; source_pos: string }, [string]>(
    `SELECT e.id, e.source_pos FROM lemma_rows f JOIN entries e ON e.id = f.entry_id
     WHERE f.form = ? ORDER BY e.id`,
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
  // A rewritten sense keeps its examples and other parts of speech.
  type Row = {
    glosses: Array<string>;
    see: string | null;
    examples: string | null;
    alsoPos: string | null;
  };
  const sensesOf = (id: number): Array<Row> =>
    sqlite
      .query<
        {
          glosses: string;
          see: string | null;
          examples: string | null;
          also_pos: string | null;
        },
        [number]
      >(
        "SELECT glosses, see, examples, also_pos FROM senses WHERE entry_id = ? ORDER BY idx",
      )
      .all(id)
      .map((row) => ({
        glosses: JSON.parse(row.glosses) as Array<string>,
        see: row.see,
        examples: row.examples,
        alsoPos: row.also_pos,
      }));
  const insertSense = sqlite.prepare(
    "INSERT INTO senses (entry_id, idx, glosses, see, examples, also_pos) VALUES (?, ?, ?, ?, ?, ?)",
  );
  const headOf = sqlite.query<
    { lemma: string; pos: string; features: string | null },
    [number]
  >("SELECT lemma, pos, features FROM entries WHERE id = ?");
  const linkOf = (id: number): Link => {
    const { lemma, pos, features } = headOf.get(id)!;
    return {
      lemma,
      headword:
        withArticle(naming, lemma, pos, parseFeatures(features))?.text ?? lemma,
    };
  };
  /**
   * `links`, with no article on a word the meanings of `from` give several
   * (`el papa` "pope", `la papa` "potato"), or one with and one without
   * (`il forte` "fort", `forte` "strong").
   */
  const agreed = (
    links: ReadonlyArray<Link>,
    from: ReadonlyArray<number>,
  ): ReadonlyArray<Link> => {
    const read = from.map(linkOf);
    return links.map((link) =>
      read.some(
        ({ lemma, headword }) =>
          lemma === link.lemma && headword !== link.headword,
      )
        ? { ...link, headword: link.lemma }
        : link,
    );
  };
  const linkTargets = sqlite.query<{ lemma: string }, [string]>(
    "SELECT lemma FROM form_of_pending WHERE form = ?",
  );

  const meaningsOf = (
    word: string,
    sourcePos: string,
    seen: ReadonlySet<string>,
    of?: { readonly gloss: string; readonly id: number },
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

    const own = entriesOf.all(word);
    const spelled =
      own.length > 0 ? own : reflexiveOf.all(word, FormSource.Inflection);
    // Of the words spelled alike, those the sense writes with their marks
    // (`عَلَّمَ` "to teach", not `عَلِمَ` "to know"). Capitals don't
    // count: the abbreviation of "South" is the direction, not the surname.
    const meant =
      of === undefined
        ? []
        : spelled.filter(({ id }) => {
            const { lemma } = headOf.get(id)!;
            return (
              id !== of.id &&
              rewriteName(of.gloss, lemma, lemma, (word) =>
                word.toLowerCase(),
              ) !== undefined
            );
          });
    const all =
      meant.length > 0 ? meant : spelled.filter(({ id }) => id !== of?.id);
    if (all.length === 0) {
      return follow(linkTargets.all(word).map((row) => row.lemma));
    }
    const samePos = all.filter((e) => e.source_pos === sourcePos);
    // The grammar line of a word spelled alike says what it does, which is no
    // meaning of a noun made from a verb (`يَتْم` "to orphan", beside `يَتِمُّ`).
    const elsewhere = all.filter((e) => e.source_pos !== sourcePos);
    const others =
      of !== undefined && isMadeFromGloss(of.gloss)
        ? elsewhere.filter((e) => e.source_pos !== GRAMMAR_SOURCE_POS)
        : [];
    const otherPos = others.length > 0 ? others : elsewhere;
    const links = [...samePos, ...otherPos].map((entry) => linkOf(entry.id));
    for (const group of [samePos, otherPos]) {
      const from: Array<number> = [];
      const meanings = group.flatMap((entry) => {
        const own = sensesOf(entry.id).flatMap(({ glosses }) => {
          if (derivedByEntry.get(entry.id)?.has(glosses[0]!)) return [];
          const kept = glosses.filter((gloss) => !isPointerGloss(gloss));
          // A definition is a sentence: the group's first is its meaning.
          const meaning = definitions ? (kept[0] ?? "") : kept.join("; ");
          return meaning === "" ? [] : [meaning];
        });
        if (own.length > 0) from.push(entry.id);
        return own;
      });
      if (meanings.length > 0)
        return {
          meanings: [...new Set(meanings)],
          from,
          links: agreed(links, from),
        };
      const viaChain = follow(
        group.flatMap((entry) =>
          [...(derivedByEntry.get(entry.id)?.values() ?? [])].flatMap(
            (sense) => sense.bases,
          ),
        ),
      );
      if (viaChain.meanings.length > 0) return { ...viaChain, links };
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
      const found = sense.bases.map((base) =>
        meaningsOf(base, sourcePos, new Set(), { gloss, id: entryId }),
      );
      found.forEach((base) => base.from.forEach((id) => from.add(id)));
      const meanings = found.flatMap((base) => base.meanings);
      if (meanings.length === 0) {
        counts.derivedBare++;
        return [row];
      }
      counts.derivedCopied++;
      if (sense.style === "same") {
        return meanings.map((meaning, i): Row => ({
          glosses: [meaning],
          see: null,
          examples: i === 0 ? row.examples : null,
          alsoPos: i === 0 ? row.alsoPos : null,
        }));
      }
      // One sense: the opening once, then a little of what the base means.
      // The base is a link for the rest.
      let opening = gloss.replace(/[\s.,;:]+$/, "");
      const see: Array<string> = [];
      for (const { links = [] } of found) {
        const link = pickLink(opening, links);
        if (link === undefined || see.includes(link.lemma)) continue;
        const named = nameBase(opening, link, naming.reflexiveParticles);
        if (named === undefined) continue;
        opening = named;
        see.push(link.lemma);
      }
      return [
        {
          ...row,
          glosses: [
            AGENT_NOUN.test(opening)
              ? opening
              : `${opening}: ${definitions ? leadingDefinitions(meanings) : briefMeanings(meanings)}`,
          ],
          // Not the row's own: subsense synonyms the brief text leaves out.
          see: see.length > 0 ? JSON.stringify(see) : null,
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
      rows.forEach(({ glosses, see, examples, alsoPos }, idx) => {
        insertSense.run(
          entryId,
          idx,
          JSON.stringify(glosses),
          see,
          examples,
          alsoPos,
        );
        counts.senses++;
      });
    }
  })();
};

/** A note and the meaning after it in one gloss: `singulative of تُفَّاح (tuffāḥ): apple`. */
const NOTE_AND_MEANING =
  /^((?:.+? of (?:[^():]+ \([^()]*\))+)|(?:[^():]+? of [^():]+)): (.+)$/u;

const DEGREE_OR_ADVERB_OF =
  /^(?:(?:comparative|superlative)(?: degree)?|adverb) of ([^()]+?)(?: \(|$)/iu;

/** A note with the meaning of the word it is made from, which has the same: not `elative`, whose word is "good" for "better". */
const NOTE_QUOTING =
  /^(?:female equivalent|singulative|synonym|(?:[a-z]+ ){0,2}diminutive|(?:most )?endearing form|augmentative) of [^()]+ \([^()“”]*“([^“”]+)”\)$/iu;

/**
 * A sense that starts by saying what the word is made from says it after what
 * the word means (`import.meaningsFirst`): Arabic `أَفْضَل` is "better; best",
 * then "elative degree of فَضِيل". One with nothing else says what the
 * other word means first (`بُرْتُقَالَة`: "orange", then "singulative of
 * بُرْتُقَال"), and keeps its note where that isn't said. A comparative, a
 * passive or a participle says what it means itself (`madeMeaning`), a degree
 * or an adverb of what the other word opens on (`opensOn`), which may be
 * another of its senses than the note quotes.
 */
export const noteLast = (
  glosses: ReadonlyArray<string>,
  {
    perfective = false,
    opensOn = () => undefined,
  }: {
    readonly perfective?: boolean;
    readonly opensOn?: (word: string) => string | undefined;
  } = {},
): ReadonlyArray<string> => {
  const [note, ...meanings] = glosses;
  if (note === undefined || !isDerivationNote(note)) return glosses;
  if (meanings.length > 0) return [...meanings, note];
  const quoted = NOTE_QUOTING.exec(note)?.[1];
  if (quoted !== undefined) {
    // `female equivalent of سَارِق (sāriq, “male thief”)`: "thief".
    return [quoted.replace(/^male /iu, ""), note];
  }
  const [, only, meaning] = NOTE_AND_MEANING.exec(note) ?? [];
  if (only === undefined || meaning === undefined) return glosses;
  // The other word's meaning, which `copyDerivedMeanings` wrote, isn't this
  // one's: "passive of використо́вувати: to use" is "to be used".
  const word = DEGREE_OR_ADVERB_OF.exec(only)?.[1];
  const first = word === undefined ? undefined : opensOn(word);
  // Nothing is made of a meaning the note says itself ("best").
  const quotedMade = madeMeaning(only, meaning, perfective);
  const made =
    (quotedMade === undefined || first === undefined
      ? undefined
      : madeMeaning(only, first)) ?? quotedMade;
  return made === undefined ? [meaning, only] : [made, note];
};

/** `noteLast` on every sense. */
export const putNotesLast = ({ sqlite }: WriterContext) => {
  const update = sqlite.prepare<void, [string, number, number]>(
    "UPDATE senses SET glosses = ? WHERE entry_id = ? AND idx = ?",
  );
  const rows = sqlite
    .query<
      { id: number; idx: number; glosses: string; features: string | null },
      []
    >(
      `SELECT s.entry_id AS id, s.idx, s.glosses, e.features
       FROM senses s JOIN entries e ON e.id = s.entry_id
       WHERE s.glosses LIKE '% of %'`,
    )
    .all();
  // What each adjective and adverb opens on, by its spelling with the marks.
  const first = new Map(
    sqlite
      .query<{ lemma: string; gloss: string }, []>(
        `SELECT e.lemma, s.glosses ->> 0 AS gloss
         FROM entries e JOIN senses s ON s.entry_id = e.id AND s.idx = 0
         WHERE e.pos IN ('ADJ', 'ADV') ORDER BY e.id DESC`,
      )
      .all()
      .map(({ lemma, gloss }) => [lemma, gloss]),
  );
  const opensOn = (word: string) => first.get(word);
  sqlite.transaction(() => {
    for (const { id, idx, glosses, features } of rows) {
      const before = JSON.parse(glosses) as ReadonlyArray<string>;
      const aspect = parseFeatures(features).Aspect ?? [];
      const perfective = aspect.length === 1 && aspect[0] === "Perf";
      const after = noteLast(before, { perfective, opensOn });
      if (after !== before) update.run(JSON.stringify(after), id, idx);
    }
  })();
};

/**
 * Each entry's meanings before its senses that say how the word is made
 * ("verbal noun of كَاتَبَ" after "book"), each kept in its order
 * (`import.meaningsFirst`).
 */
export const putMeaningsFirst = ({ sqlite }: WriterContext) => {
  const byEntry = Map.groupBy(
    sqlite
      .query<{ id: number; idx: number; gloss: string }, []>(
        `SELECT entry_id AS id, idx, glosses ->> 0 AS gloss FROM senses
         ORDER BY entry_id, idx`,
      )
      .all(),
    (row) => row.id,
  );
  // By way of negative numbers: `idx` is unique in an entry.
  const move = sqlite.prepare<void, [number, number, number]>(
    "UPDATE senses SET idx = ? WHERE entry_id = ? AND idx = ?",
  );
  sqlite.transaction(() => {
    for (const [id, rows] of byEntry) {
      const last = rows.filter((row) => isMadeFromGloss(row.gloss));
      if (last.length === 0 || last.length === rows.length) continue;
      const order = [...rows.filter((row) => !last.includes(row)), ...last];
      if (order.every((row, i) => row === rows[i])) continue;
      order.forEach((row, i) => move.run(-i - 1, id, row.idx));
      order.forEach((_, i) => move.run(i, id, -i - 1));
    }
  })();
};
