import {
  cardLemma,
  CONSTRUCTION_SOURCE_POS,
  type ConstructionCard,
  type Constructions,
  constructionLemma,
  constructionsFile,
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
import { FormSource, GRAMMAR_SOURCE_POS } from "@dict/core/schema";
import { type FormRow, tokenInfos } from "../common/forms.ts";
import { prepositionBefore } from "./prepositionCase.ts";
import { isSomeone } from "./someone.ts";
import type { ContextHit } from "../common/tokenize.ts";
import type { Sentence, Word } from "./sentence.ts";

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
  readonly before: ReadonlySet<string> | undefined;
  readonly except: ReadonlySet<string>;
  readonly notWith: ReadonlySet<string>;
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
  /** Cases a noun is in only after a preposition (`prep`). */
  readonly prepositional: ReadonlySet<string>;
  readonly cards: ReadonlyArray<PreparedCard>;
};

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

/** Whether the dictionary was imported with construction cards. */
const hasCards = (db: DictionaryDb): boolean =>
  db.$client
    .query<{ one: number }, [string]>(
      "SELECT 1 AS one FROM entries WHERE source_pos = ? LIMIT 1",
    )
    .get(CONSTRUCTION_SOURCE_POS) !== null;

/**
 * The language's cards, read and prepared once per dictionary imported with
 * them; the server calls it at startup, so an invalid file, or one whose
 * persons the grammar file gives no form, stops it there.
 */
export const preparedOf = (
  db: DictionaryDb,
  language: Language,
): Prepared | undefined => {
  const known = prepared.get(db);
  if (known !== undefined) return known ?? undefined;
  const file = readConstructions(language.code);
  const cards = hasCards(db);
  // Cards for a verb's form alone (`verbForms.ts`) have no slots to fill.
  if (file !== undefined && file.card.length === 0) {
    prepared.set(db, null);
    return undefined;
  }
  if (file === undefined || language.formGrammar === undefined || !cards) {
    // A dictionary imported with cards needs them to show them: without the
    // file (left out of an image), the server stops instead of quietly
    // showing none. One imported without cards has none to show.
    if (cards) {
      throw new Error(
        `the dictionary has construction cards, but ${
          file === undefined
            ? `there is no ${constructionsFile(language.code)}`
            : `languages/${language.code}/language.toml has no formGrammar`
        }`,
      );
    }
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
    prepositional: new Set(
      language.formGrammar.onlyAfterPreposition.flatMap((name) => {
        const label = language.formGrammar?.cases[name];
        return label === undefined ? [] : [label];
      }),
    ),
    cards: file.card.map((card) => ({
      card,
      before:
        card.before === undefined
          ? undefined
          : new Set([card.before, ...(card.alsoBefore ?? [])].map(fold)),
      except: new Set((card.except ?? []).map(fold)),
      notWith: new Set((card.notWith ?? []).map(fold)),
      words: constructionWords(card).map((run) => run.map(fold)),
    })),
  };
  prepared.set(db, result);
  return result;
};

/** A word's readings as the cards read them. */
type WordReadings = {
  /** Its person pronoun readings (`я:dat`). */
  readonly pronoun: ReadonlyArray<Reading>;
  /** Every case it can be in. */
  readonly cases: ReadonlySet<string>;
  /** Its noun readings, with the noun. */
  readonly noun: ReadonlyArray<{
    readonly reading: Reading;
    readonly id: number;
    readonly lemma: string;
    readonly proper: boolean;
    readonly plural: boolean;
  }>;
};

/**
 * Readings per word, kept with its rows: `formRows` keeps those per file, so
 * a common word's grammar is read once, not in every sentence it is in.
 */
const readingsOfRows = new WeakMap<ReadonlyArray<FormRow>, WordReadings>();

