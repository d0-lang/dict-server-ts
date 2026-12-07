import type { DictionaryDb } from "@dict/core/DictionaryDb";
import { caseClass, cleanWord, lookupKey } from "@dict/core/lookupKey";
import { CaseClass, FormSource } from "@dict/core/schema";
import { findEntriesByForm } from "../../common/entries.ts";
import { type CompoundSplit, distinctEntries } from "./parts.ts";
import {
  type CompoundRules,
  CONTENT_POS,
  MIN_PART,
  type PartScore,
  splitCompound,
} from "./split.ts";

/** Compounds read to tell whether a modifier takes a linker. */
const ATTESTED_SCAN = 200;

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
  { linkers, nounLinkers, verbStems }: CompoundRules,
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
   * Whether other compounds the dictionary lists join `stem` with `linker`
   * (`Geburt|s|urkunde`, so `Geburt|s|tag`; no `Fleisch|s|…`, so
   * `Fleisch|sorte`). Only compounds that read one way count:
   * `Fleischsorte` could be `Fleisch|s|orte` too.
   */
  const attested = memo2((stem, linker) => {
    if (linker === "") return 1;
    const prefix = stem + linker;
    return nounsAfter.all(prefix, `${prefix}\uffff`).some(({ form }) => {
      if (form === key) return false;
      const rest = form.slice(prefix.length);
      return (
        [...rest].length >= MIN_PART &&
        nounLemma(rest) &&
        !nounLemma(linker + rest)
      );
    })
      ? 1
      : 0;
  });
  const verbLemma = db.$client.query<{ n: number }, [string]>(
    `SELECT count(*) AS n FROM forms f JOIN entries e ON e.id = f.entry_id
     WHERE f.form = ? AND f.source = ${FormSource.Lemma} AND e.pos = 'VERB'`,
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
  /** See `PartScore`: `nounLinkers` link any noun, other linkers mostly a plural. */
  const partScore: PartScore = memo2((stem, linker) => {
    const score = formScore.get(stem)!.score ?? 0;
    // A verb stem scores as a word (`Kleb|e|streifen`, not `Klebest|reifen`).
    const verbStem =
      verbStems?.linkers.includes(linker) === true &&
      infinitives(stem).length > 0;
    if (score === 0) return verbStem ? 2 : 0;
    if (linker === "" && plainLemma.get(stem)!.n > 0) return 5;
    if (linker !== "" && nounForm.get(stem + linker, stem)!.n > 0) return 4;
    if (score === 2 && (linker === "" || nounLinkers.includes(linker))) {
      return 3;
    }
    // So does a noun's form joined plainly (`Zähne|putzen`).
    return verbStem || (linker === "" && nounOf.get(stem)!.n > 0) ? 2 : 1;
  });
  // A capitalised compound is a noun, and so is its head: `Abschnitt|s|ende`,
  // not the verb form in `Abschnitt|sende`. An infinitive is a noun too
  // (`Fern|sehen`, not `Fern|s|ehen`). Any known form will do, scored lower.
  const nounHead = db.$client.query<{ n: number }, [string]>(
    `SELECT count(*) AS n FROM forms f JOIN entries e ON e.id = f.entry_id
     WHERE f.form = ? AND f.source <> ${FormSource.Abbreviation}
       AND (e.pos IN ('NOUN', 'PROPN') OR (e.pos = 'VERB' AND f.source = ${FormSource.Lemma}))`,
  );
  const headScore: PartScore = (head) => {
    if (partScore(head, "") === 0) return 0;
    return capital && nounHead.get(head)!.n > 0 ? 2 : 1;
  };
  const pieces = splitCompound(key, partScore, linkers, {
    frequency,
    headScore,
    attested,
  });
  if (pieces === undefined) return undefined;
  const parts = pieces.filter((piece) => piece.part);
  // A modifier followed by a linker is a noun (`Spitze` + `n`), not `spitze` "great".
  const linked = pieces.flatMap((piece, i) =>
    piece.part ? [pieces[i + 1]?.part === false] : [],
  );
  const perPart = parts.map((piece, i) => {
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
    const preferred = isHead
      ? capital
        ? found.filter((entry) => entry.pos === "NOUN")
        : []
      : found.filter(
          (entry) =>
            lookupKey(entry.lemma) === part &&
            (!linked[i] || entry.pos === "NOUN" || entry.pos === "PROPN"),
        );
    if (prefix.length > 0 && preferred.length === 0) return prefix;
    // A verb stem that is no form of its own (`ausweich`) shows the verb.
    if (!isHead && found.length === 0) {
      return distinctEntries(
        infinitives(part).flatMap((verb) =>
          findEntriesByForm(db, verb, { abbreviations: false }).filter(
            (entry) => entry.pos === "VERB",
          ),
        ),
      );
    }
    return distinctEntries(preferred.length > 0 ? preferred : found);
  });
  return { pieces, perPart };
};
