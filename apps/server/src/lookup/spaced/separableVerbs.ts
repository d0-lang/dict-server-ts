import type { DictionaryDb } from "@dict/core/DictionaryDb";
import type { Language } from "@dict/core/language";
import { lookupKey } from "@dict/core/lookupKey";
import { CaseClass, type UdPos } from "@dict/core/schema";
import { contextRules } from "./contextRules.ts";
import { formRows, tokenInfos } from "../common/forms.ts";
import { reflexiveAgrees } from "./reflexives.ts";
import {
  capitalisedInside,
  endsClause,
  positionsOf,
  tokenize,
  type ContextHit,
  type Token,
  uniqueHits,
} from "../common/tokenize.ts";

/** The parts of speech `key` may be, from its forms. */
const readings = (db: DictionaryDb, key: string): ReadonlySet<UdPos> =>
  new Set(formRows(db, key).map((row) => row.pos));

/** `key` may be a verb form. */
const mayBeVerbForm = (db: DictionaryDb, key: string): boolean => {
  const pos = readings(db, key);
  return pos.has("VERB") || pos.has("AUX");
};

/**
 * `key` is an infinitive with `marker` inside it, after its particle
 * (`aufzuräumen`, of `aufräumen`).
 */
const markedInfinitive = (
  db: DictionaryDb,
  key: string,
  marker: string,
): boolean => {
  const lemmas = formRows(db, key)
    .filter((row) => row.pos === "VERB" || row.pos === "AUX")
    .map((row) => lookupKey(row.lemma));
  for (
    let at = key.indexOf(marker, 1);
    at > 0;
    at = key.indexOf(marker, at + 1)
  ) {
    const plain = key.slice(0, at) + key.slice(at + marker.length);
    if (lemmas.includes(plain)) return true;
  }
  return false;
};

/** A separable verb's entry, and whether it is a reflexive one (`sich niederlassen`). */
type Separable = {
  readonly id: number;
  readonly reflexive: boolean;
  /** What the form is (`past`, of `kam … zurück`). */
  readonly grammar?: string;
};

/**
 * Verb entries of `particle` + `verb`, joined (`statt` + `fand`) or as a
 * two-word form (`rief an`), the reflexive ones too (`sich niederlassen` for
 * `lassen ... nieder`), which `reflexive` is written before. Joined only
 * where `verb` may itself be a verb form: `Er ist alt` is no `altern`
 * (`alt` + `er`), though `visiert`, found only in `visiert an`, is.
 *
 * A verb that `opensClause` may be an imperative, which has no joined form
 * (`Lass dich hier nieder!`, `Komm doch mit!`): there the particle joined to
 * its infinitive counts too (`nieder` + `lassen`).
 */
const separableIds = (
  db: DictionaryDb,
  verb: string,
  particle: string,
  reflexive: string | undefined,
  opensClause: boolean,
): ReadonlyArray<Separable> => {
  const verbForm = mayBeVerbForm(db, verb);
  const infinitives =
    opensClause && verbForm
      ? [
          ...new Set(
            formRows(db, verb)
              .filter((row) => row.pos === "VERB" || row.pos === "AUX")
              .map((row) => lookupKey(row.lemma))
              .filter((lemma) => !lemma.includes(" ")),
          ),
        ].map((lemma) => `${particle}${lemma}`)
      : [];
  const entries = (form: string, exact: boolean) =>
    formRows(db, form).flatMap((row) => {
      const key = lookupKey(row.lemma);
      const isReflexive =
        reflexive !== undefined && key.startsWith(`${reflexive} `);
      const lemma = isReflexive ? key.slice(reflexive.length + 1) : key;
      return row.pos === "VERB" &&
        !lemma.includes(" ") &&
        lemma.startsWith(particle) &&
        lemma !== particle &&
        (!exact || lemma === form)
        ? [
            {
              id: row.id,
              reflexive: isReflexive,
              // An infinitive joined to the particle says nothing of the form.
              ...(exact || row.grammar === null
                ? {}
                : { grammar: row.grammar }),
            },
          ]
        : [];
    });
  const found = [
    ...(verbForm ? [`${particle}${verb}`] : []),
    `${verb} ${particle}`,
  ].flatMap((form) => entries(form, false));
  const seen = new Set(found.map((entry) => entry.id));
  return [
    ...found,
    ...infinitives
      .flatMap((form) => entries(form, true))
      .filter((entry) => !seen.has(entry.id) && seen.add(entry.id)),
  ];
};