const wordReadings = (
  rows: ReadonlyArray<FormRow>,
  { file, numbers }: Prepared,
  language: Language,
): WordReadings => {
  const known = readingsOfRows.get(rows);
  if (known !== undefined) return known;
  const pronoun: Array<Reading> = [];
  const cases = new Set<string>();
  const noun: Array<WordReadings["noun"][number]> = [];
  for (const row of rows) {
    for (const reading of parseReadings(row.grammar, numbers)) {
      if (reading.case !== undefined) cases.add(reading.case);
      if (reading.of !== undefined && file.persons.includes(reading.of)) {
        pronoun.push(reading);
      }
      if (row.pos === "NOUN" || row.pos === "PROPN") {
        noun.push({
          reading,
          id: row.id,
          lemma: row.lemma,
          proper: row.pos === "PROPN",
          plural:
            reading.number !== undefined &&
            reading.number !== singular(language),
        });
      }
    }
  }
  const found = { pronoun, cases, noun };
  readingsOfRows.set(rows, found);
  return found;
};

/** What fills a card's slot: a person, or a noun (its entry). */
type Filler =
  | { readonly person: number }
  | {
      readonly person: number;
      readonly noun: {
        readonly id: number;
        readonly lemma: string;
        readonly proper: boolean;
        readonly plural: boolean;
      };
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
  readonly slot: Word;
  /** The card's words stand before the slot (`есть у тебя`). */
  readonly slotAfter: boolean;
};

const rank = (a: Match, b: Match) =>
  b.length - a.length || b.tokens.length - a.tokens.length || a.gap - b.gap;

/** A card's hit; for a noun in the slot, the headword and noun it shows. */
export type CardHit = ContextHit & {
  readonly noun?: { readonly lemma: string; readonly name: string };
};

/** A sentence with what its words are to the cards. */
type Cards = {
  readonly s: Sentence;
  readonly ready: Prepared;
  readonly keyOf: (word: Word) => string;
  readonly readingsOf: (word: Word) => WordReadings;
};

const cardsOf = (s: Sentence, ready: Prepared): Cards => {
  const keys = s.words.map(({ key }) => ready.fold(key));
  const readings: Array<WordReadings | undefined> = [];
  return {
    s,
    ready,
    keyOf: ({ index }) => keys[index]!,
    readingsOf: ({ index, rows }) =>
      (readings[index] ??= wordReadings(rows, ready, s.language)),
  };
};

const isPreposition = (word: Word): boolean => word.canBe("ADP");

/** What fills `card`'s slot at `slot`, if anything does. */
const fillerAt = (
  { s, ready, readingsOf }: Cards,
  card: ConstructionCard,
  slot: Word,
): Filler | undefined => {
  const { pronoun, noun, cases } = readingsOf(slot);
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
    return { person: ready.file.persons.indexOf(person.of!) };
  }
  if (pronoun.length > 0) return undefined;
  const filled = noun.find(({ reading }) => reading.case === card.slot);
  if (filled === undefined) return undefined;
  if (
    card.onlySomeone &&
    !isSomeone(s.db, ready.numbers, slot.key, card.slot)
  ) {
    return undefined;
  }
  // Without the card's preposition, a noun is the slot only when nothing
  // else can govern it and it can be in no other case: not `по итогам
  // года`, nor `партии` (also `gen sg`, `acc pl`) in `выигрывать партии
  // казалось`. A case only a preposition takes doesn't count (`Анне` is
  // `dat sg, prep sg`).
  if (
    !afterPreposition &&
    ([...cases].some(
      (kase) => kase !== card.slot && !ready.prepositional.has(kase),
    ) ||
      prepositionBefore(slot, isPreposition, true) !== undefined)
  ) {
    return undefined;
  }
  return { person: filled.plural ? THEY : HE, noun: filled };
};

/**
 * The pronoun at `slot` can be an object, and something governs it: a verb of
 * its clause besides the card's words at `run` (Polish `nie zrozum mnie
 * źle`, "don't get me wrong", not `mnie jest źle`, "I feel bad"), or a
 * preposition before it (`dla mnie za ciepło`). An auxiliary takes none, nor
 * does a reflexive verb, whose object is its particle (`zrobiło jej się źle`,
 * "she began to feel sick").
 */
