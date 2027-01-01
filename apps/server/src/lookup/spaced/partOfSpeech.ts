import type { DictionaryDb } from "@dict/core/DictionaryDb";
import { parseReadings } from "@dict/core/formGrammar";
import type { Language } from "@dict/core/language";
import { lookupKey } from "@dict/core/lookupKey";
import { GRAMMAR_SOURCE_POS } from "@dict/core/schema";
import {
  type Model,
  modelFile,
  piecesOf,
  readModel,
  type Tagged,
  tagWords,
  WEIGHT_SCALE,
  wordsOf,
} from "@dict/core/partOfSpeech";
import {
  isArchaic,
  type LookupEntry,
  type LookupResult,
} from "../common/entries.ts";
import { formRows, tokenInfos } from "../common/forms.ts";
import { putFirst } from "../common/putFirst.ts";
import { segmenterFor } from "../common/tokenize.ts";
import type { Ordered } from "./neighbours.ts";
import { clickedIs, type Sentence } from "./sentence.ts";

const models = new Map<string, Model>();

/** Reads the language's tagger, at startup; nothing for a language without one. */
export const warmTagger = (language: Language): Model | undefined => {
  if (!language.context.partOfSpeech) return undefined;
  let model = models.get(language.code);
  if (model === undefined) {
    model = readModel(modelFile(language.code));
    models.set(language.code, model);
  }
  return model;
};

/** A piece of the sentence (`piecesOf`) with its tag. */
export type TaggedPiece = Tagged & {
  readonly key: string;
  readonly start: number;
  readonly length: number;
};

/** Punctuation: the end of a clause. */
export const isBreak = (piece: TaggedPiece): boolean =>
  /^[^\p{L}\p{N}]+$/u.test(piece.key);

/** Sentences whose tags are kept per file: a reader clicks several words of one. */
const KEPT_SENTENCES = 512;

const kept = new WeakMap<
  DictionaryDb,
  Map<string, ReadonlyArray<TaggedPiece>>
>();

/** The sentence's pieces with their tags; undefined in a language without a tagger. */
export const taggedPieces = ({
  db,
  language,
  context,
}: Pick<Sentence, "db" | "language" | "context">):
  ReadonlyArray<TaggedPiece> | undefined => {
  const model = warmTagger(language);
  if (model === undefined) return undefined;
  let sentences = kept.get(db);
  if (sentences === undefined) {
    sentences = new Map();
    kept.set(db, sentences);
  }
  const found = sentences.get(context);
  if (found !== undefined) return found;
  const pieces = piecesOf(
    segmenterFor(language.code).segment(context),
    (elided) => formRows(db, lookupKey(elided)).length > 0,
  );
  const tags = tagWords(
    model,
    wordsOf(
      pieces.map((piece) => piece.text.replace(/’/gu, "'")),
      (word) =>
        [...new Set(formRows(db, lookupKey(word)).map((row) => row.pos))]
          .sort()
          .join("/"),
    ),
  );
  const tagged = pieces.map(({ text, start }, i) => ({
    key: lookupKey(text),
    start,
    length: text.length,
    ...tags[i]!,
  }));
  if (sentences.size >= KEPT_SENTENCES) {
    sentences.delete(sentences.keys().next().value!);
  }
  sentences.set(context, tagged);
  return tagged;
};

const NO_SCORES = new Float32Array();

/** `formGrammar.tagged`'s labels for participles (`pass ptcp`). */
const PARTICIPLE_LABEL = /\bptcp\b/u;

/** A participle that is an adjective first (German `berühmt`): still a `VERB:Part`. */
const ADJECTIVE_PARTICIPLE = "VERB:Part:Adj";

/** How much commoner than its verb an adjective is to come first. */
const ADJECTIVE_LEAD = 4;

/**
 * The participle is an adjective of its own, which says what one is or
 * becomes: it has degrees (`berühmter`, not `gebauter`), and its verb is far
 * rarer (`verrücken`, not `schließen` of `geschlossen`) or not in use
 * (`berühmen`).
 */
