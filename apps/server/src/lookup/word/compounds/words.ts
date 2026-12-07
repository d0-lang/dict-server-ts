import type { DictionaryDb } from "@dict/core/DictionaryDb";
import { caseClass, cleanWord, lookupKey } from "@dict/core/lookupKey";
import { CaseClass, FormSource } from "@dict/core/schema";
import {
  entryIdOf,
  findEntriesByForm,
  type LookupEntry,
} from "../../common/entries.ts";
import { type CompoundSplit, distinctEntries } from "./parts.ts";
import { particleVerb } from "./particles.ts";
import { combiningForms } from "./stems.ts";
import {
  type CompoundRules,
  CONTENT_POS,
  MIN_PART,
  type PartScore,
  splitCompound,
} from "./split.ts";

/** Compounds read to tell whether a modifier takes a linker. */
const ATTESTED_SCAN = 200;
/** How many compounds must read a modifier as a word the split doesn't offer, to add it. */
const FAMILY_ADDS = 2;
/** Modifiers that may be a noun less its `e` too (`Elb`, `sprach`). */
const WORD_POS: ReadonlySet<string> = new Set(["NOUN", "PROPN", "VERB"]);

/** `f` remembering its answers: every cut asks about the same pieces. */
const memo = <T>(f: (part: string) => T): ((part: string) => T) => {
  const seen = new Map<string, T>();
  return (part) => {
    if (!seen.has(part)) seen.set(part, f(part));
    return seen.get(part)!;
  };
};

const memo2 = (f: PartScore): PartScore => {
  const seen = new Map<string, number>();
  return (stem, linker) => {
    const id = `${stem}|${linker}`;
    if (!seen.has(id)) seen.set(id, f(stem, linker));
    return seen.get(id)!;
  };
};