/**
 * The ending of `key` if it may be a declined adjective
 * (`import.participleDeclension.endings`): a form of an adjective, or of a
 * verb's participle (`befestigten`, from `befestigt`;
 * `context.participleStemEndings`), not of its past (`standen`, from `stand`).
 */
const adjectiveEnding = (
  db: DictionaryDb,
  language: Language,
  key: string,
): string | undefined => {
  const ending = [...(language.import.participleDeclension?.endings ?? [])]
    .sort((a, b) => b.length - a.length)
    .find((e) => key.endsWith(e) && key.length > e.length + 1);
  if (ending === undefined) return undefined;
  const rows = formRows(db, key);
  if (rows.some((row) => row.pos === "ADJ")) return ending;
  const participle = key.slice(0, -ending.length);
  if (
    !language.context.participleStemEndings.some((e) => participle.endsWith(e))
  ) {
    return undefined;
  }
  const stem = formRows(db, participle);
  return rows.some(
    (row) =>
      row.pos === "VERB" &&
      stem.some((s) => s.pos === "VERB" && s.lemma === row.lemma),
  )
    ? ending
    : undefined;
};

/** Most adjectives between a list's article and its noun (`die neue, rote Jacke`). */
const MAX_LIST_ADJECTIVES = 2;

type ListWords = {
  readonly db: DictionaryDb;
  readonly language: Language;
  readonly context: string;
  readonly tokens: ReadonlyArray<Token>;
};

/**
 * The word at `i` is a noun: capitalised inside the sentence where nouns are
 * (`Musiala, Coman`), or a noun's form. Where nouns are capitalised, a
 * lowercase word must be nothing else (`freunde`, not `spielen`).
 */
const isNoun = ({ db, language, context, tokens }: ListWords, i: number) => {
  const { capitalNouns } = language.context;
  if (capitalNouns && capitalisedInside(context, tokens, [i])) return true;
  const pos = [...readings(db, tokens[i]!.key)];
  const noun = (p: UdPos) => p === "NOUN" || p === "PROPN";
  return (
    pos.some(noun) &&
    (!capitalNouns ||
      tokens[i]!.caseClass !== CaseClass.Lower ||
      pos.every(noun))
  );
};

/** A noun, or one after an article and adjectives (`die neue Jacke`), starts at `i`. */
const nounPhraseAt = (words: ListWords, i: number): boolean => {
  if (isNoun(words, i)) return true;
  const { db, language, tokens } = words;
  if (!readings(db, tokens[i]!.key).has("DET")) return false;
  for (let j = i + 1; j <= i + 1 + MAX_LIST_ADJECTIVES; j++) {
    if (tokens[j] === undefined || tokens[j]!.breakBefore) return false;
    if (isNoun(words, j)) return true;
    if (adjectiveEnding(db, language, tokens[j]!.key) === undefined) {
      return false;
    }
  }
  return false;
};

const DIGITS = /^\p{Nd}+$/u;

/**
 * Only a comma between two words of a list stands before `tokens[i]`, and the
 * list goes on in the clause: nouns (`lud Freunde, Nachbarn und Kollegen
 * ein`; `nahm den Hut, die Jacke ab`), pronouns (`mich, dich und ihn`),
 * adjectives with one ending (`in isolierten, befestigten Außenposten`) or
 * numbers. A pronoun after the comma that may be an article (`ihn, der krank
 * war`) starts a relative clause instead, and one followed by neither a
 * conjunction nor another comma starts a clause of its own (`rief sie, sie
 * kommt an`).
 */
