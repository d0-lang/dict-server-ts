import {
  cardLemma,
  CONSTRUCTION_SOURCE_POS,
  type ConstructionCard,
  type Constructions,
  constructionLemma,
  constructionWords,
  type PronounLine,
  pronounForms,
  readConstructions,
  type SlotForm,
} from "@dict/core/constructions";
import type { DictionaryDb } from "@dict/core/DictionaryDb";
import {
  AFTER_PREPOSITION,
  parseReadings,
  type Reading,
} from "@dict/core/formGrammar";
import type { Language } from "@dict/core/language";
import { lookupKey } from "@dict/core/lookupKey";
import { FormSource, GRAMMAR_SOURCE_POS, type UdPos } from "@dict/core/schema";
import { formRows, tokenInfos } from "../common/forms.ts";
import {
  type ContextHit,
  positionsOf,
  type Token,
  tokenize,
} from "../common/tokenize.ts";

/**
 * Construction cards (`languages/<lang>/constructions.toml`,
 * `@dict/core/constructions`): a word in the card's slot and the card's words
 * around the clicked word (`тебе нравится`, `у него нет`, `мне уже пора`,
 * `брату нравится`) show the card's entry first, the slot and the words
 * underlined. A slot takes a form whose grammar (`forms.grammar`) has the
 * slot's case: a person pronoun (`мне` is `я: dat`), which picks the card's
 * entry for that person, or a noun, shown with the entry of `он` or `они`
 * said of the noun (`брат likes`). Of the cards that match, the one with the
 * most words wins: `у меня не было` is "I didn't have", not `у меня было`
 * "I had".
 */

/** A card with its words as the matcher compares them (`Prepared.fold`). */
type PreparedCard = {
  readonly card: ConstructionCard;
  readonly before: string | undefined;
  readonly except: ReadonlySet<string>;
  readonly words: ReadonlyArray<ReadonlyArray<string>>;
};

type Prepared = {
  readonly file: Constructions;
  /** A word's key with optional letters written plainly (`ее` for `её`). */
  readonly fold: (text: string) => string;
  readonly between: ReadonlySet<string>;
  readonly numbers: ReadonlySet<string>;
  /** Each person's form in each card's slot (`мне`). */
  readonly slotForm: SlotForm;
  /** `он gen`: the person has a form for after a preposition in that case (`него`). */
  readonly afterPreposition: ReadonlySet<string>;
  /** Each entry's nominative plurals (`братья`): what a plural noun in a slot is called. */
  readonly plurals: ReadonlyMap<number, ReadonlyArray<string>>;
  readonly cards: ReadonlyArray<PreparedCard>;
};

/** Words that may stand between a card's preposition and a noun in its slot. */
const MODIFIERS: ReadonlySet<UdPos> = new Set(["ADJ", "DET", "NUM"]);

/** Most of them. */
const MAX_MODIFIERS = 2;

/** Persons whose noun shows: `он` for one, `они` for more. */
const HE = 2;
const THEY = 6;

const prepared = new WeakMap<DictionaryDb, Prepared | null>();

/** The grammar file's lines that say what person pronoun they are a form of. */
export const pronounLines = (
  db: DictionaryDb,
  numbers: ReadonlySet<string>,
): ReadonlyArray<PronounLine> =>
  db.$client
    .query<{ lemma: string; grammar: string }, []>(
      `SELECT e.lemma AS lemma, f.grammar AS grammar FROM forms f JOIN entries e ON e.id = f.entry_id
       WHERE e.source_pos = '${GRAMMAR_SOURCE_POS}' AND f.source = ${FormSource.Lemma}
         AND f.grammar LIKE '%:%' ORDER BY e.id`,
    )
    .all()
    .map((row) => ({
      lemma: row.lemma,
      readings: parseReadings(row.grammar, numbers),
    }));

/**
 * The language's cards, read and prepared once per dictionary; the server
 * calls it at startup, so an invalid file, or one whose persons the grammar
 * file gives no form, stops it there.
 */
