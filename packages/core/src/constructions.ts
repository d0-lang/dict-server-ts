import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Schema } from "effect";
import { LANGUAGES_DIR } from "./language.ts";
import { orDefault } from "./language/fields.ts";
import { AFTER_PREPOSITION, type Reading } from "./formGrammar.ts";
import { lookupKey } from "./lookupKey.ts";
import type { SenseExample } from "./schema.ts";

/**
 * Construction cards, in `languages/<lang>/constructions.toml`: set patterns
 * the language builds differently from the target language (Russian `мне
 * нравится` "I like", literally "it pleases me"). A card has a slot in a
 * case, which a person pronoun in that case fills (`тебе нравится`, `ему
 * нравится`; the grammar file says which form is which, `pronounForms`) or a
 * noun (`брату нравится`), and the words around it. The importer writes one entry per card and person (and per word, for
 * a card with `meanings`), with the person's gloss, the card's explanation
 * and its examples (`constructionEntries`). The server matches the pattern in
 * the sentence and shows that entry first, underlining the words it matched.
 *
 * A second kind, `verbForm`, is a grammar word and a form of any verb after it
 * (English `is sleeping`): what the word means only there, shown on the word
 * when the sentence has the verb.
 *
 * A third kind, `pattern`, is words that mean something only together, with
 * anything between them (`ne … plus`, `n'avoir plus qu'à`, `venir de` and an
 * infinitive): shown first on each of its words, all of them underlined.
 */

/** `source_pos` of a construction card's entries. */
export const CONSTRUCTION_SOURCE_POS = "construction";

/** The label a lookup puts on a card's entry, explained in the language's `labels.toml`. */
export const CONSTRUCTION_LABEL = "construction";

const Text = Schema.String.check(Schema.isMinLength(1));
const Words = Schema.Array(Text).check(Schema.isMinLength(1));

const Example = Schema.Struct({
  text: Text.check(Schema.isMaxLength(300)),
  translation: Schema.optionalKey(Text.check(Schema.isMaxLength(300))),
});

const Meaning = Schema.Struct({ gloss: Text, literal: Text });

const Card = Schema.Struct({
  id: Text,
  /** The slot's case, as `formGrammar.cases` labels it (`dat`). */
  slot: Text,
  /** A preposition right before the slot (`у` of `у меня есть`). */
  before: Schema.optionalKey(Text),
  /** Other spellings of `before` the sentence may have (`в` of `в мене є`). */
  alsoBefore: Schema.optionalKey(Words),
  /**
   * The words after the slot, each way they're written, each one or more
   * words (`есть`, `был`, `не будет`).
   */
  words: Words,
  /** The words as the headword shows them; the first of `words` by default. */
  headword: Schema.optionalKey(Text),
  /** The gloss per person, in `persons` order (`I like`, `you like`, ...). */
  glosses: Schema.optionalKey(Words),
  /**
   * Instead of `glosses`: the English for the first person, by word, each word
   * its own headword (`холодно` "I'm cold" makes `мне холодно`, `тебе
   * холодно` "you're cold"). A word may also give its literal reading
   * (`{ gloss = "I'm having fun", literal = "it's fun for someone" }`), which
   * `{literal}` in the explanation shows.
   */
  meanings: Schema.optionalKey(
    Schema.Record(Text, Schema.Union([Text, Meaning])),
  ),
  /**
   * Words of `meanings` that `{others}` in the explanation names, the first
   * three other than the word itself (`мне скучно, I'm bored; ...`).
   */
  others: Schema.optionalKey(Words),
  /**
   * A noun in the slot has to be a person or an animal (`import.people`): `у
   * брата є` is "my brother has", `у місті є` "in the city there is".
   */
  onlySomeone: Schema.optionalKey(Schema.Boolean),
  /** The slot may also stand right after the words (`есть у тебя`). */
  slotAfter: Schema.optionalKey(Schema.Boolean),
  /** Numbers may stand between the slot and the words (`мне двадцать лет`). */
  numbers: Schema.optionalKey(Schema.Boolean),
  /** Words that, right after the match, make it something else (`нельзя не`). */
  except: Schema.optionalKey(Words),
  /**
   * A word that has to stand between the slot and the words or right beside
   * them, where the words alone say something else: `się` of `chce mi się`
   * (`Tom chce mi pomóc`, "wants to help me").
   */
  with: Schema.optionalKey(Text),
  /** Of `between`, words that make it something else (`не всё равно`). */
  notBetween: Schema.optionalKey(Words),
  /**
   * A verb right after the words, other than an infinitive, makes it something
   * else: `ему хорошо ответили` is "they answered him well".
   * So does any in the clause where the slot's pronoun can be its object:
   * Polish `nie zrozum mnie źle`, "don't get me wrong", not "I feel bad".
   */
  notBeforeVerb: Schema.optionalKey(Schema.Boolean),
  /** Words that in the same clause make it something else (`es geht ihm schlecht`). */
  notWith: Schema.optionalKey(Words),
  /**
   * The word right after the words is part of the match: what someone isn't
   * up for in `не до этого`, `не до разговоров`.
   */
  withNext: Schema.optionalKey(Schema.Boolean),
  /**
   * What the card means and how it's built, the same for every person. In a
   * card with `meanings`, `{someone}` is the word's gloss said of someone
   * (`Someone has nowhere to go`), `{literal}` its literal reading (`,
   * literally “it's fun for someone”`, nothing for a word without one) and
   * `{others}` other words of the card (`others`).
   */
  explanation: Text.check(Schema.isMaxLength(1000)),
  examples: Schema.Array(Example).check(Schema.isMaxLength(3)),
});
export type ConstructionCard = typeof Card.Type;