const listComma = (words: ListWords, i: number): boolean => {
  const { db, language, tokens } = words;
  const [before, after, next] = [tokens[i - 1], tokens[i], tokens[i + 1]];
  if (
    before === undefined ||
    after === undefined ||
    next === undefined ||
    !after.commaBefore ||
    // The list goes on in the clause, or past another of its commas.
    (next.breakBefore && !next.commaBefore)
  ) {
    return false;
  }
  if (DIGITS.test(before.key) && DIGITS.test(after.key)) return true;
  if (isNoun(words, i - 1) && nounPhraseAt(words, i)) return true;
  const pos = readings(db, after.key);
  if (
    pos.has("PRON") &&
    !pos.has("DET") &&
    (next.commaBefore || contextRules(language).conjunctions.has(next.key)) &&
    readings(db, before.key).has("PRON")
  ) {
    return true;
  }
  const ending = adjectiveEnding(db, language, before.key);
  return (
    ending !== undefined && adjectiveEnding(db, language, after.key) === ending
  );
};

/** Where clauses break for a separable verb. */
type Breaks = {
  /** A clause break stands before word `i`. */
  readonly at: (i: number) => boolean;
  /** Only a comma inside a list stands before word `i`. */
  readonly list: (i: number) => boolean;
};

/** Every punctuation mark breaks the clause. */
const plainBreaks = (
  tokens: ReadonlyArray<Token>,
): Breaks & { readonly stoppedAtComma: () => boolean } => {
  // A search asks `at` only where it stops.
  let comma = false;
  return {
    at: (i) => {
      if (tokens[i]?.breakBefore !== true) return false;
      comma ||= tokens[i]!.commaBefore;
      return true;
    },
    list: () => false,
    stoppedAtComma: () => comma,
  };
};

/** A list's comma (`listComma`) doesn't break the clause; each comma is judged when reached. */
const listBreaks = (words: ListWords): Breaks => {
  const judged = new Map<number, boolean>();
  const list = (i: number) => {
    if (words.tokens[i]?.breakBefore !== true) return false;
    let isList = judged.get(i);
    if (isList === undefined) {
      isList = listComma(words, i);
      judged.set(i, isList);
    }
    return isList;
  };
  return {
    at: (i) => words.tokens[i]?.breakBefore === true && !list(i),
    list,
  };
};

/** The nearest word before `particle`, from `from` on, that may be a verb and forms a separable verb with it. */
const nearestVerb = (
  db: DictionaryDb,
  tokens: ReadonlyArray<Token>,
  breaks: Breaks,
  particle: number,
  from: number,
  mayBeVerb: (i: number) => boolean,
  reflexive: string | undefined,
  opensClause: (i: number) => boolean,
): number | undefined => {
  for (let j = particle - 1; j >= from; j--) {
    if (breaks.at(j + 1)) return undefined;
    if (
      mayBeVerb(j) &&
      separableIds(
        db,
        tokens[j]!.key,
        tokens[particle]!.key,
        reflexive,
        opensClause(j),
      ).length > 0
    ) {
      return j;
    }
  }
  return undefined;
};