const isObject = (
  { s, ready, keyOf, readingsOf }: Cards,
  slot: Word,
  run: ReadonlyArray<number>,
): boolean => {
  const { accusative, genitive } = s.language.formGrammar?.cases ?? {};
  if (
    !readingsOf(slot).pronoun.some(
      (r) =>
        r.case !== undefined && (r.case === accusative || r.case === genitive),
    )
  ) {
    return false;
  }
  if (prepositionBefore(slot, isPreposition, false) !== undefined) return true;
  const { clause } = slot;
  const { reflexiveParticles } = s.language.context;
  if (clause.some((word) => word.isOneOf(reflexiveParticles))) return false;
  const info = tokenInfos(s.db);
  return clause.some(
    (word) =>
      word !== slot &&
      !run.includes(word.index) &&
      !ready.between.has(keyOf(word)) &&
      !info(word.key).infinitive &&
      word.canBe("VERB") &&
      !word.canBe("AUX"),
  );
};

/**
 * What follows the match, past `between` words (`нельзя было не`, `всё равно
 * завтра позвоню`, `dobrze mi idzie`), makes it something else: an exception,
 * or for `notBeforeVerb` a verb other than an infinitive.
 */
const isException = (
  { s, ready, keyOf }: Cards,
  { card, except }: PreparedCard,
  next: Word | undefined,
): boolean => {
  let word = next;
  for (; word !== undefined; word = word.after) {
    if (except.has(keyOf(word))) return true;
    if (!ready.between.has(keyOf(word))) break;
  }
  if (word === undefined || card.notBeforeVerb !== true) return false;
  const { verb, verbLemma } = tokenInfos(s.db)(word.key);
  return verb && !verbLemma;
};

/** `prepared`'s words `run` (its `w`-th) around `slot`, whose preposition opens at `opens`. */
const matchAt = (
  c: Cards,
  prepared: PreparedCard,
  w: number,
  filler: Filler,
  slot: Word,
  opens: Word,
): Match | undefined => {
  const { s, ready, keyOf } = c;
  const { card, notWith } = prepared;
  const run = prepared.words[w]!;
  const forward = after(c, run, slot, card);
  const found =
    forward ??
    (card.slotAfter === true ? beforeSlot(c, run, opens) : undefined);
  if (found === undefined) return undefined;
  const filled = s.words
    .slice(opens.index, slot.index + 1)
    .map(({ index }) => index);
  const beside =
    card.with === undefined
      ? undefined
      : wordBeside(c, ready.fold(card.with), [...filled, ...found.run]);
  if (card.with !== undefined && beside === undefined) return undefined;
  if (card.notBeforeVerb === true && isObject(c, slot, found.run)) {
    return undefined;
  }
  // `vom Gehen` is a noun.
  const isNoun = (word: Word) =>
    s.language.context.capitalNouns && word.capitalInside;
  if (
    notWith.size > 0 &&
    slot.clause.some((word) => notWith.has(keyOf(word)) && !isNoun(word))
  ) {
    return undefined;
  }
  const next = forward?.next;
  if (isException(c, prepared, forward === undefined ? slot.after : next)) {
    return undefined;
  }
  return {
    card,
    filler,
    word: w,
    tokens: [
      ...filled,
      ...found.run,
      ...(beside === undefined || filled.includes(beside) ? [] : [beside]),
      ...(card.withNext === true && next !== undefined ? [next.index] : []),
    ].sort((a, b) => a - b),
    length: run.length,
    gap: found.gap,
    slot,
    slotAfter: forward === undefined,
  };
};