const WordList = orDefault(Schema.Array(Text), []);

const VerbFormCard = Schema.Struct({
  id: Text,
  /** The headword the card shows: the word the reader clicks (`be`). */
  headword: Text,
  /**
   * Which verbs the word takes, one of three: a form with this ending (`ing`),
   * a form with none of these (English participles: not `ing`, not `s`), or
   * the verb itself after this word (`to`).
   */
  ending: Schema.optionalKey(Text),
  notEndings: Schema.optionalKey(Words),
  particle: Schema.optionalKey(Text),
  /**
   * The words that take the verb, with what they mean before it; `short`
   * are those written onto another word (`isn't`), `withSubject` onto their
   * subject (`he's`). On both the card comes after the word's own entries,
   * which say what it is short for. With `after`, only right after one of
   * these or with one between (`she is to start`, `how am I to know`), or
   * before a verb that a card of `notEndings` covers (`it is to be divided`).
   */
  word: Schema.Array(
    Schema.Struct({
      words: Words,
      short: WordList,
      withSubject: WordList,
      after: WordList,
      /** Not with one of these earlier in the clause (`if he were to go`). */
      notWith: WordList,
      gloss: Text,
    }),
  ).check(Schema.isMinLength(1)),
  /** Words that may stand between the word and the verb (`is not really sleeping`), as many as there are. */
  between: WordList,
  /** An adverb with this ending may too (`is widely used`). */
  betweenEnding: Schema.optionalKey(Text),
  /** Subjects that may stand there too, one of them (`is she sleeping`). */
  subjects: WordList,
  /**
   * Words a question can open with before the word. In a question that opens
   * so, or with the word itself, the subject may be anything of up to three
   * words (`why is the man waiting?`), and a verb's form right after the word
   * is the subject (`why is housing so expensive?`).
   */
  questionWords: WordList,
  /** Those that can be the subject themselves (`who is coming?`). */
  questionSubjects: WordList,
  /** Words right before the word after which a verb's form belongs to a noun (`there are broken windows`). */
  notAfter: WordList,
  /** Verbs whose form is spelled as the verb (`put`). */
  also: WordList,
  /** Forms of verbs that are other words here, mostly adjectives (`interesting`). */
  except: WordList,
  /** Those that are so only on a `withSubject` word (`I'm done`). */
  exceptWithSubject: WordList,
  /** Forms that before `to` and a verb are another construction (`is going to rain`). */
  notBeforeToVerb: WordList,
  /** Forms that before `to` and anything but a verb are (`is used to the cold`). */
  onlyBeforeToVerb: WordList,
});
export type VerbFormCard = typeof VerbFormCard.Type;