/** German-style compounds: every part is a word form (`Gemüse|fonds`). */
export const wordCompound = (
  db: DictionaryDb,
  word: string,
  {
    linkers,
    nounLinkers,
    verbStems,
    droppedEndings = [],
    particleInfix,
  }: CompoundRules,
): CompoundSplit | undefined => {
  const capital = caseClass(cleanWord(word)) !== CaseClass.Lower;
  const key = lookupKey(word);
  const content = [...CONTENT_POS].map((p) => `'${p}'`).join(", ");
  const formScore = db.$client.query<{ score: number | null }, [string]>(
    `SELECT max(CASE WHEN f.source = ${FormSource.Lemma} AND e.pos <> 'VERB' THEN 2 ELSE 1 END) AS score
     FROM forms f JOIN entries e ON e.id = f.entry_id
     WHERE f.form = ? AND f.source <> ${FormSource.Abbreviation} AND e.pos IN (${content})`,
  );
  // `left` is a form of a noun whose lemma is `stem` (`tages` of `Tag`).
  const nounForm = db.$client.query<{ n: number }, [string, string]>(
    `SELECT count(*) AS n FROM forms f JOIN entries e ON e.id = f.entry_id
     JOIN forms l ON l.entry_id = e.id AND l.source = ${FormSource.Lemma} AND l.form = ?2
     WHERE f.form = ?1 AND f.source <> ${FormSource.Abbreviation} AND e.pos IN ('NOUN', 'PROPN')`,
  );
  // `stem` is itself a noun, adverb or number (`Mais`, `Eisen`, `links`).
  const plainLemma = db.$client.query<{ n: number }, [string]>(
    `SELECT count(*) AS n FROM forms f JOIN entries e ON e.id = f.entry_id
     WHERE f.form = ? AND f.source = ${FormSource.Lemma} AND e.pos IN ('NOUN', 'ADV', 'NUM')`,
  );
  // How common the commonest content word spelled `part` is.
  const frequencyOf = db.$client.query<{ f: number | null }, [string]>(
    `SELECT max(e.frequency) AS f FROM forms f JOIN entries e ON e.id = f.entry_id
     WHERE f.form = ? AND f.source <> ${FormSource.Abbreviation} AND e.pos IN (${content})`,
  );
  const frequency = memo((part: string) => frequencyOf.get(part)!.f ?? 0);
  // Noun lemmas spelled `stem + linker` and more (a range scan of the index).
  const nounsAfter = db.$client.query<{ form: string }, [string, string]>(
    `SELECT f.form FROM forms f JOIN entries e ON e.id = f.entry_id
     WHERE f.form > ?1 AND f.form < ?2 AND f.source = ${FormSource.Lemma} AND e.pos = 'NOUN'
     LIMIT ${ATTESTED_SCAN}`,
  );
  // How the dictionary's compounds other than `word` read the modifier `form`.
  const familyOf = db.$client.query<
    { lemma: string; pos: string; n: number },
    [string, string]
  >(
    `SELECT e.lemma, e.pos, count(DISTINCT m.word) AS n FROM modifiers m
     JOIN entries e ON e.id = m.entry_id
     WHERE m.form = ?1 AND m.word <> ?2
     GROUP BY e.lemma, e.pos ORDER BY n DESC`,
  );
  // The out-of-use senses of an entry (`old_senses`): only a compound's
  // parts show them (`Gegen|wehr`, "defence"; `Wehr` alone is a weir).
  // By the entry's own id: two etymologies may share lemma, part of speech
  // and grammar.
  const oldSensesOf = db.$client.query<{ glosses: string }, [number]>(
    "SELECT glosses FROM old_senses WHERE entry_id = ? ORDER BY idx",
  );
  const withOldSenses = (entry: LookupEntry): LookupEntry => {
    const id = entryIdOf(entry);
    if (id === undefined) return entry;
    const old = oldSensesOf
      .all(id)
      .map((row) => JSON.parse(row.glosses) as ReadonlyArray<string>)
      .filter(
        (glosses) =>
          !entry.senses.some(
            (sense) => sense.glosses.join() === glosses.join(),
          ),
      );
    return old.length === 0
      ? entry
      : {
          ...entry,
          senses: [...entry.senses, ...old.map((glosses) => ({ glosses }))],
        };
  };
  const withOldSensesAll = (split: CompoundSplit): CompoundSplit => ({
    ...split,
    perPart: split.perPart.map((entries) => entries.map(withOldSenses)),
  });
  // A noun's first part written alone before a hyphen, with its linker
  // (`Produktions-` in "Produktions- und Lagerkosten").
  const alone = capital
    ? nounWithLinker(db, word, key, nounLinkers)
    : undefined;
  if (alone !== undefined) return withOldSensesAll(alone);
  const nounLemma = memo(
    (form: string) =>
      db.$client
        .query<{ n: number }, [string]>(
          `SELECT count(*) AS n FROM forms f JOIN entries e ON e.id = f.entry_id
           WHERE f.form = ? AND f.source = ${FormSource.Lemma} AND e.pos = 'NOUN'`,
        )
        .get(form)!.n > 0,
  );
  /**
   * How many other compounds the dictionary lists join `stem` with `linker`
   * (`Geburt|s|urkunde`, so `Geburt|s|tag`; `Fleisch|brühe` and no
   * `Fleisch|s|…`, so `Fleisch|sorte`), as far as `ATTESTED_SCAN` reads.
   * Only compounds that read one way count: `Fleischsorte` could be
   * `Fleisch|s|orte` too.
   */
  const attested = memo2((stem, linker) => {
    const prefix = stem + linker;
    // The rest is a noun, and reads as no other linker plus a noun, longer
    // or shorter (`Fleisch|sorte` is no plain join if `orte` is a noun too).
    const oneWay = (rest: string) =>
      [...rest].length >= MIN_PART &&
      nounLemma(rest) &&
      !linkers.some((other) => {
        const after = linker + rest;
        const head = after.slice(other.length);
        return (
          other !== linker &&
          after.startsWith(other) &&
          [...head].length >= MIN_PART &&
          nounLemma(head)
        );
      });
    return nounsAfter
      .all(prefix, `${prefix}\uffff`)
      .filter(({ form }) => form !== key && oneWay(form.slice(prefix.length)))
      .length;
  });
  const verbLemma = db.$client.query<{ n: number }, [string]>(
    `SELECT count(*) AS n FROM forms f JOIN entries e ON e.id = f.entry_id
     WHERE f.form = ? AND f.source = ${FormSource.Lemma} AND e.pos = 'VERB'`,
  );
  // A verb's form and no adjective's (`zuführen`, not `grau`), nor in a
  // capitalised word a noun's (`Außen|posten` is `Posten`, not `posten`).
  const verbForm = db.$client.query<{ n: number }, [string]>(
    `SELECT CASE WHEN sum(e.pos IN (${capital ? "'ADJ', 'NOUN'" : "'ADJ'"})) > 0 THEN 0
       ELSE sum(e.pos = 'VERB') END AS n
     FROM forms f JOIN entries e ON e.id = f.entry_id
     WHERE f.form = ? AND f.source <> ${FormSource.Abbreviation}`,
  );
  const stemEndings = verbStems?.endings ?? [];
  /**
   * The infinitives `stem` is the stem of: `kleb` of `kleben`, but not
   * `klebe`, since an infinitive drops the first of the endings it has.
   */
  const infinitives = memo((stem: string) =>
    stemEndings
      .map((ending) => stem + ending)
      .filter(
        (verb, i) =>
          stemEndings.find((ending) => verb.endsWith(ending)) ===
            stemEndings[i] && verbLemma.get(verb)!.n > 0,
      ),
  );
  const nounOf = db.$client.query<{ n: number }, [string]>(
    `SELECT count(*) AS n FROM forms f JOIN entries e ON e.id = f.entry_id
     WHERE f.form = ? AND f.source <> ${FormSource.Abbreviation} AND e.pos = 'NOUN'`,
  );
  const nounOrName = db.$client.query<{ n: number }, [string]>(
    `SELECT count(*) AS n FROM forms f JOIN entries e ON e.id = f.entry_id
     WHERE f.form = ? AND f.source = ${FormSource.Lemma} AND e.pos IN ('NOUN', 'PROPN')`,
  );
  // How common the commonest lemma `form` of these parts of speech is.
  const lemmaFrequencyOf = db.$client.query<
    { f: number | null },
    [string, string]
  >(
    `SELECT max(e.frequency) AS f FROM forms f JOIN entries e ON e.id = f.entry_id
     WHERE f.form = ?1 AND f.source = ${FormSource.Lemma} AND e.pos IN (?2, 'PROPN')`,
  );
  const lemmaFrequency = (forms: ReadonlyArray<string>, pos: string) =>
    Math.max(
      0,
      ...forms.map((form) => lemmaFrequencyOf.get(form, pos)!.f ?? 0),
    );
  /** The nouns `stem` is, less an ending it drops as a modifier (`schul` → `schule`). */
  const droppedNouns = memo((stem: string) =>
    droppedEndings
      .map((ending) => stem + ending)
      .filter((noun) => nounOrName.get(noun)!.n > 0),
  );
  const prefixLemma = db.$client.query<{ n: number }, [string]>(
    `SELECT count(*) AS n FROM forms WHERE form = ? AND source = ${FormSource.Lemma}`,
  );
  /** Whether `stem-` is a prefix entry (`gegen-`, `ent-`). */
  const prefixEntry = memo(
    (stem: string) => prefixLemma.get(`${stem}-`)!.n > 0,
  );
  /**
   * Whether `stem` is a noun less its `e` as a modifier: other compounds begin
   * with it (`Schul|buch`, so `Schul|gebäude`; no `Got|…`, so no `Got|land`),
   * and it is no verb prefix (`Ent|schließung` is no `Ente`).
   */
  const droppedModifier = memo(
    (stem: string) =>
      !prefixEntry(stem) &&
      droppedNouns(stem).length > 0 &&
      attested(stem, "") > 0,
  );
  /** See `PartScore`: `nounLinkers` link any noun, other linkers mostly a plural. */
  const partScore: PartScore = memo2((stem, linker) => {
    const score = formScore.get(stem)!.score ?? 0;
    // A verb stem scores as a word (`Kleb|e|streifen`, not `Klebest|reifen`).
    const verbStem =
      verbStems?.linkers.includes(linker) === true &&
      infinitives(stem).length > 0;
    // So does a noun less its `e` (`Schul|gebäude`).
    const dropped = linker === "" && droppedModifier(stem);
    if (linker === "" && score > 0 && plainLemma.get(stem)!.n > 0) return 5;
    // A prefix entry that mostly begins nouns, not verbs (`Gegen|entwurf`,
    // `Binnen|see`), scores as a lemma.
    if (linker === "" && combiningForms(db).has(stem)) return 3;
    if (score === 0) return verbStem || dropped ? 2 : 0;
    if (linker !== "" && nounForm.get(stem + linker, stem)!.n > 0) return 4;
    if (score === 2 && (linker === "" || nounLinkers.includes(linker))) {
      return 3;
    }
    // So does a noun's form joined plainly (`Zähne|putzen`).
    return verbStem || dropped || (linker === "" && nounOf.get(stem)!.n > 0)
      ? 2
      : 1;
  });
  // A capitalised compound is a noun, and so is its head: `Abschnitt|s|ende`,
  // not the verb form in `Abschnitt|sende`. An infinitive is a noun too
  // (`Fern|sehen`, not `Fern|s|ehen`). Any known form will do, scored lower.
  const nounHead = db.$client.query<{ n: number }, [string]>(
    `SELECT count(*) AS n FROM forms f JOIN entries e ON e.id = f.entry_id
     WHERE f.form = ? AND f.source <> ${FormSource.Abbreviation}
       AND (e.pos IN ('NOUN', 'PROPN') OR (e.pos = 'VERB' AND f.source = ${FormSource.Lemma}))`,
  );
  // A head is a word as written, not a stem (`Tast|ing` is no `Inge`).
  const headScore: PartScore = (head) => {
    if ((formScore.get(head)!.score ?? 0) === 0) return 0;
    return capital && nounHead.get(head)!.n > 0 ? 2 : 1;
  };
  const pieces = splitCompound(key, partScore, linkers, {
    frequency,
    headScore,
    attested,
  });
  // A particle verb Wiktionary lacks (`mit|zu|führen`, `herab|fallen`,
  // `zu|geschickt`), where the split's head is a verb form too: a verb is
  // no compound of words (`mit|zuführen`, `her|abfallen`, `zug|e|schickt`),
  // but an adjective may be (`schiefer|grau`, not `schief|ergrau`).
  const particle =
    particleInfix === undefined
      ? undefined
      : particleVerb(db, key, capital, particleInfix);
  if (
    particle !== undefined &&
    (pieces === undefined || (verbForm.get(pieces.at(-1)!.text)!.n ?? 0) > 0)
  ) {
    return withOldSensesAll(particle);
  }
  if (pieces === undefined) return undefined;
  const parts = pieces.filter((piece) => piece.part);
  // A modifier followed by a linker is a noun (`Spitze` + `n`), not `spitze` "great".
  // The linker after each part, if any.
  const linkerAfter = pieces.flatMap((piece, i) =>
    piece.part
      ? [pieces[i + 1]?.part === false ? pieces[i + 1]!.text : undefined]
      : [],
  );
  const linked = linkerAfter.map((linker) => linker !== undefined);
  /**
   * A modifier spelled as a word, and the other words it may be: its prefix
   * entry (`Ober|see` is `ober-` "upper" more than `der Ober` "waiter"); in a
   * capitalised compound, the noun it is a form of (`Rechts|form` is `Recht`
   * as much as `rechts`, `Firmen|gründer` `Firma`); the noun less its `e`
   * (`Sprach|norm` is `Sprache`; `Elb|tunnel` `Elbe` as well as `Elb`
   * "elf"); and the verb
   * it is the stem of when that verb is the commoner word (`Koch|wasser` is
   * `kochen`; `Haus|tür` no `hausen`).
   */
  const withReadings = (
    part: string,
    preferred: ReadonlyArray<LookupEntry>,
    found: ReadonlyArray<LookupEntry>,
    prefix: ReadonlyArray<LookupEntry>,
    linked: boolean,
  ) => {
    const nouns = [
      // One word, and its form (`Elb` is no `erwerbsfähiger
      // Leistungsberechtigter`, abbreviated `eLb`).
      ...(capital
        ? found.filter(
            (entry) =>
              entry.pos === "NOUN" &&
              !preferred.includes(entry) &&
              !entry.lemma.includes(" ") &&
              lookupKey(entry.lemma)[0] === part[0],
          )
        : []),
      // Not beside a grammar word or an adjective (`nicht`, no `Nichte`;
      // `alt`, no `Alte`).
      ...(linked || !preferred.every((entry) => WORD_POS.has(entry.pos))
        ? []
        : droppedEntries(part)),
    ];
    // A verb spelled as the modifier only where no noun is (`Firmen|gründer`
    // is `Firma`'s plural, not `firmen` "to confirm"; `Sprach|norm` no
    // `sprach`).
    const verbLemmas = preferred.filter((entry) => entry.pos === "VERB");
    const keptVerbs =
      capital &&
      [...preferred, ...nouns].some(
        (entry) => entry.pos === "NOUN" || entry.pos === "PROPN",
      )
        ? []
        : verbLemmas;
    // The verb's stem, or the stem and its linker (`Lese|übungen` is `lesen`
    // as well as `die Lese` "harvest").
    const stemOf = [
      ...infinitives(part),
      ...(verbStems?.linkers ?? [])
        .filter((linker) => linker !== "" && part.endsWith(linker))
        .flatMap((linker) => infinitives(part.slice(0, -linker.length))),
    ];
    const verbs =
      stemOf.length > 0 &&
      lemmaFrequency(stemOf, "VERB") > lemmaFrequency([part], "NOUN")
        ? verbEntries(stemOf)
        : [];
    return distinctEntries([
      ...preferred.filter((entry) => !verbLemmas.includes(entry)),
      ...prefix,
      ...nouns,
      ...keptVerbs,
      ...verbs,
    ]);
  };
  const droppedEntries = (part: string) =>
    droppedNouns(part).flatMap((noun) =>
      findEntriesByForm(db, noun, { abbreviations: false }).filter(
        (entry) =>
          (entry.pos === "NOUN" || entry.pos === "PROPN") &&
          lookupKey(entry.lemma) === noun,
      ),
    );
  /**
   * `entries` ordered by how many of the dictionary's compounds read the
   * modifier `form` (linker included) as each (`modifiers`), the word split
   * left out; a reading only they give comes in too, read so twice or more
   * (`Einzel|…` `einzeln`).
   * The rest keep their order, after.
   */
  const byFamily = (
    form: string,
    entries: ReadonlyArray<LookupEntry>,
  ): ReadonlyArray<LookupEntry> => {
    const family = familyOf.all(form, key);
    if (family.length === 0) return entries;
    const countOf = (entry: LookupEntry) =>
      family.find((row) => row.lemma === entry.lemma && row.pos === entry.pos)
        ?.n ?? 0;
    const added = family
      .filter(
        (row) =>
          row.n >= FAMILY_ADDS &&
          !entries.some(
            (entry) => entry.lemma === row.lemma && entry.pos === row.pos,
          ),
      )
      .flatMap((row) =>
        findEntriesByForm(db, row.lemma, { abbreviations: false }).filter(
          (entry) => entry.lemma === row.lemma && entry.pos === row.pos,
        ),
      );
    return distinctEntries(
      [...entries, ...added]
        .map((entry, at) => ({ entry, at, n: countOf(entry) }))
        .sort((a, b) => b.n - a.n || a.at - b.at)
        .map(({ entry }) => entry),
    );
  };
  const verbsOf = (part: string) => verbEntries(infinitives(part));
  const verbEntries = (infinitives: ReadonlyArray<string>) =>
    infinitives.flatMap((verb) =>
      findEntriesByForm(db, verb, { abbreviations: false }).filter(
        (entry) => entry.pos === "VERB" && lookupKey(entry.lemma) === verb,
      ),
    );
  const readings = parts.map((piece, i) => {
    const part = piece.text;
    const surface = capital ? part[0]!.toUpperCase() + part.slice(1) : part;
    const found = findEntriesByForm(db, surface, {
      abbreviations: false,
    }).filter((entry) => CONTENT_POS.has(entry.pos));
    // A capitalised compound is a noun, and so is its head (`Tag`, not
    // `tagen`). A modifier is usually a stem as it stands (`Stahl`, not
    // `stehlen`), unless it only exists as a verb stem (`Förder-`).
    const isHead = i === parts.length - 1;
    // Wiktionary's prefix entry (`sonder-` "special") explains a modifier
    // better than the verb it is also a form of (`sondern` "to separate").
    const prefix = isHead
      ? []
      : findEntriesByForm(db, `${part}-`, { abbreviations: false });
    // An infinitive head is a noun too, after the nouns it may be a form of
    // (`Nase|rümpfen`, `Hand|aufheben`).
    const preferred = isHead
      ? capital
        ? [
            ...found.filter((entry) => entry.pos === "NOUN"),
            ...found.filter(
              (entry) =>
                entry.pos === "VERB" && lookupKey(entry.lemma) === part,
            ),
          ]
        : []
      : found.filter(
          (entry) =>
            lookupKey(entry.lemma) === part &&
            (!linked[i] || entry.pos === "NOUN" || entry.pos === "PROPN"),
        );
    if (prefix.length > 0 && preferred.length === 0) return prefix;
    const verbs = () => verbsOf(part);
    // A noun less its `e` (`Schul`). Not beside a word spelled as the
    // modifier is (`nicht`, not `Nichte`). When the modifier is a verb stem
    // too, both show, the commoner first: `Schul|buch` is mostly `Schule`,
    // `Schweb|stoff` `schweben`.
    if (
      !isHead &&
      !linked[i] &&
      preferred.length === 0 &&
      droppedModifier(part)
    ) {
      const nouns = droppedEntries(part);
      if (nouns.length > 0) {
        const stemOf = verbs();
        const nounFirst =
          lemmaFrequency(droppedNouns(part), "NOUN") >=
          lemmaFrequency(infinitives(part), "VERB");
        return distinctEntries(
          nounFirst ? [...nouns, ...stemOf] : [...stemOf, ...nouns],
        );
      }
    }
    // A verb stem that is no form of its own (`ausweich`) shows the verb.
    if (!isHead && found.length === 0) return distinctEntries(verbs());
    if (!isHead && preferred.length > 0) {
      // With its linker, the modifier may be another noun's form too
      // (`Studie|n|abbruch` is `Studium`).
      const linker = linkerAfter[i];
      const withLinker =
        linker === undefined || !capital
          ? []
          : findEntriesByForm(db, surface + linker, { abbreviations: false });
      return withReadings(
        part,
        preferred,
        [...found, ...withLinker],
        linked[i]! ? [] : prefix,
        linked[i]!,
      );
    }
    // A modifier with only another word's form (`Kleb|e|streifen`) is the
    // verb whose stem it is as well.
    return distinctEntries(
      preferred.length > 0
        ? preferred
        : isHead
          ? found
          : [...found, ...verbs()],
    );
  });
  // A modifier's readings, the way the dictionary's other compounds read it
  // first (`Elb|tunnel` is `Elbe` before `Elb` "elf", `Koch|wasser`
  // `kochen` before `Koch`).
  const perPart = readings.map((entries, i) =>
    (i === parts.length - 1
      ? entries
      : byFamily(parts[i]!.text + (linkerAfter[i] ?? ""), entries)
    ).map(withOldSenses),
  );
  return { pieces, perPart };
};

/**
 * A noun lemma and the linker it takes as a modifier, as the whole word
 * (`Produktion|s`): the first part of a compound written alone. Undefined
 * when the word is no such noun and linker.
 */
const nounWithLinker = (
  db: DictionaryDb,
  word: string,
  key: string,
  nounLinkers: ReadonlyArray<string>,
): CompoundSplit | undefined => {
  for (const linker of nounLinkers) {
    const noun = key.slice(0, key.length - linker.length);
    if (!key.endsWith(linker) || [...noun].length < MIN_PART) continue;
    const surface = cleanWord(word).slice(0, [...noun].length);
    const entries = findEntriesByForm(db, surface, {
      abbreviations: false,
    }).filter(
      (entry) => entry.pos === "NOUN" && lookupKey(entry.lemma) === noun,
    );
    if (entries.length === 0) continue;
    return {
      pieces: [
        { text: noun, part: true },
        { text: linker, part: false },
      ],
      perPart: [distinctEntries(entries)],
    };
  }
  return undefined;
};