const isAdjectiveFirst = (
  db: DictionaryDb,
  rows: ReturnType<typeof formRows>,
): boolean => {
  const counted = (ofPos: string) => {
    const ids = rows
      .filter((row) => kindOf(row.pos) === ofPos && !row.lemma.includes(" "))
      .map((row) => row.id);
    return db.$client
      .query<{ frequency: number | null; hasDegrees: number }, [string]>(
        `SELECT frequency, EXISTS (
           SELECT 1 FROM forms WHERE entry_id = entries.id AND grammar = '=comparative'
         ) AS hasDegrees
         FROM entries WHERE id IN (SELECT value FROM json_each(?))`,
      )
      .all(JSON.stringify(ids));
  };
  const verb = Math.max(0, ...counted("VERB").map((one) => one.frequency ?? 0));
  return counted("ADJ").some(
    ({ frequency, hasDegrees }) =>
      hasDegrees === 1 &&
      frequency !== null &&
      frequency >= ADJECTIVE_LEAD * verb,
  );
};

/** Its label for an infinitive with the marker inside (German `umzubringen`). */
const MARKED_LABEL = /^to-infinitive$/u;

const MARKED_INFINITIVE = "VERB:Zu";

/** Its label for an adjective's superlative (German `schnellsten`). */
const SUPERLATIVE_LABEL = /^(?:or )?superlative$/u;

const SUPERLATIVE = "ADJ:Sup";

/** A verb's dictionary form with a noun's capital (`Ich bin am Arbeiten`). */
const NOUN_INFINITIVE = "NOUN:Inf";

const ACCUSATIVE_NOUN = "NOUN:Acc";

/** A form's first entry is a noun, which can be in the accusative there. */
const inAccusative = (
  rows: ReturnType<typeof formRows>,
  { formGrammar }: Sentence["language"],
): boolean => {
  const accusative = formGrammar?.cases.accusative;
  return (
    accusative !== undefined &&
    rows[0]?.pos === "NOUN" &&
    rows
      .filter((row) => row.id === rows[0]!.id)
      .some((row) =>
        parseReadings(
          row.grammar,
          new Set(Object.values(formGrammar!.numbers)),
        ).some((reading) => reading.case === accusative),
      )
  );
};

/** What `dictionaryPieces` calls a word; `asNoun`, that it has a noun's capital. */
const dictionaryTag = (
  { db, language }: Pick<Sentence, "db" | "language">,
  key: string,
  asNoun: boolean,
): string => {
  const rows = formRows(db, key);
  // Of `bać się` too, which has no entry without its particle.
  const { infinitive } = tokenInfos(
    db,
    language.context.reflexiveParticles,
  )(key);
  const isLabelled = (ofPos: string, wanted: RegExp) =>
    rows.some(
      (row) =>
        kindOf(row.pos) === ofPos &&
        parseReadings(row.grammar, new Set()).some(
          ({ label }) => label !== undefined && wanted.test(label),
        ),
    );
  if (asNoun && infinitive) return NOUN_INFINITIVE;
  // An infinitive first: `wird vergessen` is "will forget" too.
  if (infinitive && kindOf(rows[0]!.pos) === "VERB") return INFINITIVE;
  if (isLabelled("VERB", MARKED_LABEL)) return MARKED_INFINITIVE;
  if (isLabelled("VERB", PARTICIPLE_LABEL)) {
    return isAdjectiveFirst(db, rows) ? ADJECTIVE_PARTICIPLE : PARTICIPLE;
  }
  if (inAccusative(rows, language)) return ACCUSATIVE_NOUN;
  if (asNoun && rows.some((row) => row.pos === "NOUN")) return "NOUN";
  if (isLabelled("ADJ", SUPERLATIVE_LABEL)) return SUPERLATIVE;
  return rows[0]?.pos ?? (/^\p{Nd}+$/u.test(key) ? "NUM" : "X");
};

/** Most words whose tags are kept per file, as `formRows` keeps their forms. */
const KEPT_TAGS = 50_000;

const keptTags = new WeakMap<DictionaryDb, Map<string, string>>();

/**
 * The sentence's pieces with the tag the dictionary gives each word alone, for
 * `pattern` cards in a language without a tagger (Polish, whose treebanks
 * aren't free to learn from): its first entry's part of speech, `VERB:Inf` for
 * an infinitive, `VERB:Zu` for one with its marker inside (German
 * `umzubringen`), `VERB:Part` for what can be a participle
 * (`VERB:Part:Adj` for one that is an adjective first), `NOUN:Acc` for a
 * noun that can be in the accusative (`czekam na pociąg`, not `na dworcu`),
 * `ADJ:Sup` for a superlative (`am schnellsten`), `NUM` for digits. Where
 * nouns have a capital, one inside a sentence makes a noun (`am nächsten
 * Morgen`), or `NOUN:Inf` of an infinitive. Good enough to say "an infinitive follows"; it orders no
 * entries.
 */