const PatternCard = Schema.Struct({
  /** Names the card in the file, where several show the same `headword` (`za + time`, `za + price`). Never shown. */
  id: Schema.optionalKey(Text),
  /**
   * What the card shows: the words as they stand (`ne … plus`), or the word
   * clicked (`za`). No pattern (`za + place`), which says nothing to a reader:
   * that is the `id`.
   */
  headword: Text,
  /**
   * The words, each way they are put together. Of what stands between spaces:
   *
   * - `plus`, `pas|point`: the word, or one of them, and `$ne` one of the
   *   file's `sets`. An elided word is a word (`n'`, `qu'`).
   * - `venir*`: any form of the verb.
   * - `…`: up to `MAX_GAP` words of the same clause, or none; `…!pas|$que` none
   *   of these, nor of a part of speech (`…!VERB`).
   * - `!w|NOUN`, at the end: the next word is none of these.
   * - `VERB!venir*|parler*`: any verb but these; `NOUN!NOUN:Ins` any noun but
   *   one that can be in the instrumental.
   * - `(x)`: has to stand there, but is no part of the construction.
   * - `[x]`: is part of it, but a click on it shows the word itself first: the
   *   verb of `il va pleuvoir`.
   *
   * `x` is a word, a set, a verb or a part of speech the tagger gives
   * (`context.partOfSpeech`: `VERB:Inf`, `NOUN|PRON`; without a tagger also
   * `ADJ:Sup` and `NOUN:Inf`), or `SOMEONE:Acc`: a
   * person or an animal in the accusative for sure (Polish `za [SOMEONE:Acc]`:
   * `za kolegę`, not `za drzwi`, nor `za nią`, which is instrumental too), or
   * `SOMEONE:Ins` or `SOMEONE:Gen`, in the instrumental or the genitive (`za
   * kolegą`, `za nią`; Ukrainian `спитай у мами`; `import.people`), or
   * `NOUN:Ins` or `NOUN:Gen`, a noun that can be in that case (`został
   * lekarzem`).
   * Pronouns and adverbs may stand before a verb (`il vient de se lever`).
   */
  pattern: Words,
  /**
   * The card says what is implied and the word's own meaning is right as well:
   * its own comes first (`jest trzecia` "third", then "three o'clock"; not
   * `został lekarzem` "became", where "stayed" is wrong). A preposition's card
   * comes so without it; `false` is for one that says the core meaning itself
   * (`у мене` "by someone, who has it").
   */
  coreFirst: Schema.optionalKey(Schema.Boolean),
  /** Its senses. */
  glosses: Words,
});
export type PatternCard = typeof PatternCard.Type;

const File = Schema.Struct({
  /** Words `pattern` names together (`ne = ["ne", "n'"]` for `$ne`). */
  sets: orDefault(Schema.Record(Text, Words), {}),
  /**
   * The person pronouns that fill a slot, in order (`я`, `ты`, ...); the
   * glosses follow it. The grammar file gives their forms (`я: dat` on `мне`).
   */
  persons: orDefault(Schema.Array(Text), []),
  /** Words that may stand between the slot and the words (`мне уже пора`). */
  between: orDefault(Schema.Array(Text), []),
  /** Most of them in a row. */
  maxBetween: orDefault(
    Schema.Number.check(Schema.isInt(), Schema.isGreaterThan(0)),
    1,
  ),
  card: orDefault(Schema.Array(Card), []),
  verbForm: orDefault(Schema.Array(VerbFormCard), []),
  pattern: orDefault(Schema.Array(PatternCard), []),
});
export type Constructions = typeof File.Type;