/**
 * Entry ids of the separable verb `word` belongs to in `context`, for German:
 * the finite verb with its particle at the end of the clause (`Er fand gestern
 * statt`), whichever of the two was clicked. Only a particle-verb pair that is
 * a form in the dictionary counts, so `mit` in `geht mit ihr` is no particle.
 * A conjunction may end the clause or only join two words inside it (`bei der
 * Gesetzgebung und Verwaltung mit`), so from the verb every such end is tried
 * in turn. A particle found past a conjunction is the verb's only if no word
 * after that conjunction forms one with it (`geht heim und kommt mit`: `mit`
 * is `kommen`'s). Where nouns are capitalised (`context.capitalNouns`), a
 * capitalised word inside the sentence is no verb (`die Spiele ... an`), and
 * no particle (`habe ... in der Hand`).
 *
 * An infinitive with its marker may follow the particle in the clause
 * (`context.infinitiveMarkers`: `fing an zu schreien`).
 *
 * Only when that finds nothing, a comma inside a list is read as no end of
 * the clause (`lassen sich in isolierten, befestigten Außenposten nieder`),
 * but passed like a conjunction (`räumten, kauften ein`: `ein` is
 * `kaufen`'s), and the word before it is no verb (`hänge den frischen,
 * kleinen Kranz auf`). So only a search that stopped at a comma judges one.
 *
 * A reflexive one needs a reflexive pronoun between the two that agrees with
 * its subject (`reflexiveAgrees`): `Sie lassen sich hier nieder`, not `Er
 * lässt mich hier nieder`, where it only comes after the word's own entries.
 * With one, it comes before the plain verb, and a click on the pronoun finds it
 * too (`Ich stelle mich vor`).
 * A verb opening its clause may be an imperative (`Komm doch mit!`), which
 * has no joined form: its infinitive joined to the particle counts too.
 *
 * Nothing in a language without separable verbs (`context.separableVerbs`).
 */