export const dictionaryPieces = (
  s: Pick<Sentence, "db" | "language" | "context">,
): ReadonlyArray<TaggedPiece> => {
  let tags = keptTags.get(s.db);
  if (tags === undefined) {
    tags = new Map();
    keptTags.set(s.db, tags);
  }
  const all = piecesOf(
    segmenterFor(s.language.code).segment(s.context),
    () => false,
  );
  return all.map(({ text, start }, i) => {
    const asNoun =
      s.language.context.capitalNouns &&
      /^\p{Lu}\p{Ll}/u.test(text) &&
      i > 0 &&
      /^[\p{L}\p{N},]/u.test(all[i - 1]!.text);
    const key = lookupKey(text);
    const keptKey = `${asNoun}\u0000${key}`;
    let tag = tags.get(keptKey);
    if (tag === undefined) {
      tag = dictionaryTag(s, key, asNoun);
      if (tags.size >= KEPT_TAGS) tags.clear();
      tags.set(keptKey, tag);
    }
    return { key, start, length: text.length, tag, scores: NO_SCORES };
  });
};

/**
 * Parts of speech a dictionary and a treebank tell apart differently, with
 * the same meaning either way: `quand` the adverb or the conjunction, `oui`
 * the adverb or the interjection, French `ne` (`PART` here, `ADV` there).
 */
const ALIKE: ReadonlyArray<ReadonlySet<string>> = [
  new Set(["ADV", "SCONJ"]),
  new Set(["ADV", "INTJ", "PART"]),
];

/**
 * The grammar file has a line for both, so they mean different things: Russian
 * `пока`, "while" (`SCONJ`) and "for now" (`ADV`).
 */
const toldApart = (s: Sentence, key: string, a: string, b: string): boolean => {
  const lines = new Set(
    formRows(s.db, key)
      .filter((row) => row.sourcePos === GRAMMAR_SOURCE_POS)
      .map((row) => kindOf(row.pos)),
  );
  return lines.has(a) && lines.has(b);
};

/** The tags' coarse part of speech: an auxiliary is a verb, and conjunctions are one. */
const kindOf = (tag: string): string => {
  const pos = tag.split(":")[0]!;
  return pos === "AUX" ? "VERB" : pos === "CCONJ" ? "SCONJ" : pos;
};

/** The perfect's auxiliary (`context.perfectAuxiliary`) stands before the word, at most adverbs between. */
const afterPerfect = (
  s: Sentence,
  pieces: ReadonlyArray<TaggedPiece>,
  at: number,
): boolean => {
  let i = at - 1;
  while (pieces[i]?.tag === "ADV") i--;
  const before = pieces[i];
  return (
    before !== undefined &&
    formRows(s.db, before.key).some(
      (row) => row.lemma === s.language.context.perfectAuxiliary,
    )
  );
};

const PARTICIPLE = "VERB:Part";

/**
 * A participle is the verb after the perfect's auxiliary, even where the
 * tagger takes it for an adjective (`non abbiamo ovviamente vinto`), and else
 * doesn't pass an adjective: `la porte est ouverte`, `un jeu annoté` read best
 * as "open", "annotated", while `j'ai travaillé` is the verb.
 */
const participleKind = (
  s: Sentence,
  pieces: ReadonlyArray<TaggedPiece>,
  at: number,
  tags: ReadonlyArray<string>,
): "VERB" | "ADJ" | undefined => {
  const { tag, scores } = pieces[at]!;
  const verbs = tags.flatMap((one, t) =>
    kindOf(one) === "VERB" ? [{ one, score: scores[t]! }] : [],
  );
  const likeliest = verbs.reduce((a, b) => (b.score > a.score ? b : a)).one;
  if (tag !== PARTICIPLE && !(tag === "ADJ" && likeliest === PARTICIPLE)) {
    return undefined;
  }
  return afterPerfect(s, pieces, at) ? "VERB" : "ADJ";
};