/** One thing a `pattern` asks for; a gap is `undefined`. */
export type PatternPart = {
  /** `word` is what the card underlines and opens on, `verb` what it only underlines, `around` neither. */
  readonly role: "word" | "verb" | "around";
  /** None of these, though `AnyOf` says so. */
  readonly not: AnyOf;
  /** Words that may stand before it: any but `not`, up to `MAX_GAP`; undefined when it follows at once. */
  readonly gap?: { readonly not: AnyOf };
  /** What may not follow it at once. */
  readonly notBefore?: AnyOf;
} & AnyOf;

/** What a word may be: one of the words, as keys, a form of one of the verbs, or of a tag. */
export type AnyOf = {
  readonly words: ReadonlySet<string>;
  readonly lemmas: ReadonlySet<string>;
  readonly tags: ReadonlyArray<string>;
};

/** Most words a `…` stands for. */
export const MAX_GAP = 5;

/** A `pattern` as the matcher reads it. Throws when it is not one. */
export const parsePattern = (
  pattern: string,
  sets: Readonly<Record<string, ReadonlyArray<string>>>,
): ReadonlyArray<PatternPart> => {
  const expand = (text: string): ReadonlyArray<string> =>
    text.split("|").flatMap((one) => {
      if (!one.startsWith("$")) return [one];
      const set = sets[one.slice(1)];
      if (set === undefined) throw new Error(`there is no set ${one}`);
      return set;
    });
  const isTag = (one: string) => /^\p{Lu}{3,}(?::\p{L}+)?$/u.test(one);
  const anyOf = (text: string): AnyOf => {
    if (text.includes("!") || text.split("|").includes("")) {
      throw new Error(`${pattern}: nothing is named, or ! stands twice`);
    }
    const all = expand(text);
    const isVerb = (one: string) => one.endsWith("*");
    return {
      words: new Set(
        all.filter((one) => !isTag(one) && !isVerb(one)).map(lookupKey),
      ),
      lemmas: new Set(all.filter(isVerb).map((one) => one.slice(0, -1))),
      tags: all.filter(isTag),
    };
  };
  const nothing: AnyOf = { words: new Set(), lemmas: new Set(), tags: [] };
  const parts: Array<PatternPart> = [];
  let gap: PatternPart["gap"];
  const texts = pattern.trim().split(/\s+/u);
  const end = texts.at(-1)!.startsWith("!") ? texts.pop()!.slice(1) : undefined;
  for (const text of texts) {
    if (text.startsWith("…")) {
      gap = {
        not: text.startsWith("…!") ? anyOf(text.slice(2)) : nothing,
      };
      continue;
    }
    const role = text.startsWith("(")
      ? "around"
      : text.startsWith("[")
        ? "verb"
        : "word";
    const inside = role === "word" ? text : text.slice(1, -1);
    const but = inside.indexOf("!");
    parts.push({
      role,
      ...anyOf(but < 0 ? inside : inside.slice(0, but)),
      not: but < 0 ? nothing : anyOf(inside.slice(but + 1)),
      ...(gap === undefined ? {} : { gap }),
    });
    gap = undefined;
  }
  if (!parts.some((part) => part.role === "word") || gap !== undefined) {
    throw new Error(`${pattern} needs a word, and no … at its end`);
  }
  if (end !== undefined) {
    parts.push({ ...parts.pop()!, notBefore: anyOf(end) });
  }
  return parts;
};

/** How many words `{others}` names. */
const OTHERS = 3;

export const constructionsFile = (code: string, dir = LANGUAGES_DIR) =>
  join(dir, code, "constructions.toml");

/** Every key the file's words can have, so `words` can be compared by key. */
const keys = (phrase: string) => phrase.split(/\s+/u).map(lookupKey);