export const separableEntryIds = (
  db: DictionaryDb,
  word: string,
  context: string,
  language: Language,
  at?: number,
): ReadonlyArray<ContextHit> => {
  if (!language.context.separableVerbs) return [];
  const locale = language.code;
  const rules = contextRules(language);
  const { conjunctions, reflexive } = rules;
  const tokens = tokenize(context, locale);
  const info = tokenInfos(db);
  const isOwnPronoun = (i: number): boolean =>
    rules.reflexives?.has(tokens[i]!.key) === true &&
    reflexiveAgrees(tokens, info, rules, i);
  /** The reflexive pronoun between the verb and its particle that agrees with its subject. */
  const pronounBetween = (
    verb: number,
    particle: number,
  ): number | undefined => {
    for (let i = verb + 1; i < particle; i++) if (isOwnPronoun(i)) return i;
    return undefined;
  };
  const clicks = positionsOf(tokens, word, locale, { context, at });
  /**
   * Where nouns are capitalised, word `i` may be an adjective between an
   * article and its noun (`die deutsche Regierung`), so no verb (`deutsche
   * ein`, of `eindeutschen`).
   */
  const attributive = (i: number): boolean => {
    const [before, word, after] = [tokens[i - 1], tokens[i]!, tokens[i + 1]];
    return (
      before !== undefined &&
      after !== undefined &&
      !word.breakBefore &&
      !after.breakBefore &&
      capitalisedInside(context, tokens, [i + 1]) &&
      readings(db, word.key).has("ADJ") &&
      readings(db, before.key).has("DET")
    );
  };
  /** Word `i` opens its sentence or clause, where an imperative stands. */
  const opensClause = (i: number): boolean =>
    i === 0 || tokens[i]!.breakBefore || conjunctions.has(tokens[i - 1]!.key);
  const markers = language.context.infinitiveMarkers;
  /**
   * An infinitive with its marker follows word `i` in the clause, so the
   * clause may end there (`fing an zu schreien`, `fing an aufzuräumen`).
   */
  const opensInfinitive = (i: number): boolean => {
    const next = tokens[i + 1];
    if (next === undefined || next.breakBefore) return false;
    if (markers.includes(next.key)) {
      const verb = tokens[i + 2];
      return (
        verb !== undefined && !verb.breakBefore && info(verb.key).infinitive
      );
    }
    return markers.some((marker) => markedInfinitive(db, next.key, marker));
  };
  /** The hits of the word at `clicked`; with `lists`, only a word that may be a verb form starts from the verb, to judge fewer commas. */
  const search = (
    clicked: number,
    breaks: Breaks,
    lists: boolean,
  ): ReadonlyArray<ContextHit> => {
    const hits: Array<ContextHit> = [];
    const add = (
      found: ReadonlyArray<Separable>,
      verb: number,
      particle: number,
    ) => {
      const pronoun = pronounBetween(verb, particle);
      const hitOf = ({ id, reflexive, grammar }: Separable) => ({
        id,
        ...(grammar === undefined ? {} : { grammar }),
        tokens:
          reflexive && pronoun !== undefined
            ? [verb, pronoun, particle]
            : [verb, particle],
        ...(reflexive && pronoun === undefined ? { after: true } : {}),
      });
      // With its pronoun it is the reflexive (`stelle mich vor`: `sich
      // vorstellen`), and the plain verb says less.
      const isOwn = (one: Separable) =>
        one.reflexive === (pronoun !== undefined);
      hits.push(
        ...found.filter(isOwn).map(hitOf),
        ...found.filter((one) => !isOwn(one)).map(hitOf),
      );
    };
    const mayBeVerb = (i: number) =>
      !breaks.list(i + 1) &&
      !(
        language.context.capitalNouns &&
        (capitalisedInside(context, tokens, [i]) || attributive(i))
      );
    const { key } = tokens[clicked]!;
    // The clicked word is the verb: its particle ends the clause.
    const verb = mayBeVerb(clicked) && (!lists || mayBeVerbForm(db, key));
    let pastConjunction: number | undefined;
    for (let j = clicked + 1; verb && j < tokens.length; j++) {
      if (breaks.at(j)) break;
      // A particle past the first conjunction or list comma may be a later verb's.
      if (breaks.list(j)) pastConjunction ??= j;
      const ends = endsClause(tokens, j, conjunctions);
      if (!ends && !opensInfinitive(j)) continue;
      const found = mayBeVerb(j)
        ? separableIds(db, key, tokens[j]!.key, reflexive, opensClause(clicked))
        : [];
      if (found.length === 0) {
        if (!ends) continue;
        // The end of the clause, or a conjunction or list comma inside it: look past it.
        if (j + 1 >= tokens.length || breaks.at(j + 1)) break;
        if (!breaks.list(j + 1)) pastConjunction ??= j + 2;
        continue;
      }
      if (
        pastConjunction === undefined ||
        nearestVerb(
          db,
          tokens,
          breaks,
          j,
          pastConjunction,
          mayBeVerb,
          reflexive,
          opensClause,
        ) === undefined
      ) {
        add(found, clicked, j);
      }
      break;
    }
    // The clicked word is the particle: the nearest verb before it that forms one.
    if (
      mayBeVerb(clicked) &&
      (endsClause(tokens, clicked, conjunctions) || opensInfinitive(clicked))
    ) {
      const found = nearestVerb(
        db,
        tokens,
        breaks,
        clicked,
        0,
        mayBeVerb,
        reflexive,
        opensClause,
      );
      if (found !== undefined) {
        add(
          separableIds(
            db,
            tokens[found]!.key,
            key,
            reflexive,
            opensClause(found),
          ),
          found,
          clicked,
        );
      }
    }
    return hits;
  };
  let lists: Breaks | undefined;
  /** Past the commas of a list where the clause alone has none (`listBreaks`). */
  const searchAround = (i: number): ReturnType<typeof search> => {
    const breaks = plainBreaks(tokens);
    const plain = search(i, breaks, false);
    if (plain.length > 0 || !breaks.stoppedAtComma()) return plain;
    lists ??= listBreaks({ db, language, context, tokens });
    return search(i, lists, true);
  };
  return uniqueHits(
    clicks.flatMap((clicked) => {
      // The clicked word is the pronoun: of a verb before it in its clause,
      // which it stands near, and the particle after it.
      if (isOwnPronoun(clicked)) {
        for (let verb = clicked - 1; verb >= 0; verb--) {
          if (tokens[verb + 1]!.breakBefore) break;
          const hits = searchAround(verb).filter((hit) =>
            hit.tokens.includes(clicked),
          );
          if (hits.length > 0) return hits;
        }
        return [];
      }
      return searchAround(clicked);
    }),
  );
};