/** The word is a clause of its own, as an interjection is: `Vale.`, `Merci, …`, `Vale y continuamos`. */
const standsAlone = (
  pieces: ReadonlyArray<TaggedPiece>,
  at: number,
): boolean => {
  const before = pieces[at - 1];
  const after = pieces[at + 1];
  return (
    (before === undefined || isBreak(before)) &&
    (after === undefined || isBreak(after) || after.tag === "CCONJ")
  );
};

const INFINITIVE = "VERB:Inf";

/**
 * A word that is both a verb's infinitive and a form the grammar file has a
 * line for (Russian `есть`, "to eat" and "there is") opens on the one its tag
 * says: `я хочу есть`, `здесь есть кафе`. Both are verbs, so the part of
 * speech alone doesn't tell them apart.
 */
const infinitiveFirst = (
  pieces: ReadonlyArray<TaggedPiece>,
  at: ReadonlyArray<number>,
  key: string,
  positions: ReadonlyArray<number>,
  own: LookupResult,
): LookupResult => {
  const first = positions[0]!;
  const verb = positions.find((i) => {
    const { pos, lemma } = own.entries[i]!;
    return pos === "VERB" && lookupKey(lemma) === key;
  });
  if (
    own.entries[first]!.pos !== "AUX" ||
    lookupKey(own.entries[first]!.lemma) !== key ||
    verb === undefined ||
    !at.every((i) => pieces[i]!.tag === INFINITIVE)
  ) {
    return own;
  }
  const entries = own.entries.filter((_, i) => i !== verb);
  entries.splice(first, 0, own.entries[verb]!);
  return { ...own, entries };
};

/** How far ahead a part of speech must be of the first entry's to pass it. */
const LEAD = 3 * WEIGHT_SCALE;

/**
 * What a verb that opens its clause gets on top of the tagger's score: before
 * an article or a pronoun, and as the speaker's form before a preposition or
 * an adverb. Checked on the Spanish and Italian treebanks and on real text
 * (2026-12-23): the nouns it takes are mostly headlines (`Vuelo a Leeds`).
 */
const OPENING_BEFORE_OBJECT = 33 * WEIGHT_SCALE;
const OPENING_BY_SPEAKER = 22 * WEIGHT_SCALE;

/**
 * How much surer it is than the tagger that the word is a verb, because its
 * clause opens with it and has no other (`context.openingVerb`): `Trabajo en
 * casa`, `Gioco a calcio`, not `Trabajo y familia son importantes`.
 */
const openingVerbLead = (
  s: Sentence,
  pieces: ReadonlyArray<TaggedPiece>,
  at: number,
  entries: ReadonlyArray<LookupEntry>,
): number => {
  const opening = s.language.context.openingVerb;
  const next = pieces[at + 1];
  if (
    opening === undefined ||
    next === undefined ||
    !pieces.slice(0, at).every(isBreak) ||
    opening.notBefore.includes(next.key)
  ) {
    return 0;
  }
  const verbs = entries.filter((entry) => kindOf(entry.pos) === "VERB");
  // a form with a person (`1st person`), not `partido`
  const person = opening.label.slice(0, opening.label.indexOf(":") + 1);
  const by = (start: string) =>
    verbs.some((entry) =>
      parseReadings(entry.formGrammar, new Set()).some(({ label }) =>
        label?.startsWith(start),
      ),
    );
  if (!by(person)) return 0;
  for (const piece of pieces.slice(at + 1)) {
    if (isBreak(piece) || piece.tag === "SCONJ") break;
    if (piece.tag === "VERB" || piece.tag === "AUX") return 0;
  }
  if (next.tag === "DET" || next.tag === "PRON") return OPENING_BEFORE_OBJECT;
  if (next.tag !== "ADP" && next.tag !== "ADV") return 0;
  return by(opening.label) ? OPENING_BY_SPEAKER : LEAD;
};

/** The clicked word's pieces in the sentence: the host, for an elided word and its host (`homme` of `l'homme`). */
export const clickedPieces = (
  s: Sentence,
  pieces: ReadonlyArray<TaggedPiece>,
  key: string,
): ReadonlyArray<number> =>
  s.clicked.flatMap((i) => {
    const { start, end } = s.tokens[i]!;
    const at = pieces.findIndex(
      (piece) => piece.start >= start && piece.start < end && piece.key === key,
    );
    return at < 0 ? [] : [at];
  });

