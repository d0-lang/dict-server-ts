import type { DictionaryDb } from "@dict/core/DictionaryDb";
import type { Language } from "@dict/core/language";
import { lookupKey } from "@dict/core/lookupKey";
import { CaseClass } from "@dict/core/schema";
import { contextRules } from "../common/contextRules.ts";
import { formRows } from "../common/forms.ts";
import {
  capitalisedInside,
  positionsOf,
  tokenize,
  type ContextHit,
  type Token,
  uniqueHits,
} from "../common/tokenize.ts";

/** Verb entries of `particle` + `verb`, joined (`statt` + `fand`) or as a two-word form (`rief an`). */
const separableIds = (
  db: DictionaryDb,
  verb: string,
  particle: string,
): ReadonlyArray<number> =>
  [`${particle}${verb}`, `${verb} ${particle}`].flatMap((form) =>
    formRows(db, form)
      .filter((row) => {
        const lemma = lookupKey(row.lemma);
        return (
          row.pos === "VERB" &&
          !lemma.includes(" ") &&
          lemma.startsWith(particle) &&
          lemma !== particle
        );
      })
      .map((row) => row.id),
  );

/** Endings of a declined adjective, longest first. */
const ADJECTIVE_ENDINGS = ["em", "en", "er", "es", "e"] as const;

/**
 * The ending of `key` if it may be a declined adjective: a form of an
 * adjective, or of a verb's participle (`befestigten`, from `befestigt`;
 * `befestigenden`), not of its past (`standen`, from `stand`).
 */
const adjectiveEnding = (db: DictionaryDb, key: string): string | undefined => {
  const ending = ADJECTIVE_ENDINGS.find(
    (e) => key.endsWith(e) && key.length > e.length + 1,
  );
  if (ending === undefined) return undefined;
  const rows = formRows(db, key, CaseClass.Lower);
  if (rows.some((row) => row.pos === "ADJ")) return ending;
  const participle = key.slice(0, -ending.length);
  if (!participle.endsWith("t") && !participle.endsWith("end")) {
    return undefined;
  }
  const stem = formRows(db, participle, CaseClass.Lower);
  return rows.some(
    (row) =>
      row.pos === "VERB" &&
      stem.some((s) => s.pos === "VERB" && s.lemma === row.lemma),
  )
    ? ending
    : undefined;
};

/**
 * Only a comma between two words of a list stands before `tokens[i]`, which
 * goes on in the clause: adjectives with one ending (`in isolierten,
 * befestigten Außenposten`), or, where nouns are capitalised, nouns (`lud
 * Freunde, Nachbarn und mich ein`).
 */
const listComma = (
  db: DictionaryDb,
  language: Language,
  context: string,
  tokens: ReadonlyArray<Token>,
  i: number,
): boolean => {
  const [before, after, next] = [tokens[i - 1], tokens[i], tokens[i + 1]];
  if (
    before === undefined ||
    after === undefined ||
    next === undefined ||
    !after.commaBefore ||
    next.breakBefore
  ) {
    return false;
  }
  if (
    language.context.capitalNouns &&
    capitalisedInside(context, tokens, [i - 1]) &&
    capitalisedInside(context, tokens, [i])
  ) {
    return true;
  }
  if (
    before.caseClass !== CaseClass.Lower ||
    after.caseClass !== CaseClass.Lower
  ) {
    return false;
  }
  const ending = adjectiveEnding(db, before.key);
  return ending !== undefined && adjectiveEnding(db, after.key) === ending;
};

/**
 * Where the clauses break for a separable verb: at punctuation, but not at a
 * comma inside a list (`listComma`). `clause[i]` numbers `tokens[i]`'s clause.
 */
type Clauses = {
  readonly clause: ReadonlyArray<number>;
  readonly breakBefore: ReadonlyArray<boolean>;
  /** Only a comma inside a list stands before the word. */
  readonly listBefore: ReadonlyArray<boolean>;
};

const clausesOf = (
  db: DictionaryDb,
  language: Language,
  context: string,
  tokens: ReadonlyArray<Token>,
): Clauses => {
  const listBefore = tokens.map(
    (token, i) =>
      token.breakBefore && listComma(db, language, context, tokens, i),
  );
  const breakBefore = tokens.map(
    (token, i) => token.breakBefore && !listBefore[i],
  );
  let n = 0;
  const clause = breakBefore.map((b) => (b ? ++n : n));
  return { clause, breakBefore, listBefore };
};

