import type { DictionaryDb } from "@dict/core/DictionaryDb";
import { lookupKey } from "@dict/core/lookupKey";
import { type FormRow, formRows, tokenInfos } from "../common/forms.ts";
import { type ContextHit, uniqueHits } from "../common/tokenize.ts";
import { type ContextRules, contextRules } from "./contextRules.ts";
import { reflexiveAgrees } from "./reflexives.ts";
import type { Sentence, Word } from "./sentence.ts";

/**
 * A word is an infinitive with `marker` inside it, after its particle
 * (`aufzuräumen`, of `aufräumen`).
 */
const markedInfinitive = ({ key, rows }: Word, marker: string): boolean => {
  const lemmas = rows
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
  /** The verb without its particle (`führen` of `fortführen`), as a key. */
  readonly base: string;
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
  const verbForm = formRows(db, verb).some(
    ({ pos }) => pos === "VERB" || pos === "AUX",
  );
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
              base: lemma.slice(particle.length),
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
 * `found`, with the verb `verb` is alone first where that is an ordinary form
 * and the first one's is not (`rareForms`): `führt` is `führen`, not what
 * `ihr` would do of `fahren`, so `führt … fort` is `fortführen`, though
 * `fortfahren` is commoner.
 */
const rareFormLast = (
  { language }: Sentence,
  verb: Word,
  found: ReadonlyArray<Separable>,
): ReadonlyArray<Separable> => {
  const [first] = found;
  if (
    !language.rareForms?.labels.some((label) => first?.grammar === `=${label}`)
  ) {
    return found;
  }
  const alone = lookupKey(verb.alone.entries[0]?.lemma ?? "");
  const isOrdinary = (one: Separable) =>
    one.base === alone && one.grammar === undefined;
  return [
    ...found.filter(isOrdinary),
    ...found.filter((one) => !isOrdinary(one)),
  ];
};

/**
 * The ending of a word if it may be a declined adjective
 * (`import.participleDeclension.endings`): a form of an adjective, or of a
 * verb's participle (`befestigten`, from `befestigt`;
 * `context.participleStemEndings`), not of its past (`standen`, from `stand`).
 */
const adjectiveEnding = (
  { db, language }: Sentence,
  { key, rows }: Word,
): string | undefined => {
  const ending = [...(language.import.participleDeclension?.endings ?? [])]
    .sort((a, b) => b.length - a.length)
    .find((e) => key.endsWith(e) && key.length > e.length + 1);
  if (ending === undefined) return undefined;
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

/**
 * A word is a noun: capitalised inside the sentence where nouns are
 * (`Musiala, Coman`), or a noun's form. Where nouns are capitalised, a
 * lowercase word must be nothing else (`freunde`, not `spielen`).
 */
const isNoun = ({ language }: Sentence, word: Word): boolean => {
  const { capitalNouns } = language.context;
  if (capitalNouns && word.capitalInside) return true;
  const isNominal = ({ pos }: FormRow) => pos === "NOUN" || pos === "PROPN";
  return (
    word.rows.some(isNominal) &&
    (!capitalNouns || !word.lowercase || word.rows.every(isNominal))
  );
};

/** A noun, or one after an article and adjectives (`die neue Jacke`), starts at `first`. */
const opensNounPhrase = (s: Sentence, first: Word): boolean => {
  if (isNoun(s, first)) return true;
  if (!first.canBe("DET")) return false;
  let word = first.after;
  for (let n = 0; word !== undefined && n <= MAX_LIST_ADJECTIVES; n++) {
    if (isNoun(s, word)) return true;
    if (adjectiveEnding(s, word) === undefined) return false;
    word = word.after;
  }
  return false;
};

const DIGITS = /^\p{Nd}+$/u;

/**
 * Only a comma between two words of a list stands before `word`, and the
 * list goes on in the clause: nouns (`lud Freunde, Nachbarn und Kollegen
 * ein`; `nahm den Hut, die Jacke ab`), pronouns (`mich, dich und ihn`),
 * adjectives with one ending (`in isolierten, befestigten Außenposten`) or
 * numbers. A pronoun after the comma that may be an article (`ihn, der krank
 * war`) starts a relative clause instead, and one followed by neither a
 * conjunction nor another comma starts a clause of its own (`rief sie, sie
 * kommt an`).
 */
const goesOnAfterComma = (s: Sentence, word: Word): boolean => {
  const before = s.words[word.index - 1];
  const { next } = word;
  if (
    before === undefined ||
    next === undefined ||
    !word.afterComma ||
    // The list goes on in the clause, or past another of its commas.
    (next.opensClause && !next.afterComma)
  ) {
    return false;
  }
  if (DIGITS.test(before.key) && DIGITS.test(word.key)) return true;
  if (isNoun(s, before) && opensNounPhrase(s, word)) return true;
  if (
    word.canBe("PRON") &&
    !word.canBe("DET") &&
    (next.afterComma || contextRules(s.language).conjunctions.has(next.key)) &&
    before.canBe("PRON")
  ) {
    return true;
  }
  const ending = adjectiveEnding(s, before);
  return ending !== undefined && adjectiveEnding(s, word) === ending;
};

/** Where clauses break for a separable verb. */
type Breaks = {
  /** A clause break stands before the word. */
  readonly at: (word: Word) => boolean;
  /** Only a comma inside a list stands before the word. */
  readonly list: (word: Word) => boolean;
};

/** Every punctuation mark breaks the clause. */
const plainBreaks = (): Breaks & { readonly stoppedAtComma: () => boolean } => {
  // A search asks `at` only where it stops.
  let comma = false;
  return {
    at: (word) => {
      if (!word.opensClause) return false;
      comma ||= word.afterComma;
      return true;
    },
    list: () => false,
    stoppedAtComma: () => comma,
  };
};

/** A list's comma (`goesOnAfterComma`) doesn't break the clause; each comma is judged when reached. */
const listBreaks = (s: Sentence): Breaks => {
  const judged = new Map<Word, boolean>();
  const list = (word: Word) => {
    if (!word.opensClause || word.index === 0) return false;
    let isList = judged.get(word);
    if (isList === undefined) {
      isList = goesOnAfterComma(s, word);
      judged.set(word, isList);
    }
    return isList;
  };
  return { at: (word) => word.opensClause && !list(word), list };
};

/**
 * Entry ids of the separable verb the clicked word belongs to, for German:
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
 * A few first parts are written apart right before the verb too, with the
 * same meaning (`context.apartParticles`: `kaputt gegangen`).
 *
 * Nothing in a language without separable verbs (`context.separableVerbs`).
 */
export const separableEntryIds = (s: Sentence): ReadonlyArray<ContextHit> =>
  s.language.context.separableVerbs ? new Search(s).hits() : [];

/** The search for the separable verbs of a sentence's clicked word. */
class Search {
  readonly #s: Sentence;
  readonly #rules: ContextRules;
  readonly #info: ReturnType<typeof tokenInfos>;
  #lists: Breaks | undefined;

  constructor(s: Sentence) {
    this.#s = s;
    this.#rules = contextRules(s.language);
    this.#info = tokenInfos(s.db);
  }

  hits(): ReadonlyArray<ContextHit> {
    return uniqueHits(
      this.#s.clicked.flatMap((i) => {
        const word = this.#s.words[i]!;
        return this.#isOwnPronoun(word)
          ? this.#aroundPronoun(word)
          : this.#around(word);
      }),
    );
  }

  /** The clicked word is the pronoun: of a verb before it in its clause, which it stands near, and the particle after it. */
  #aroundPronoun(pronoun: Word): ReadonlyArray<ContextHit> {
    for (const verb of pronoun.wordsBefore) {
      const hits = this.#around(verb).filter((hit) =>
        hit.tokens.includes(pronoun.index),
      );
      if (hits.length > 0) return hits;
    }
    return [];
  }

  /** `word` is a verb right after its first part, or that part (`context.apartParticles`: `kaputt gegangen`). */
  #apart(word: Word): ReadonlyArray<ContextHit> {
    const pairs = [
      [word.before, word],
      [word, word.after],
    ] as const;
    return pairs.flatMap(([particle, verb]) =>
      particle !== undefined &&
      verb !== undefined &&
      particle.isOneOf(this.#s.language.context.apartParticles) &&
      !verb.capitalInside
        ? this.#hitsOf(this.#separable(verb, particle), verb, particle)
        : [],
    );
  }

  /** Past the commas of a list where the clause alone has none (`listBreaks`). */
  #around(word: Word): ReadonlyArray<ContextHit> {
    const apart = this.#apart(word);
    if (apart.length > 0) return apart;
    const breaks = plainBreaks();
    const plain = [
      ...this.#asVerb(word, breaks),
      ...this.#asParticle(word, breaks),
    ];
    if (plain.length > 0 || !breaks.stoppedAtComma()) return plain;
    this.#lists ??= listBreaks(this.#s);
    return [
      // Only a word that may be a verb's form, to judge fewer commas.
      ...(word.canBe("VERB", "AUX") ? this.#asVerb(word, this.#lists) : []),
      ...this.#asParticle(word, this.#lists),
    ];
  }

  /** `word` is the verb: its particle ends the clause. */
  #asVerb(word: Word, breaks: Breaks): ReadonlyArray<ContextHit> {
    if (!this.#mayBeVerb(word, breaks)) return [];
    let pastConjunction: Word | undefined;
    for (let one = word.next; one !== undefined; one = one.next) {
      if (breaks.at(one)) return [];
      // A particle past the first conjunction or list comma may be a later verb's.
      if (breaks.list(one)) pastConjunction ??= one;
      const ends = one.endsPart(this.#rules.conjunctions);
      if (!ends && !this.#opensInfinitive(one)) continue;
      const found = this.#mayBeVerb(one, breaks)
        ? this.#separable(word, one)
        : [];
      if (found.length > 0) {
        return pastConjunction === undefined ||
          this.#nearestVerb(one, pastConjunction, breaks) === undefined
          ? this.#hitsOf(found, word, one)
          : [];
      }
      if (!ends) continue;
      // The end of the clause, or a conjunction or list comma inside it: look past it.
      if (one.next === undefined || breaks.at(one.next)) return [];
      if (!breaks.list(one.next)) pastConjunction ??= one.next.next ?? one.next;
    }
    return [];
  }

  /** `word` is the particle: the nearest verb before it that forms one with it. */
  #asParticle(word: Word, breaks: Breaks): ReadonlyArray<ContextHit> {
    if (
      !this.#mayBeVerb(word, breaks) ||
      !(word.endsPart(this.#rules.conjunctions) || this.#opensInfinitive(word))
    ) {
      return [];
    }
    const verb = this.#nearestVerb(word, this.#s.words[0]!, breaks);
    return verb === undefined
      ? []
      : this.#hitsOf(this.#separable(verb, word), verb, word);
  }

  /** The nearest word before `particle`, from `from` on, that may be a verb and forms a separable verb with it. */
  #nearestVerb(particle: Word, from: Word, breaks: Breaks): Word | undefined {
    for (let i = particle.index - 1; i >= from.index; i--) {
      const word = this.#s.words[i]!;
      if (breaks.at(word.next!)) return undefined;
      if (
        this.#mayBeVerb(word, breaks) &&
        this.#separable(word, particle).length > 0
      ) {
        return word;
      }
    }
    return undefined;
  }

  #separable(verb: Word, particle: Word): ReadonlyArray<Separable> {
    const { conjunctions, reflexive } = this.#rules;
    // Where an imperative stands.
    const opens =
      verb.before === undefined || conjunctions.has(verb.before.key);
    return rareFormLast(
      this.#s,
      verb,
      separableIds(this.#s.db, verb.key, particle.key, reflexive, opens),
    );
  }

  #hitsOf(
    found: ReadonlyArray<Separable>,
    verb: Word,
    particle: Word,
  ): ReadonlyArray<ContextHit> {
    // The reflexive pronoun between the two that agrees with its subject.
    const pronoun = this.#s.words
      .slice(verb.index + 1, particle.index)
      .find((word) => this.#isOwnPronoun(word));
    const hitOf = ({ id, reflexive, grammar }: Separable) => ({
      id,
      ...(grammar === undefined ? {} : { grammar }),
      tokens:
        reflexive && pronoun !== undefined
          ? [verb.index, pronoun.index, particle.index]
          : [verb.index, particle.index],
      ...(reflexive && pronoun === undefined ? { after: true } : {}),
    });
    // With its pronoun it is the reflexive (`stelle mich vor`: `sich
    // vorstellen`), and the plain verb says less.
    const isOwn = (one: Separable) => one.reflexive === (pronoun !== undefined);
    return [
      ...found.filter(isOwn).map(hitOf),
      ...found.filter((one) => !isOwn(one)).map(hitOf),
    ];
  }

  #isOwnPronoun(word: Word): boolean {
    return (
      this.#rules.reflexives?.has(word.key) === true &&
      reflexiveAgrees(this.#info, this.#rules, word)
    );
  }

  #mayBeVerb(word: Word, breaks: Breaks): boolean {
    return (
      (word.next === undefined || !breaks.list(word.next)) &&
      !(this.#rules.capitalNouns && (word.capitalInside || isAttributive(word)))
    );
  }

  /**
   * An infinitive with its marker follows `word` in the clause, so the
   * clause may end there (`fing an zu schreien`, `fing an aufzuräumen`).
   */
  #opensInfinitive({ after }: Word): boolean {
    const { infinitiveMarkers } = this.#s.language.context;
    if (after === undefined) return false;
    if (infinitiveMarkers.includes(after.key)) {
      const verb = after.after;
      return verb !== undefined && this.#info(verb.key).infinitive;
    }
    return infinitiveMarkers.some((marker) => markedInfinitive(after, marker));
  }
}

/**
 * Where nouns are capitalised, `word` may be an adjective between an article
 * and its noun (`die deutsche Regierung`), so no verb (`deutsche ein`, of
 * `eindeutschen`).
 */
const isAttributive = (word: Word): boolean =>
  word.after?.capitalInside === true &&
  word.canBe("ADJ") &&
  word.before?.canBe("DET") === true;