/**
 * The language's construction cards, or undefined without a file. Throws when
 * the file is invalid: glosses that don't follow `persons`, a card with both
 * or neither of `glosses` and `meanings`.
 */
export const readConstructions = (
  code: string,
  dir = LANGUAGES_DIR,
): Constructions | undefined => {
  const file = constructionsFile(code, dir);
  if (!existsSync(file)) return undefined;
  const fail = (message: string): never => {
    throw new Error(`${file}: ${message}`);
  };
  let parsed: Constructions;
  try {
    parsed = Schema.decodeUnknownSync(File)(
      Bun.TOML.parse(readFileSync(file, "utf8")),
      { onExcessProperty: "error" },
    );
  } catch (cause) {
    return fail(cause instanceof Error ? cause.message : String(cause));
  }
  const persons = parsed.persons.length;
  if (parsed.card.length > 0 && persons === 0) {
    fail("the cards' slots need persons");
  }
  // As lookups find them, whatever their capitals: two alike would both answer.
  const ids = new Set<string>();
  const isNew = (id: string) => {
    const key = lookupKey(id);
    if (ids.has(key)) return false;
    ids.add(key);
    return true;
  };
  for (const { id, headword, pattern } of parsed.pattern) {
    const name = id ?? headword;
    if (!isNew(name)) fail(`pattern ${name} is listed twice`);
    for (const one of pattern) {
      try {
        parsePattern(one, parsed.sets);
      } catch (cause) {
        fail(`pattern ${name}: ${(cause as Error).message}`);
      }
    }
  }
  for (const card of parsed.verbForm) {
    if (!isNew(card.id)) fail(`card ${card.id} is listed twice`);
    const kinds = [card.ending, card.notEndings, card.particle];
    if (kinds.filter((kind) => kind !== undefined).length !== 1) {
      fail(`card ${card.id}: give one of ending, notEndings and particle`);
    }
  }
  for (const card of parsed.card) {
    if (!isNew(card.id)) fail(`card ${card.id} is listed twice`);
    if ((card.glosses === undefined) === (card.meanings === undefined)) {
      fail(`card ${card.id}: give glosses or meanings, not both`);
    }
    if (card.glosses !== undefined && card.glosses.length !== persons) {
      fail(`card ${card.id}: one gloss per person`);
    }
    if (
      card.meanings !== undefined &&
      Object.keys(card.meanings).join("\n") !== card.words.join("\n")
    ) {
      fail(`card ${card.id}: meanings must list the words, in order`);
    }
    if (card.explanation.includes("{others}") !== (card.others !== undefined)) {
      fail(
        `card ${card.id}: {others} in the explanation needs others, and others {others}`,
      );
    }
    if (
      card.others !== undefined &&
      (card.others.length < OTHERS + 1 ||
        card.others.some((word) => card.meanings?.[word] === undefined))
    ) {
      fail(
        `card ${card.id}: others must be ${OTHERS + 1} or more words of meanings`,
      );
    }
    if (card.explanation.includes("{literal}") && card.meanings === undefined) {
      fail(`card ${card.id}: {literal} in the explanation needs meanings`);
    }
  }
  return parsed;
};

/** A grammar-file line with what it says the word is (`мне`, `я: dat, prep`). */
export type PronounLine = {
  readonly lemma: string;
  readonly readings: ReadonlyArray<Reading>;
};

/** The form of a person (an index into `persons`) in a card's slot: `мне`. */
export type SlotForm = (card: ConstructionCard, person: number) => string;

/** `word` without stress marks, as the card's words are written. */
const unstressed = (word: string) =>
  word
    .normalize("NFD")
    .replace(/[\u0300\u0301]/gu, "")
    .normalize("NFC");

/**
 * The slot forms the grammar file gives: the first line that is a form of
 * the person in the slot's case, after a preposition (`before`) one tagged
 * `after-prep` where the person has one (`у него`), elsewhere one that isn't
 * (`ему`). Throws when a person has no form for a card's slot.
 */