/**
 * The word at `i` ends its clause, where a separated particle stands: a
 * clause break, a comma inside a list (`kamen zusammen, standen`), or one of
 * `conjunctions` follows it.
 */
const endsClause = (
  tokens: ReadonlyArray<Token>,
  clauses: Clauses,
  i: number,
  conjunctions: ReadonlySet<string>,
): boolean => {
  const next = tokens[i + 1];
  return (
    next === undefined ||
    clauses.breakBefore[i + 1] === true ||
    clauses.listBefore[i + 1] === true ||
    conjunctions.has(next.key)
  );
};

/** The nearest word before `particle`, from `from` on, that may be a verb and forms a separable verb with it. */
const nearestVerb = (
  db: DictionaryDb,
  tokens: ReadonlyArray<Token>,
  clauses: Clauses,
  particle: number,
  from: number,
  mayBeVerb: (i: number) => boolean,
): number | undefined => {
  for (let j = particle - 1; j >= from; j--) {
    if (clauses.clause[j] !== clauses.clause[particle]) return undefined;
    if (
      mayBeVerb(j) &&
      separableIds(db, tokens[j]!.key, tokens[particle]!.key).length > 0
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
 * is `kommen`'s). A comma inside a list is no end of the clause (`lassen
 * sich in isolierten, befestigten Außenposten nieder`), but is tried and
 * passed like a conjunction (`kamen zusammen, standen`; `räumten, kauften
 * ein`: `ein` is `kaufen`'s), and the word before it is no verb (`hänge den
 * frischen, kleinen Kranz auf`). Where nouns are capitalised
 * (`context.capitalNouns`), a capitalised word inside the sentence is no verb
 * (`die Spiele ... an`), and no particle (`habe ... in der Hand`).
 */
export const separableEntryIds = (
  db: DictionaryDb,
  word: string,
  context: string,
  language: Language,
  at?: number,
): ReadonlyArray<ContextHit> => {
  const locale = language.code;
  const { conjunctions } = contextRules(language);
  const tokens = tokenize(context, locale);
  const clauses = clausesOf(db, language, context, tokens);
  const hits: Array<ContextHit> = [];
  const add = (ids: ReadonlyArray<number>, verb: number, particle: number) =>
    hits.push(...ids.map((id) => ({ id, tokens: [verb, particle] })));
  const mayBeVerb = (i: number) =>
    !clauses.listBefore[i + 1] &&
    !(language.context.capitalNouns && capitalisedInside(context, tokens, [i]));
  for (const clicked of positionsOf(tokens, word, locale, { context, at })) {
    const { key } = tokens[clicked]!;
    const clause = clauses.clause[clicked];
    // The clicked word is the verb: its particle ends the clause.
    let pastConjunction: number | undefined;
    for (let j = clicked + 1; mayBeVerb(clicked) && j < tokens.length; j++) {
      if (clauses.clause[j] !== clause) break;
      if (clauses.listBefore[j]) pastConjunction = j;
      if (!endsClause(tokens, clauses, j, conjunctions)) continue;
      const found = mayBeVerb(j) ? separableIds(db, key, tokens[j]!.key) : [];
      if (found.length === 0) {
        // The end of the clause, or a conjunction or list comma inside it: look past it.
        if (j + 1 >= tokens.length || clauses.breakBefore[j + 1]) break;
        if (!clauses.listBefore[j + 1]) pastConjunction = j + 2;
        continue;
      }
      if (
        pastConjunction === undefined ||
        nearestVerb(db, tokens, clauses, j, pastConjunction, mayBeVerb) ===
          undefined
      ) {
        add(found, clicked, j);
      }
      break;
    }
    // The clicked word is the particle: the nearest verb before it that forms one.
    if (
      mayBeVerb(clicked) &&
      endsClause(tokens, clauses, clicked, conjunctions)
    ) {
      const verb = nearestVerb(db, tokens, clauses, clicked, 0, mayBeVerb);
      if (verb !== undefined) {
        add(separableIds(db, tokens[verb]!.key, key), verb, clicked);
      }
    }
  }
  return uniqueHits(hits);
};