export const preparedOf = (
  db: DictionaryDb,
  language: Language,
): Prepared | undefined => {
  const known = prepared.get(db);
  if (known !== undefined) return known ?? undefined;
  const file = readConstructions(language.code);
  if (file === undefined || language.formGrammar === undefined) {
    prepared.set(db, null);
    return undefined;
  }
  const fold = (text: string) =>
    language.optionalLetters.reduce(
      (folded, [letter, plain]) => folded.replaceAll(letter, plain),
      lookupKey(text),
    );
  const numbers = new Set(Object.values(language.formGrammar.numbers));
  const lines = pronounLines(db, numbers);
  const result: Prepared = {
    file,
    fold,
    between: new Set(file.between.map(fold)),
    numbers,
    slotForm: pronounForms(file, lines),
    afterPreposition: new Set(
      lines.flatMap((line) =>
        line.readings.flatMap((r) =>
          r.tags.includes(AFTER_PREPOSITION) ? [`${r.of} ${r.case}`] : [],
        ),
      ),
    ),
    plurals: nominativePlurals(db, language),
    cards: file.card.map((card) => ({
      card,
      before: card.before === undefined ? undefined : fold(card.before),
      except: new Set((card.except ?? []).map(fold)),
      words: constructionWords(card).map((run) => run.map(fold)),
    })),
  };
  prepared.set(db, result);
  return result;
};

/** What fills a card's slot: a person, or a noun (its sentence form and nominative). */
type Filler =
  | { readonly person: number }
  | {
      readonly person: number;
      readonly noun: { readonly form: string; readonly name: string };
    };

type Match = {
  readonly card: ConstructionCard;
  readonly filler: Filler;
  /** Which of the card's `words` matched. */
  readonly word: number;
  readonly tokens: ReadonlyArray<number>;
  /** How many words the card's words are (`не было` is two). */
  readonly length: number;
  /** Words between the slot and the card's words. */
  readonly gap: number;
  /** The slot's word. */
  readonly slot: number;
  /** The card's words stand before the slot (`есть у тебя`). */
  readonly slotAfter: boolean;
};

/**
 * Most card words first; then a person pronoun in the slot over a noun, whose
 * case is often one of several (`мне очень нравятся пустыни`: `мне`, not
 * `пустыни`, which can be dative); then most words, then fewest between.
 */
const rank = (a: Match, b: Match) =>
  b.length - a.length ||
  Number("noun" in a.filler) - Number("noun" in b.filler) ||
  b.tokens.length - a.tokens.length ||
  a.gap - b.gap;

/** A card's hit; for a noun in the slot, the headword and noun it shows. */
export type CardHit = ContextHit & {
  readonly noun?: { readonly lemma: string; readonly name: string };
};

/**
 * The entry ids of the card that matches around `word` in `context`, with the
 * words it covers; none when the language has no cards or none matches.
 */