export const pronounForms = (
  file: Constructions,
  lines: ReadonlyArray<PronounLine>,
): SlotForm => {
  const forms = new Map<string, string>();
  for (const card of file.card) {
    file.persons.forEach((person, i) => {
      const key = `${card.slot} ${card.before !== undefined} ${i}`;
      if (forms.has(key)) return;
      const fits = (line: PronounLine, after: boolean) =>
        line.readings.some(
          (r) =>
            r.of === person &&
            r.case === card.slot &&
            r.tags.includes(AFTER_PREPOSITION) === after,
        );
      const line =
        (card.before !== undefined
          ? lines.find((line) => fits(line, true))
          : undefined) ?? lines.find((line) => fits(line, false));
      if (line === undefined) {
        throw new Error(
          `card ${card.id}: the grammar file gives ${person} no ${card.slot} form`,
        );
      }
      forms.set(key, unstressed(line.lemma));
    });
  }
  return (card, person) =>
    forms.get(`${card.slot} ${card.before !== undefined} ${person}`)!;
};

/**
 * The headword of `card` for `person` (an index into `persons`), and for a
 * card with `meanings`, the matched `word`: `у тебя есть`, `ему холодно`.
 */
export const constructionLemma = (
  slotForm: SlotForm,
  card: ConstructionCard,
  person: number,
  word?: string,
): string => cardLemma(card, slotForm(card, person), word);

/** The headword of `card` with `filler` in its slot (`у брата есть`). */
export const cardLemma = (
  card: ConstructionCard,
  filler: string,
  word?: string,
): string =>
  [
    ...(card.before !== undefined ? [card.before] : []),
    filler,
    card.meanings !== undefined
      ? (word ?? card.words[0]!)
      : (card.headword ?? card.words[0]!),
  ].join(" ");

/** The words of `card` as keys, one array of words per way it's written. */
export const constructionWords = (
  card: ConstructionCard,
): ReadonlyArray<ReadonlyArray<string>> => card.words.map(keys);

/**
 * English subjects and objects per person, for `meanings`: `I'm cold` is
 * `he's cold` for the third, `it's hard for me` `it's hard for him`.
 */
const SUBJECTS = ["I", "you", "he", "she", "we", "you", "they"] as const;
const OBJECTS = ["me", "you", "him", "her", "us", "you", "them"] as const;
const THIRD = new Set([2, 3]);

/**
 * The English for `person` of a first-person gloss (`I'm cold`, `I feel
 * good`, `I don't get it`, `it's hard for me`), for a file whose persons are
 * I, you, he, she, we, you (plural), they.
 */
export const personGloss = (gloss: string, person: number): string => {
  const third = THIRD.has(person);
  return subjectGloss(
    gloss,
    SUBJECTS[person]!,
    OBJECTS[person]!,
    third,
    person === 0 ? "'m" : third ? "'s" : "'re",
  );
};

/** A first-person gloss said of someone: `Someone has nowhere to go`. */
const someoneGloss = (gloss: string): string => {
  const said = subjectGloss(gloss, "someone", "someone", true, "'s");
  return said.charAt(0).toUpperCase() + said.slice(1);
};