/** Every card that matches somewhere in the sentence. */
const matchesOf = (c: Cards): ReadonlyArray<Match> => {
  const { s, ready, keyOf } = c;
  const present = new Set(s.words.map(keyOf));
  const matches: Array<Match> = [];
  for (const prepared of ready.cards) {
    const { card, before, words } = prepared;
    // Most sentences have none of a card's words: then no slot is looked for.
    if (!words.some((run) => present.has(run[0]!))) continue;
    for (const slot of s.words) {
      const filler = fillerAt(c, card, slot);
      if (filler === undefined) continue;
      const opens =
        before === undefined
          ? slot
          : prepositionBefore(
              slot,
              (word) => before.has(keyOf(word)),
              "noun" in filler,
            );
      if (opens === undefined) continue;
      words.forEach((_, w) => {
        const match = matchAt(c, prepared, w, filler, slot, opens);
        if (match !== undefined) matches.push(match);
      });
    }
  }
  return matches;
};

/**
 * The entry ids of the card that matches around the clicked word, with the
 * words it covers; none when the language has no cards or none matches.
 */
export const constructionHits = (s: Sentence): ReadonlyArray<CardHit> => {
  const { db, language, clicked } = s;
  const ready = preparedOf(db, language);
  if (ready === undefined || clicked.length === 0) return [];
  const c = cardsOf(s, ready);
  const matches = matchesOf(c);
  // A slot with a card's words after it isn't also the slot of words before
  // it: in `то есть у меня не было`, `есть` is part of `то есть`.
  const before = new Set(
    matches.flatMap((match) => (match.slotAfter ? [] : [match.slot])),
  );
  /** The card's words of a match, without its slot. */
  const wordsOf = ({ card, tokens, slot }: Match) =>
    [card.id, ...tokens.filter((i) => i !== slot.index)].join();
  // In `ihr fehlt mir`, `ihr` is the subject: a word that is a person's
  // plain form too isn't the slot where a sure one stands by the same words.
  const plainForms = new Set(
    ready.file.persons.map((person) => ready.fold(lookupKey(person))),
  );
  const isSure = ({ slot }: Match) => !plainForms.has(c.keyOf(slot));
  const sure = new Set(matches.filter(isSure).map(wordsOf));
  const best = matches
    .filter(
      (match) =>
        (isSure(match) || !sure.has(wordsOf(match))) &&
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
      ? nounOf(
          db,
          language,
          best.filler.noun,
          best.card,
          meaning,
          best.slot.text,
        )
      : undefined;
  return cardEntryIds(db, lookupKey(lemma)).map((id) => ({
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
 * The card's headword for a noun in its slot (`брату нравится`), and what the
 * noun is called in its gloss: the lemma, or for a plural the nominative
 * plural (`братья`); a noun with none is plural only (`лю́ди`), and its lemma
 * is that.
 */
const nounOf = (
  db: DictionaryDb,
  language: Language,
  noun: {
    readonly id: number;
    readonly lemma: string;
    readonly proper: boolean;
    readonly plural: boolean;
  },
  card: ConstructionCard,
  meaning: string | undefined,
  text: string,
) => {
  const lemma = cardLemma(
    card,
    noun.proper ? text : text.toLowerCase(),
    meaning,
  );
  const plural = noun.plural
    ? closest(nominativePlurals(db, language, noun), text.toLowerCase())
    : undefined;
  if (plural === undefined) return { lemma, name: unstressed(noun.lemma) };
  // Forms are stored as lookup keys: a name's plural (`ивановы`) takes its
  // capital back.
  return {
    lemma,
    name: noun.proper
      ? plural.charAt(0).toUpperCase() + plural.slice(1)
      : plural,
  };
};

/**
 * The entry's nominative plurals, but none in another script than its lemma
 * (`brátʹja`, a table's transliteration).
 */
const nominativePlurals = (
  db: DictionaryDb,
  language: Language,
  noun: { readonly id: number; readonly lemma: string },
): ReadonlyArray<string> => {
  const grammar = language.formGrammar;
  const kase = grammar?.cases["nominative"];
  const number = grammar?.numbers["plural"];
  if (kase === undefined || number === undefined) return [];
  return db.$client
    .query<{ form: string }, [number, string]>(
      `SELECT form FROM forms WHERE entry_id = ?1 AND grammar IS NOT NULL
         AND source = ${FormSource.Inflection}
         AND (', ' || grammar || ', ') LIKE '%, ' || ?2 || ', %'`,
    )
    .all(noun.id, `${kase} ${number}`)
    .map((row) => row.form)
    .filter((form) => sameScript(noun.lemma, form));
};

/**
 * Of a noun's nominative plurals, the one that shares most letters at the
 * start with its form in the sentence, then the one closest to it in length:
 * `сыновьям` is `сыновья`, `сынам` `сыны`.
 */
const closest = (
  plurals: ReadonlyArray<string>,
  form: string,
): string | undefined => {
  const shared = (plural: string) => {
    let n = 0;
    while (n < plural.length && plural[n] === form[n]) n++;
    return n;
  };
  const distance = (plural: string) => Math.abs(plural.length - form.length);
  if (plurals.length === 0) return undefined;
  return plurals.reduce((best, plural) =>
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
  /** The indexes of the card's words, and of numbers before them. */
  readonly run: ReadonlyArray<number>;
  /** The word after them in their clause. */
  readonly next: Word | undefined;
  readonly gap: number;
};

/** The last word of `run` spelled from `first` on, in one clause. */
const spelledAt = (
  { keyOf }: Cards,
  run: ReadonlyArray<string>,
  first: Word,
): Word | undefined => {
  let word: Word | undefined = first;
  let last: Word | undefined;
  for (const key of run) {
    if (word === undefined || keyOf(word) !== key) return undefined;
    last = word;
    word = word.after;
  }
  return last;
};

/**
 * The card's words after `slot`, with at most `maxBetween` of the file's
 * `between` words in front of them, all in the slot's clause. A card with
 * `numbers` also takes numbers there, which are part of the match (`мне
 * двадцать лет`) and don't count as words between.
 */
const after = (
  c: Cards,
  run: ReadonlyArray<string>,
  slot: Word,
  card: ConstructionCard,
): Found | undefined => {
  const { file, between } = c.ready;
  let gap = 0;
  const numbers: Array<number> = [];
  for (let word = slot.after; word !== undefined; word = word.after) {
    const { index } = word;
    const last = spelledAt(c, run, word);
    if (last !== undefined) {
      return {
        run: [...numbers, ...run.map((_, offset) => index + offset)],
        next: last.after,
        gap,
      };
    }
    const key = c.keyOf(word);
    if (card.numbers === true && (/^\d+$/u.test(key) || word.canBe("NUM"))) {
      numbers.push(index);
      continue;
    }
    if (!between.has(key) || ++gap > file.maxBetween) return undefined;
    if (card.notBetween?.includes(key)) return undefined;
  }
  return undefined;
};

/** The index of the word `key` among the words at `at` or right beside them, in their clause. */
const wordBeside = (
  { s, keyOf }: Cards,
  key: string,
  at: ReadonlyArray<number>,
): number | undefined => {
  const first = Math.min(...at);
  const last = Math.max(...at);
  return s.words
    .slice(Math.max(0, first - 1), last + 2)
    .find((word) => keyOf(word) === key && word.sharesClause(s.words[first]!))
    ?.index;
};

/** The card's words right before the slot, which opens at `opens` (`есть у тебя`). */
const beforeSlot = (
  c: Cards,
  run: ReadonlyArray<string>,
  opens: Word,
): Found | undefined => {
  const from = opens.index - run.length;
  const first = c.s.words[from];
  if (
    first === undefined ||
    opens.opensClause ||
    spelledAt(c, run, first) === undefined
  ) {
    return undefined;
  }
  return { run: run.map((_, offset) => from + offset), next: opens, gap: 0 };
};

/** The card entries found by `form` (`verbForms.ts` too). */
export const cardEntryIds = (
  db: DictionaryDb,
  form: string,
): ReadonlyArray<number> =>
  db.$client
    .query<{ id: number }, [string]>(
      `SELECT e.id AS id FROM forms f JOIN entries e ON e.id = f.entry_id
       WHERE f.form = ?1 AND e.source_pos = '${CONSTRUCTION_SOURCE_POS}' ORDER BY e.id`,
    )
    .all(form)
    .map((row) => row.id);