export const constructionHits = (
  db: DictionaryDb,
  word: string,
  context: string,
  language: Language,
  at?: number,
): ReadonlyArray<CardHit> => {
  const ready = preparedOf(db, language);
  if (ready === undefined) return [];
  const { file, fold, between, numbers } = ready;
  const tokens = tokenize(context, language.code);
  const keys = tokens.map((token) => fold(token.key));
  const clicked = positionsOf(tokens, word, language.code, { context, at });
  if (clicked.length === 0) return [];
  const info = tokenInfos(db);
  const isNumber = (i: number) =>
    /^\d+$/u.test(keys[i]!) ||
    formRows(db, tokens[i]!.key).some((row) => row.pos === "NUM");

  // Per word: its person pronoun readings, and its noun readings.
  const readings = new Map<
    number,
    {
      readonly pronoun: ReadonlyArray<Reading>;
      readonly noun: ReadonlyArray<{
        readonly reading: Reading;
        readonly id: number;
        readonly lemma: string;
        readonly proper: boolean;
      }>;
    }
  >();
  const readingsAt = (i: number) => {
    let found = readings.get(i);
    if (found === undefined) {
      const rows = formRows(db, tokens[i]!.key);
      found = {
        pronoun: rows.flatMap((row) =>
          parseReadings(row.grammar, numbers).filter(
            (r) => r.of !== undefined && file.persons.includes(r.of),
          ),
        ),
        noun: rows.flatMap((row) =>
          row.pos === "NOUN" || row.pos === "PROPN"
            ? parseReadings(row.grammar, numbers).map((reading) => ({
                reading,
                id: row.id,
                lemma: row.lemma,
                proper: row.pos === "PROPN",
              }))
            : [],
        ),
      };
      readings.set(i, found);
    }
    return found;
  };
  /** What fills `card`'s slot at word `s`, if anything does. */
  const fillerAt = (card: ConstructionCard, s: number): Filler | undefined => {
    const { pronoun, noun } = readingsAt(s);
    const afterPreposition = card.before !== undefined;
    const person = pronoun.find(
      (r) =>
        r.case === card.slot &&
        (r.tags.includes(AFTER_PREPOSITION)
          ? afterPreposition
          : !afterPreposition ||
            !ready.afterPreposition.has(`${r.of} ${r.case}`)),
    );
    if (person !== undefined) {
      return { person: file.persons.indexOf(person.of!) };
    }
    if (pronoun.length > 0) return undefined;
    const filled = noun.find(({ reading }) => reading.case === card.slot);
    if (filled === undefined) return undefined;
    const plural =
      filled.reading.number !== undefined &&
      filled.reading.number !== singular(language);
    const text = context.slice(tokens[s]!.start, tokens[s]!.end);
    return {
      person: plural ? THEY : HE,
      noun: {
        form: filled.proper ? text : text.toLowerCase(),
        name: plural
          ? (closest(ready.plurals.get(filled.id), text.toLowerCase()) ??
            unstressed(filled.lemma))
          : unstressed(filled.lemma),
      },
    };
  };

  const matches: Array<Match> = [];
  /**
   * Where a preposition (`isPreposition`) stands before the slot at `s`:
   * right before it, or for a noun, before at most `MAX_MODIFIERS` words that
   * can be adjectives or determiners (`у моей сестры`, `у его брата`);
   * undefined when none does.
   */
  const prepositionAt = (
    isPreposition: (p: number) => boolean,
    s: number,
    noun: boolean,
  ): number | undefined => {
    for (let p = s - 1; p >= 0 && p >= s - 1 - MAX_MODIFIERS; p--) {
      if (tokens[p + 1]!.breakBefore) return undefined;
      if (isPreposition(p)) return p;
      if (
        !noun ||
        !formRows(db, tokens[p]!.key).some((row) => MODIFIERS.has(row.pos))
      ) {
        return undefined;
      }
    }
    return undefined;
  };

  const anyPreposition = (p: number) =>
    formRows(db, tokens[p]!.key).some((row) => row.pos === "ADP");

  const present = new Set(keys);
  for (const { card, before, except, words } of ready.cards) {
    // Most sentences have none of a card's words: then no slot is looked for.
    if (!words.some((run) => present.has(run[0]!))) continue;
    for (let s = 0; s < tokens.length; s++) {
      if (before !== undefined && s === 0) continue;
      const filler = fillerAt(card, s);
      if (filler === undefined) continue;
      const noun = "noun" in filler;
      // A noun that another preposition governs is no slot of a card without
      // one: `по итогам года`, `на улице холодно`.
      if (
        before === undefined &&
        noun &&
        prepositionAt(anyPreposition, s, true) !== undefined
      ) {
        continue;
      }
      const p =
        before === undefined
          ? s
          : prepositionAt((at) => keys[at] === before, s, noun);
      if (p === undefined) continue;
      const slot = Array.from({ length: s - p + 1 }, (_, i) => p + i);
      words.forEach((run, w) => {
        const forward = after(
          tokens,
          keys,
          run,
          s,
          card,
          file,
          between,
          isNumber,
        );
        // A noun after the card's words is mostly their subject (`нужны
        // запчасти`), so only a pronoun takes a slot there.
        const found =
          forward ??
          (card.slotAfter === true && !noun
            ? beforeSlot(tokens, keys, run, slot[0]!)
            : undefined);
        if (found === undefined) return;
        // A noun before the words of an age has a number with it (`брату
        // пять лет`), or it is a year of something (`итогам года`).
        if (noun && card.numbers === true && found.run.length === run.length) {
          return;
        }
        const next = found.end;
        const hasNext = next < tokens.length && !tokens[next]!.breakBefore;
        // After the words, past `between` words (`нельзя было не`, `всё
        // равно завтра позвоню`): an exception, or for `notBeforeVerb` a
        // verb other than an infinitive, makes the match something else.
        if (next > s) {
          for (let at = next; at < tokens.length; at++) {
            if (tokens[at]!.breakBefore) break;
            if (except.has(keys[at]!)) return;
            if (between.has(keys[at]!)) continue;
            const word = info(tokens[at]!.key);
            if (card.notBeforeVerb === true && word.verb && !word.verbLemma) {
              return;
            }
            break;
          }
        }
        matches.push({
          card,
          filler,
          word: w,
          tokens: [
            ...slot,
            ...found.run,
            ...(card.withNext === true && hasNext && next > s ? [next] : []),
          ].sort((a, b) => a - b),
          length: run.length,
          gap: found.gap,
          slot: s,
          slotAfter: forward === undefined,
        });
      });
    }
  }
  // A slot with a card's words after it isn't also the slot of words before
  // it: in `то есть у меня не было`, `есть` is part of `то есть`.
  const before = new Set(
    matches.flatMap((match) => (match.slotAfter ? [] : [match.slot])),
  );
  const best = matches
    .filter(
      (match) =>
        !(match.slotAfter && before.has(match.slot)) &&
        match.tokens.some((i) => clicked.includes(i)),
    )
    .sort(rank)[0];
  if (best === undefined) return [];
  const meaning =
    best.card.meanings === undefined ? undefined : best.card.words[best.word];
  const lemma = constructionLemma(
    ready.slotForm,
    best.card,
    best.filler.person,
    meaning,
  );
  const noun =
    "noun" in best.filler
      ? {
          lemma: cardLemma(best.card, best.filler.noun.form, meaning),
          name: best.filler.noun.name,
        }
      : undefined;
  return entryIds(db, lookupKey(lemma)).map((id) => ({
    id,
    tokens: best.tokens,
    ...(noun === undefined ? {} : { noun }),
  }));
};

