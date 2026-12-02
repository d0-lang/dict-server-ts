import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Schema } from "effect";
import { LANGUAGES_DIR } from "./language.ts";
import { lookupKey } from "./lookupKey.ts";
import type { SenseExample } from "./schema.ts";

/**
 * Construction cards, in `languages/<lang>/constructions.toml`: set patterns
 * the language builds differently from the target language (Russian `мне
 * нравится` "I like", literally "it pleases me"). A card has a slot for a person, which a pronoun in the
 * slot's case fills (`тебе нравится`, `ему нравится`), and the words around
 * it. The importer writes one entry per card and person (and per word, for
 * a card with `meanings`), with the person's gloss, the card's explanation
 * and its examples (`constructionEntries`). The server matches the pattern in
 * the sentence and shows that entry first, underlining the words it matched.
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

const Slot = Schema.Struct({
  /** The slot's pronoun per person, in `persons` order (`мне`, `тебе`, ...). */
  forms: Words,
  /** The forms after a preposition, if they differ (`у него`, not `у его`). */
  afterPreposition: Schema.optionalKey(Words),
});

const Meaning = Schema.Struct({ gloss: Text, literal: Text });

const Card = Schema.Struct({
  id: Text,
  /** CEFR level, for whoever edits the file. */
  level: Text,
  /** The slot's case, a key of `slots`. */
  slot: Text,
  /** A preposition right before the slot (`у` of `у меня есть`). */
  before: Schema.optionalKey(Text),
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
  /** The slot may also stand right after the words (`есть у тебя`). */
  slotAfter: Schema.optionalKey(Schema.Boolean),
  /** Numbers may stand between the slot and the words (`мне двадцать лет`). */
  numbers: Schema.optionalKey(Schema.Boolean),
  /** Words that, right after the match, make it something else (`нельзя не`). */
  except: Schema.optionalKey(Words),
  /**
   * A verb right after the words, other than an infinitive, makes it something
   * else: `ему хорошо ответили` is "they answered him well".
   */
  notBeforeVerb: Schema.optionalKey(Schema.Boolean),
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

const File = Schema.Struct({
  /** Who the slot's forms are, in order (`я`, `ты`, ...); the glosses follow it. */
  persons: Words,
  slots: Schema.Record(Text, Slot),
  /** Words that may stand between the slot and the words (`мне уже пора`). */
  between: Schema.Array(Text),
  /** Most of them in a row. */
  maxBetween: Schema.Number.check(Schema.isInt(), Schema.isGreaterThan(0)),
  card: Schema.Array(Card),
});
export type Constructions = typeof File.Type;

/** How many words `{others}` names. */
const OTHERS = 3;

export const constructionsFile = (code: string, dir = LANGUAGES_DIR) =>
  join(dir, code, "constructions.toml");

/** Every key the file's words can have, so `words` can be compared by key. */
const keys = (phrase: string) => phrase.split(/\s+/u).map(lookupKey);

/**
 * The language's construction cards, or undefined without a file. Throws when
 * the file is invalid: a card naming a slot the file lacks, glosses that don't
 * follow `persons`, a card with both or neither of `glosses` and `meanings`.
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
  for (const [name, slot] of Object.entries(parsed.slots)) {
    if (
      slot.forms.length !== persons ||
      (slot.afterPreposition !== undefined &&
        slot.afterPreposition.length !== persons)
    ) {
      fail(`slot ${name} needs one form per person`);
    }
  }
  const ids = new Set<string>();
  for (const card of parsed.card) {
    if (ids.has(card.id)) fail(`card ${card.id} is listed twice`);
    ids.add(card.id);
    if (parsed.slots[card.slot] === undefined) {
      fail(`card ${card.id}: no slot ${card.slot}`);
    }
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

/** The slot's form for `person` in `card`: after its preposition, if it has one. */
export const slotForms = (
  file: Constructions,
  card: ConstructionCard,
): ReadonlyArray<string> => {
  const slot = file.slots[card.slot]!;
  return card.before !== undefined && slot.afterPreposition !== undefined
    ? slot.afterPreposition
    : slot.forms;
};

/**
 * The headword of `card` for `person` (an index into `persons`), and for a
 * card with `meanings`, the matched `word`: `у тебя есть`, `ему холодно`.
 */
export const constructionLemma = (
  file: Constructions,
  card: ConstructionCard,
  person: number,
  word?: string,
): string =>
  [
    ...(card.before !== undefined ? [card.before] : []),
    slotForms(file, card)[person]!,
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

export type ConstructionEntry = {
  readonly lemma: string;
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
  file: Constructions,
  card: ConstructionCard,
  word: string | undefined,
): string => {
  if (card.meanings === undefined || word === undefined) {
    return card.explanation;
  }
  const meaning = card.meanings[word]!;
  const literal =
    typeof meaning === "string" ? "" : `, literally “${meaning.literal}”`;
  const first = slotForms(file, card)[0]!;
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

/** One entry per card and person, and per word of a card with `meanings`. */
export const constructionEntries = (
  file: Constructions,
): ReadonlyArray<ConstructionEntry> =>
  file.card.flatMap((card) =>
    file.persons.flatMap((_, person) => {
      const entry = (word: string | undefined, gloss: string) => ({
        lemma: constructionLemma(file, card, person, word),
        senses: [
          { glosses: [gloss] },
          {
            glosses: [explain(file, card, word)],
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
