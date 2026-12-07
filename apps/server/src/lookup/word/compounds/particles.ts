import type { DictionaryDb } from "@dict/core/DictionaryDb";
import { lookupKey } from "@dict/core/lookupKey";
import { FormSource } from "@dict/core/schema";
import { findEntriesByForm, type LookupEntry } from "../../common/entries.ts";
import { type CompoundSplit, distinctEntries } from "./parts.ts";
import { CONTENT_POS, MIN_PART } from "./split.ts";

/** Verbs that must write a particle so before it counts as separable. */
const MIN_PARTICLE_VERBS = 2;

/** Shortest particle (`an`, `zu`): the verbs' own forms vouch for it. */
const MIN_PARTICLE = 2;

/** Endings a present participle takes as an adjective (`führende`, `einzuführenden`). */
const PARTICIPLE_ENDINGS = ["e", "en", "em", "er", "es"];

const particleIndexes = new WeakMap<
  DictionaryDb,
  Map<string, ReadonlySet<string>>
>();

/**
 * The separable particles of the dictionary's verbs: what comes before
 * `infix` in a form of a verb whose lemma is that particle and the rest
 * (`an` from `anzufangen` of `anfangen`, `hinzu` from `hinzuzufügen`). An
 * inseparable prefix takes `infix` before it (`zu verstehen`), so none
 * counts. Built once per file, at startup (`warmCompounds`).
 */
export const separableParticles = (
  db: DictionaryDb,
  infix: string,
): ReadonlySet<string> => {
  const byInfix = particleIndexes.get(db) ?? new Map();
  particleIndexes.set(db, byInfix);
  const cached = byInfix.get(infix);
  if (cached !== undefined) return cached;
  // The lemma from `entries`: `forms` has no index by entry once written.
  const rows = db.$client
    .query<{ form: string; lemma: string }, [string]>(
      `SELECT f.form AS form, e.lemma AS lemma
       FROM forms f JOIN entries e ON e.id = f.entry_id
       WHERE e.pos = 'VERB' AND f.source <> ${FormSource.Lemma}
         AND instr(f.form, ?1) > 0 AND instr(f.form, ' ') = 0`,
    )
    .all(infix);
  const verbs = new Map<string, Set<string>>();
  for (const row of rows) {
    const form = row.form;
    const lemma = lookupKey(row.lemma);
    if (form.length !== lemma.length + infix.length) continue;
    for (
      let at = form.indexOf(infix, MIN_PARTICLE);
      at <= lemma.length - MIN_PART;
      at = form.indexOf(infix, at + 1)
    ) {
      if (at < 0) break;
      const particle = lemma.slice(0, at);
      if (form === particle + infix + lemma.slice(at)) {
        const seen = verbs.get(particle) ?? new Set();
        seen.add(lemma);
        verbs.set(particle, seen);
      }
    }
  }
  const particles = new Set(
    [...verbs]
      .filter(([, lemmas]) => lemmas.size >= MIN_PARTICLE_VERBS)
      .map(([particle]) => particle),
  );
  byInfix.set(infix, particles);
  return particles;
};

/**
 * A word with no entry read as a separable particle and a verb form, with
 * `infix` between them or not: `mit|zu|führen` (`mitführen`), `herab|fallen`,
 * `zu|geschickt`, `ein|zu|führende`. The longest particle or adverb wins
 * (`herab|fallen`, not `her|abfallen`; `vorweg|nehmen`). A capitalised word is an infinitive used as a noun
 * (`Herab|fallen`). Undefined when the word doesn't read so.
 */