/** The language's singular label (`sg`). */
const singular = (language: Language) =>
  language.formGrammar?.numbers["singular"];

/** `word` without stress marks. */
const unstressed = (word: string) =>
  word.normalize("NFD").replace(/[̀́]/gu, "").normalize("NFC");

/**
 * Each entry's nominative plurals (`братья`), read once: `forms` has no index
 * by entry, so asking per lookup scans the whole table. A form in another
 * script than its lemma (`brátʹja`, a table's transliteration) is not one. A
 * noun without one is plural only (`лю́ди`), and its lemma is its name.
 */
const nominativePlurals = (
  db: DictionaryDb,
  language: Language,
): ReadonlyMap<number, ReadonlyArray<string>> => {
  const grammar = language.formGrammar;
  const kase = grammar?.cases["nominative"];
  const number = grammar?.numbers["plural"];
  const plurals = new Map<number, Array<string>>();
  if (kase === undefined || number === undefined) return plurals;
  const rows = db.$client
    .query<{ id: number; lemma: string; form: string }, [string]>(
      `SELECT f.entry_id AS id, e.lemma AS lemma, f.form AS form FROM forms f JOIN entries e ON e.id = f.entry_id
       WHERE f.source = ${FormSource.Inflection} AND e.pos IN ('NOUN', 'PROPN')
         AND (', ' || f.grammar || ', ') LIKE '%, ' || ?1 || ', %'`,
    )
    .all(`${kase} ${number}`);
  for (const row of rows) {
    if (!sameScript(row.lemma, row.form)) continue;
    const known = plurals.get(row.id);
    if (known === undefined) plurals.set(row.id, [row.form]);
    else known.push(row.form);
  }
  return plurals;
};