/**
 * The word's own entries of the part of speech it has in the sentence first
 * (`context.partOfSpeech`): `une belle maison` opens on `beau` "beautiful",
 * not on the noun `la belle`, and `il en parle` on the pronoun `en`.
 *
 * Only the parts of speech of the word's entries compete, and one must be
 * clearly ahead (`LEAD`) of the first entry's, which else stays: the order
 * without a sentence is by how common a word is. A name never comes first so
 * (capitals say that), and an entry of several words (`se lever` for `lève`)
 * keeps its place, as in `orderByNeighbours`. An archaic word stays last.
 *
 * A verb that opens its clause needs less (`openingVerbLead`).
 *
 * What a pronoun or an auxiliary before the word says (`hint`) is surer than
 * the tagger: `yo como pan` stays a verb, and `elle est déjà partie` a verb or
 * an adjective.
 */
export const orderByPartOfSpeech = (
  s: Sentence,
  { own, hint }: Ordered,
): LookupResult => {
  if (own.entries.length < 2) return own;
  const host = own.segments?.at(-1);
  // Parts of a compound: the sentence speaks of the whole.
  if (
    host !== undefined &&
    !(s.language.elision && own.segments!.at(-2)?.text.match(/['’]$/u))
  ) {
    return own;
  }
  const pieces = taggedPieces(s);
  if (pieces === undefined) return own;
  const at = clickedPieces(s, pieces, lookupKey(host?.text ?? s.word));
  if (at.length === 0) return own;

  const single = (entry: LookupEntry) => !/\s/u.test(entry.lemma);
  const positions = (host?.entries ?? own.entries.map((_, i) => i)).filter(
    (i) => single(own.entries[i]!) && !isArchaic(own.entries[i]!),
  );
  const sorted = [...positions].sort((a, b) => a - b);
  if (sorted.length < 2) return own;
  const first = kindOf(own.entries[sorted[0]!]!.pos);
  const allowed = (kind: string) =>
    kind === "VERB" ||
    !(hint === "verb" || (hint === "participle" && kind !== "ADJ"));
  const kinds = [
    ...new Set(sorted.map((i) => kindOf(own.entries[i]!.pos))),
  ].filter((kind) => kind === first || allowed(kind));
  const tags = warmTagger(s.language)!.tags;
  const winner = (i: number): string => {
    const piece = pieces[i]!;
    // The dictionary has no entry for what the word is here (a treebank's
    // `tout` in `tout le gâteau` is an adjective), so it says nothing.
    if (!kinds.includes(kindOf(piece.tag))) return first;
    if (first === "ADJ" && kinds.includes("VERB")) {
      const participle = participleKind(s, pieces, i, tags);
      if (participle !== undefined) return participle;
    }
    const lead = kinds.includes("VERB")
      ? openingVerbLead(s, pieces, i, own.entries)
      : 0;
    const score = (kind: string) =>
      tags.reduce(
        (best, tag, t) =>
          kindOf(tag) === kind ? Math.max(best, piece.scores[t]!) : best,
        -Infinity,
      ) + (kind === "VERB" ? lead : 0);
    const best = kinds.reduce((a, b) => (score(b) > score(a) ? b : a));
    return best === "PROPN" ||
      // A name written as one stays it: `проводить Рождество`, "Christmas"
      // and not the "birth" it is made of.
      (first === "PROPN" &&
        clickedIs(s, ({ capitalInside }) => capitalInside)) ||
      // `Un grand merci`: the interjection says it better than "mercy".
      (first === "INTJ" && (best === "NOUN" || standsAlone(pieces, i))) ||
      (ALIKE.some((kinds) => kinds.has(best) && kinds.has(first)) &&
        !toldApart(s, piece.key, best, first)) ||
      score(best) - score(first) < LEAD
      ? first
      : best;
  };
  // Every occurrence must agree, when the click is ambiguous.
  const kind = winner(at[0]!);
  if (kind === first && host === undefined) {
    return infinitiveFirst(pieces, at, lookupKey(s.word), sorted, own);
  }
  if (kind === first || at.some((i) => winner(i) !== kind)) return own;

  const isKind = (i: number) => kindOf(own.entries[i]!.pos) === kind;
  s.because?.(`the tagger reads it as ${kind}`);
  return putFirst(own, sorted.filter(isKind), sorted);
};