export const particleVerb = (
  db: DictionaryDb,
  key: string,
  capital: boolean,
  infix: string,
): CompoundSplit | undefined => {
  const chars = [...key];
  if (chars.length < MIN_PARTICLE + MIN_PART) return undefined;
  const particles = separableParticles(db, infix);
  const infinitives = db.$client.query<{ n: number }, [string]>(
    `SELECT count(*) AS n FROM forms f JOIN entries e ON e.id = f.entry_id
     WHERE f.form = ? AND f.source = ${FormSource.Lemma} AND e.pos = 'VERB'`,
  );
  const verbForms = db.$client.query<{ n: number }, [string]>(
    `SELECT count(*) AS n FROM forms f JOIN entries e ON e.id = f.entry_id
     WHERE f.form = ? AND f.source ${capital ? `= ${FormSource.Lemma}` : `<> ${FormSource.Abbreviation}`}
       AND e.pos = 'VERB'`,
  );
  // Adverbs join verbs as particles too (`vorweg|nehmen`, `hindurch|gehen`),
  // and are longer than the particle they begin with.
  const adverb = db.$client.query<{ n: number }, [string]>(
    `SELECT count(*) AS n FROM forms f JOIN entries e ON e.id = f.entry_id
     WHERE f.form = ? AND f.source = ${FormSource.Lemma} AND e.pos = 'ADV'`,
  );
  const isParticle = (part: string) =>
    particles.has(part) ||
    ([...part].length >= MIN_PART && adverb.get(part)!.n > 0);
  // The verb form as written, or a present participle with an adjective's
  // ending (`führende`), which tables seldom list.
  const verbForm = (rest: string): string | undefined => {
    if ([...rest].length < MIN_PART) return undefined;
    if (verbForms.get(rest)!.n > 0) return rest;
    if (capital) return undefined;
    const ending = PARTICIPLE_ENDINGS.find(
      (e) =>
        rest.endsWith(`nd${e}`) &&
        verbForms.get(rest.slice(0, -e.length))!.n > 0,
    );
    return ending === undefined ? undefined : rest.slice(0, -ending.length);
  };
  // After the infix only an infinitive (`zu|führen`) or a present participle
  // (`zu|führend`, `zu|führende`), never another form (`zu|führt`).
  const afterInfix = (rest: string): string | undefined => {
    if ([...rest].length < MIN_PART) return undefined;
    if (infinitives.get(rest)!.n > 0) return rest;
    const participle = [...PARTICIPLE_ENDINGS, ""]
      .map((e) => rest.slice(0, rest.length - e.length))
      .find((form) => form.endsWith("nd"));
    return participle !== undefined &&
      infinitives.get(participle.slice(0, -1))!.n > 0
      ? participle.slice(0, -1)
      : undefined;
  };
  for (let cut = chars.length - MIN_PART; cut >= MIN_PARTICLE; cut--) {
    const particle = chars.slice(0, cut).join("");
    if (!isParticle(particle)) continue;
    const rest = chars.slice(cut).join("");
    // A noun has no infinitive with `zu` (`Wach|zustand`).
    const infixedText =
      !capital && rest.startsWith(infix) ? rest.slice(infix.length) : undefined;
    const infixed =
      infixedText === undefined ? undefined : afterInfix(infixedText);
    const verb = infixed ?? verbForm(rest);
    if (verb === undefined) continue;
    const verbText = infixed !== undefined ? infixedText! : rest;
    // Two particles the dictionary has as one only in verbs (`wiederauf`
    // from `wiederaufbauen`): the first is a particle of its own.
    const explained = particleEntries(db, particle);
    if (explained.length === 0) continue;
    return {
      pieces: [
        { text: particle, part: true },
        ...(infixed !== undefined ? [{ text: infix, part: false }] : []),
        { text: verbText, part: true },
      ],
      perPart: [explained, verbEntries(db, verb)],
    };
  }
  return undefined;
};

/**
 * A particle's prefix entry (`mit-`), then the word it is: an adverb or
 * preposition (`mit`), or a content word (`frei|lassen`, `teil|nehmen`).
 */
const particleEntries = (
  db: DictionaryDb,
  particle: string,
): ReadonlyArray<LookupEntry> =>
  distinctEntries([
    ...findEntriesByForm(db, `${particle}-`, { abbreviations: false }),
    ...findEntriesByForm(db, particle, { abbreviations: false }).filter(
      (entry) =>
        (entry.pos === "ADP" || CONTENT_POS.has(entry.pos)) &&
        entry.pos !== "VERB" &&
        lookupKey(entry.lemma) === particle,
    ),
    // A verb last (`stehen|bleiben`).
    ...findEntriesByForm(db, particle, { abbreviations: false }).filter(
      (entry) => entry.pos === "VERB" && lookupKey(entry.lemma) === particle,
    ),
  ]);

const verbEntries = (
  db: DictionaryDb,
  form: string,
): ReadonlyArray<LookupEntry> => {
  const found = findEntriesByForm(db, form, { abbreviations: false });
  const verbs = found.filter((entry) => entry.pos === "VERB");
  // A participle the tables list only as an adjective (`wohl|beleibt`).
  return distinctEntries(
    verbs.length > 0
      ? verbs
      : found.filter((entry) => CONTENT_POS.has(entry.pos)),
  );
};