const subjectGloss = (
  gloss: string,
  subject: string,
  object: string,
  third: boolean,
  be: string,
): string =>
  gloss
    .replace(/\bme\b/gu, object)
    .replace(/^I'm\b/u, `${subject}${be}`)
    .replace(/^I don't\b/u, `${subject} ${third ? "doesn't" : "don't"}`)
    .replace(/^I can't\b/u, `${subject} can't`)
    .replace(/^I have\b/u, `${subject} ${third ? "has" : "have"}`)
    .replace(/^I (\w+)/u, (_, verb: string) =>
      third ? `${subject} ${verb}s` : `${subject} ${verb}`,
    );

/**
 * The gloss of `он` or `они` (`he likes`, `his … hurts`, `it's time for them
 * to`) said of a noun in the slot (`брат likes`, `брат's … hurts`).
 */
export const nounGloss = (gloss: string, noun: string): string =>
  gloss
    .replace(/\bhe's\b/gu, `${noun} is`)
    .replace(/\bthey're\b/gu, `${noun} are`)
    .replace(/\b(?:his|their)\b/gu, `${noun}'s`)
    .replace(/\b(?:he|him|they|them)\b/gu, noun);

export type ConstructionEntry = {
  readonly lemma: string;
  /** What the server finds it by, when not the lemma. */
  readonly key?: string;
  /**
   * The person's gloss, then the card's explanation with its examples: two
   * senses, which read better than one sense of both (`he doesn't care;
   * Someone doesn't care ...`).
   */
  readonly senses: ReadonlyArray<{
    readonly glosses: ReadonlyArray<string>;
    readonly examples?: ReadonlyArray<SenseExample>;
  }>;
};

const glossOf = (meaning: string | typeof Meaning.Type) =>
  typeof meaning === "string" ? meaning : meaning.gloss;

/**
 * The explanation of `card` for `word` of its `meanings`: its literal reading
 * and the card's other words filled in.
 */
const explain = (
  slotForm: SlotForm,
  card: ConstructionCard,
  word: string | undefined,
): string => {
  if (card.meanings === undefined || word === undefined) {
    return card.explanation;
  }
  const meaning = card.meanings[word]!;
  const literal =
    typeof meaning === "string" ? "" : `, literally “${meaning.literal}”`;
  const first = slotForm(card, 0);
  const others = (card.others ?? [])
    .filter((other) => other !== word)
    .slice(0, OTHERS)
    .map((other) => `${first} ${other}, ${glossOf(card.meanings![other]!)}`)
    .join("; ");
  return card.explanation
    .replaceAll("{someone}", someoneGloss(glossOf(meaning)))
    .replaceAll("{literal}", literal)
    .replaceAll("{others}", others)
    .replaceAll("….", "…");
};

/**
 * What the entry of a `verbForm` card's word is found by: `is: be-ing`,
 * the first of the words that share the gloss.
 */
export const verbFormKey = (
  card: VerbFormCard,
  words: ReadonlyArray<string>,
): string => `${words[0]!}: ${card.id}`;

/** One entry per gloss of the `verbForm` cards. */
export const verbFormEntries = (
  file: Constructions,
): ReadonlyArray<ConstructionEntry> =>
  file.verbForm.flatMap((card) =>
    card.word.map(({ words, gloss }) => ({
      lemma: card.headword,
      key: verbFormKey(card, words),
      senses: [{ glosses: [gloss] }],
    })),
  );

/** What the entry of a `pattern` card is found by. */
export const patternKey = (
  card: Pick<PatternCard, "id" | "headword">,
): string => `pattern: ${card.id ?? card.headword}`;

/** One entry per `pattern` card. */
export const patternEntries = (
  file: Constructions,
): ReadonlyArray<ConstructionEntry> =>
  file.pattern.map((card) => ({
    lemma: card.headword,
    key: patternKey(card),
    senses: card.glosses.map((gloss) => ({ glosses: [gloss] })),
  }));

/** One entry per card and person, and per word of a card with `meanings`. */
export const constructionEntries = (
  file: Constructions,
  slotForm: SlotForm,
): ReadonlyArray<ConstructionEntry> =>
  file.card.flatMap((card) =>
    file.persons.flatMap((_, person) => {
      const entry = (word: string | undefined, gloss: string) => ({
        lemma: constructionLemma(slotForm, card, person, word),
        senses: [
          { glosses: [gloss] },
          {
            glosses: [explain(slotForm, card, word)],
            ...(card.examples.length > 0 ? { examples: card.examples } : {}),
          },
        ],
      });
      return card.meanings !== undefined
        ? Object.entries(card.meanings).map(([word, meaning]) =>
            entry(word, personGloss(glossOf(meaning), person)),
          )
        : [entry(undefined, card.glosses![person]!)];
    }),
  );