/**
 * Of a noun's nominative plurals, the one that shares most letters at the
 * start with its form in the sentence, then the one closest to it in length:
 * `сыновьям` is `сыновья`, `сынам` `сыны`.
 */
const closest = (
  plurals: ReadonlyArray<string> | undefined,
  form: string,
): string | undefined => {
  const shared = (plural: string) => {
    let n = 0;
    while (n < plural.length && plural[n] === form[n]) n++;
    return n;
  };
  const distance = (plural: string) => Math.abs(plural.length - form.length);
  return plurals?.reduce((best, plural) =>
    shared(plural) - shared(best) > 0 ||
    (shared(plural) === shared(best) && distance(plural) < distance(best))
      ? plural
      : best,
  );
};

/** `form` is written in the script of `lemma`'s first letter. */
const sameScript = (lemma: string, form: string): boolean => {
  const latin = /\p{Script=Latin}/u;
  return latin.test(lemma.charAt(0)) === latin.test(form);
};

type Found = {
  /** The tokens of the card's words, and of numbers before them. */
  readonly run: ReadonlyArray<number>;
  /** The token after them. */
  readonly end: number;
  readonly gap: number;
};

/** `run` spelled at `from`, in one clause. */
const spelledAt = (
  tokens: ReadonlyArray<Token>,
  keys: ReadonlyArray<string>,
  run: ReadonlyArray<string>,
  from: number,
): boolean =>
  from >= 0 &&
  run.every(
    (word, offset) =>
      keys[from + offset] === word &&
      (offset === 0 || !tokens[from + offset]!.breakBefore),
  );

/**
 * The card's words after the slot at `s`, with at most `maxBetween` of the
 * file's `between` words in front of them, all in the slot's clause. A card
 * with `numbers` also takes numbers there, which are part of the match
 * (`мне двадцать лет`) and don't count as words between.
 */
const after = (
  tokens: ReadonlyArray<Token>,
  keys: ReadonlyArray<string>,
  run: ReadonlyArray<string>,
  s: number,
  card: ConstructionCard,
  file: Constructions,
  between: ReadonlySet<string>,
  isNumber: (i: number) => boolean,
): Found | undefined => {
  let gap = 0;
  const numbers: Array<number> = [];
  for (let at = s + 1; at < tokens.length; at++) {
    if (tokens[at]!.breakBefore) return undefined;
    if (spelledAt(tokens, keys, run, at)) {
      return {
        run: [...numbers, ...run.map((_, offset) => at + offset)],
        end: at + run.length,
        gap,
      };
    }
    if (card.numbers === true && isNumber(at)) {
      numbers.push(at);
      continue;
    }
    if (!between.has(keys[at]!) || ++gap > file.maxBetween) return undefined;
  }
  return undefined;
};

/** The card's words right before the slot, which starts at `start` (`есть у тебя`). */
const beforeSlot = (
  tokens: ReadonlyArray<Token>,
  keys: ReadonlyArray<string>,
  run: ReadonlyArray<string>,
  start: number,
): Found | undefined => {
  const from = start - run.length;
  if (!spelledAt(tokens, keys, run, from) || tokens[start]!.breakBefore) {
    return undefined;
  }
  return { run: run.map((_, offset) => from + offset), end: start, gap: 0 };
};

const entryIds = (db: DictionaryDb, form: string): ReadonlyArray<number> =>
  db.$client
    .query<{ id: number }, [string]>(
      `SELECT e.id AS id FROM forms f JOIN entries e ON e.id = f.entry_id
       WHERE f.form = ?1 AND e.source_pos = '${CONSTRUCTION_SOURCE_POS}' ORDER BY e.id`,
    )
    .all(form)
    .map((row) => row.id);
