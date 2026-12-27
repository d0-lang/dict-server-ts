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
import { type FormRow, formRows, tokenInfos } from "../common/forms.ts";
import { prepositionBefore } from "./prepositionCase.ts";
import { isSomeone } from "./someone.ts";
import {
  capitalisedInside,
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
  /** The slot's word. */
  readonly slot: number;
  /** The card's words stand before the slot (`есть у тебя`). */
  readonly slotAfter: boolean;
};

const rank = (a: Match, b: Match) =>
  b.length - a.length || b.tokens.length - a.tokens.length || a.gap - b.gap;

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

  const readings: Array<WordReadings | undefined> = [];
  const readingsAt = (i: number) =>
    (readings[i] ??= wordReadings(
      formRows(db, tokens[i]!.key),
      ready,
      language,
    ));
  const matches: Array<Match> = [];
  const plainForms = new Set(
    file.persons.map((person) => fold(lookupKey(person))),
  );
  /** The card's words of a match, without its slot. */
  const wordsOf = ({ card, tokens, slot }: Match) => [
    card.id,
    ...tokens.filter((i) => i !== slot),
  ];
  const anyPreposition = (p: number) =>
    formRows(db, tokens[p]!.key).some((row) => row.pos === "ADP");

  /** What fills `card`'s slot at word `s`, if anything does. */
  const fillerAt = (card: ConstructionCard, s: number): Filler | undefined => {
    const { pronoun, noun, cases } = readingsAt(s);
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
    if (
      card.onlySomeone &&
      !isSomeone(db, ready.numbers, tokens[s]!.key, card.slot)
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
        prepositionBefore(db, tokens, s, anyPreposition, true) !== undefined)
    ) {
      return undefined;
    }
    return {
      person: filled.plural ? THEY : HE,
      noun: filled,
    };
  };

  /**
   * The pronoun at `s` can be an object, and something governs it: a verb of
   * its clause besides the card's words at `run` (Polish `nie zrozum mnie
   * źle`, "don't get me wrong", not `mnie jest źle`, "I feel bad"), or a
   * preposition before it (`dla mnie za ciepło`). An auxiliary takes none, nor
   * does a reflexive verb, whose object is its particle (`zrobiło jej się źle`,
   * "she began to feel sick").
   */
  const particles = new Set(
    (language.context.reflexiveParticles ?? []).map(lookupKey),
  );
  const isReflexive = (clause: number): boolean =>
    tokens.some((token) => token.clause === clause && particles.has(token.key));
  const { accusative, genitive } = language.formGrammar?.cases ?? {};
  const isObject = (s: number, run: ReadonlyArray<number>): boolean =>
    readingsAt(s).pronoun.some(
      (r) =>
        r.case !== undefined && (r.case === accusative || r.case === genitive),
    ) &&
    (prepositionBefore(db, tokens, s, anyPreposition, false) !== undefined ||
      (!isReflexive(tokens[s]!.clause) &&
        tokens.some((token, i) => {
          if (
            token.clause !== tokens[s]!.clause ||
            i === s ||
            run.includes(i) ||
            between.has(keys[i]!)
          ) {
            return false;
          }
          const { words, infinitive } = info(token.key);
          return (
            !infinitive &&
            words.some((row) => row.pos === "VERB") &&
            !words.some((row) => row.pos === "AUX")
          );
        })));

  const present = new Set(keys);
  for (const { card, before, except, notWith, words } of ready.cards) {
    // Most sentences have none of a card's words: then no slot is looked for.
    if (!words.some((run) => present.has(run[0]!))) continue;
    for (let s = 0; s < tokens.length; s++) {
      if (before !== undefined && s === 0) continue;
      const filler = fillerAt(card, s);
      if (filler === undefined) continue;
      const p =
        before === undefined
          ? s
          : prepositionBefore(
              db,
              tokens,
              s,
              (at) => before.has(keys[at]!),
              "noun" in filler,
            );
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
        const found =
          forward ??
          (card.slotAfter === true
            ? beforeSlot(tokens, keys, run, slot[0]!)
            : undefined);
        if (found === undefined) return;
        const beside =
          card.with === undefined
            ? undefined
            : wordBeside(tokens, keys, fold(card.with), [
                ...slot,
                ...found.run,
              ]);
        if (card.with !== undefined && beside === undefined) return;
        if (card.notBeforeVerb === true && isObject(s, found.run)) return;
        if (
          notWith.size > 0 &&
          keys.some(
            (key, i) =>
              notWith.has(key) &&
              tokens[i]!.clause === tokens[s]!.clause &&
              // `vom Gehen` is a noun.
              !(
                language.context.capitalNouns &&
                capitalisedInside(context, tokens, [i])
              ),
          )
        ) {
          return;
        }
        const next = found.end;
        const hasNext = next < tokens.length && !tokens[next]!.breakBefore;
        // After the match, past `between` words (`нельзя было не`, `всё
        // равно завтра позвоню`, `dobrze mi idzie`): an exception, or for
        // `notBeforeVerb` a verb other than an infinitive, makes the match
        // something else.
        {
          const from = forward === undefined ? s + 1 : next;
          for (let at = from; at < tokens.length; at++) {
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
            ...(beside === undefined || slot.includes(beside) ? [] : [beside]),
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
  // In `ihr fehlt mir`, `ihr` is the subject: a word that is a person's
  // plain form too isn't the slot where a sure one stands by the same words.
  const isSure = ({ slot }: Match) => !plainForms.has(keys[slot]!);
  const sure = new Set(
    matches.filter(isSure).map((match) => wordsOf(match).join()),
  );
  const best = matches
    .filter(
      (match) =>
        (isSure(match) || !sure.has(wordsOf(match).join())) &&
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
          context.slice(tokens[best.slot]!.start, tokens[best.slot]!.end),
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
    if (card.notBetween?.includes(keys[at]!)) return undefined;
  }
  return undefined;
};

/** `word` stands among the words at `at` or right beside them, in their clause. */
const wordBeside = (
  tokens: ReadonlyArray<Token>,
  keys: ReadonlyArray<string>,
  word: string,
  at: ReadonlyArray<number>,
): number | undefined => {
  const first = Math.min(...at);
  const last = Math.max(...at);
  const i = keys.findIndex(
    (key, i) =>
      key === word &&
      i >= first - 1 &&
      i <= last + 1 &&
      tokens[i]!.clause === tokens[first]!.clause,
  );
  return i < 0 ? undefined : i;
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
