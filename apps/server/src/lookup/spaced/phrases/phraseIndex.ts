import type { DictionaryDb } from "@dict/core/DictionaryDb";
import { CONSTRUCTION_SOURCE_POS } from "@dict/core/constructions";
import type { Language } from "@dict/core/language";
import { FormSource, type UdPos } from "@dict/core/schema";
import { lookupKey } from "@dict/core/lookupKey";
import { tokenize } from "../../common/tokenize.ts";

/** A multi-word form of a multi-word entry, as words. */
export type Phrase = {
  readonly tokens: ReadonlyArray<string>;
  readonly breaks: ReadonlyArray<boolean>;
  /** A hyphen joins the word to the one before it: `ce` of `est-ce que`. */
  readonly joined: ReadonlyArray<boolean>;
  /**
   * The word stands for any word of the sentence (`kāda` of `iet kāda
   * pēdās`, `context.phrasePlaceholders`). A phrase of one other word writes
   * its placeholder as itself: `kāds tur` is "some kind of", not any word
   * before `tur`.
   */
  readonly slots: ReadonlyArray<boolean>;
  readonly entryIds: ReadonlyArray<number>;
  /** Its verb may inflect and stand apart: a verb entry, or an untyped phrase with a verb. */
  readonly verb: boolean;
  /**
   * An entry is tagged as a verb. Only these follow the German bracket (the
   * rest ends the clause, the verb may come first), which untyped phrasebook
   * lines don't (`Wie heißen Sie eigentlich?`).
   */
  readonly verbEntry: boolean;
  /** Every entry is an interjection, which only means that as a clause of its own. */
  readonly interjection: boolean;
  /** Every entry is a noun, whose words may stand in any of their forms (`moyens de transports`). */
  readonly noun: boolean;
  /** Every entry is a name of an article and a capitalised word (`The Valley`, `context.nameArticles`). */
  readonly articleName: boolean;
  /** Its place in the index: each list holds its phrases in this order. */
  readonly order: number;
};

export type PhraseIndex = {
  /** Phrases by each of their words. */
  readonly byWord: ReadonlyMap<string, ReadonlyArray<Phrase>>;
  /**
   * Each phrase once, under its word with the fewest phrases (not `sich`,
   * which stands for any reflexive). A phrase matches only where all its
   * words are, so the sentence's words find every phrase that can match
   * there, without the thousands under `die` or `haben`.
   */
  readonly byRarest: ReadonlyMap<string, ReadonlyArray<Phrase>>;
};

const indexes = new WeakMap<DictionaryDb, PhraseIndex>();

/**
 * Every multi-word form of a multi-word entry (`in Kraft treten`, `vor allem`,
 * and inflected rows like `Vereinigten Staaten`), indexed by its words and by
 * its rarest word. Built once per file, on first use.
 */
export const phraseIndex = (
  db: DictionaryDb,
  language: Language,
): PhraseIndex => {
  const locale = language.code;
  const cached = indexes.get(db);
  if (cached !== undefined) return cached;
  // Wiktionary files many verb idioms as untyped phrases (`стелить соломку`,
  // `ihre Tage haben`), so a phrase with a verb's dictionary form counts as a
  // verb phrase too. Not proverbs, which are quoted, not inflected.
  const verbLemmas = new Set<string>();
  for (const { form } of db.$client
    .query<{ form: string }, []>(
      `SELECT DISTINCT f.form AS form FROM forms f JOIN entries e ON e.id = f.entry_id
       WHERE f.source = ${FormSource.Lemma} AND e.pos IN ('VERB', 'AUX')`,
    )
    .iterate()) {
    verbLemmas.add(form);
  }
  // A one-word verb's forms of several words are a reflexive's with its
  // pronoun (`me levanto` of `levantarse`, `mi alzo` of `alzarsi`).
  const rows = db.$client
    .query<
      {
        form: string;
        id: number;
        lemma: string;
        pos: UdPos;
        sourcePos: string;
      },
      []
    >(
      `SELECT f.form AS form, e.id AS id, e.lemma AS lemma, e.pos AS pos, e.source_pos AS sourcePos FROM forms f JOIN entries e ON e.id = f.entry_id
       WHERE instr(f.form, ' ') > 0
         AND (instr(e.lemma, ' ') > 0 OR (e.pos = 'VERB' AND f.source = ${FormSource.Inflection}))
         AND f.source <> ${FormSource.Abbreviation}
         -- a construction card matches its own pattern (spaced/constructions.ts)
         AND e.source_pos <> '${CONSTRUCTION_SOURCE_POS}'
       ORDER BY f.form, e.id`,
    )
    .iterate();
  const byForm = new Map<
    string,
    {
      ids: Array<number>;
      verb: boolean;
      verbEntry: boolean;
      interjection: boolean;
      noun: boolean;
      articleName: boolean;
    }
  >();
  const literal = new Set(language.context.literalPhrases.map(lookupKey));
  const articles = new Set(language.context.nameArticles.map(lookupKey));
  const isArticleName = (lemma: string): boolean => {
    const [article, name, ...more] = lemma.split(" ");
    return (
      article !== undefined &&
      name !== undefined &&
      more.length === 0 &&
      articles.has(lookupKey(article)) &&
      /^\p{Lu}/u.test(name)
    );
  };
  for (const row of rows) {
    if (literal.size > 0 && literal.has(lookupKey(row.lemma))) continue;
    const phrase = byForm.get(row.form) ?? {
      ids: [],
      verb: false,
      verbEntry: false,
      interjection: true,
      noun: true,
      articleName: true,
    };
    phrase.ids.push(row.id);
    phrase.verbEntry ||= row.pos === "VERB";
    phrase.verb ||=
      row.pos === "VERB" ||
      (row.pos === "X" &&
        row.sourcePos === "phrase" &&
        tokenize(row.form, locale).some((token) => verbLemmas.has(token.key)));
    phrase.interjection &&= row.pos === "INTJ";
    phrase.noun &&= row.pos === "NOUN";
    phrase.articleName &&= isArticleName(row.lemma);
    byForm.set(row.form, phrase);
  }
  const placeholders = new Set(
    language.context.phrasePlaceholders.map(lookupKey),
  );
  const byWord = new Map<string, Array<Phrase>>();
  const phrases: Array<Phrase> = [];
  for (const [form, { ids, ...kind }] of byForm) {
    const tokens = tokenize(form, locale);
    if (tokens.length < 2) continue;
    // A placeholder at either end may be left out: the word it stands for
    // goes anywhere in the clause (`man asinis sakāpj galvā` of `asinis
    // sakāpj galvā kādam`). In the middle it needs its word.
    const first = placeholders.has(tokens[0]!.key) ? 1 : 0;
    const last = placeholders.has(tokens.at(-1)!.key) ? 1 : 0;
    const trimmed = tokens.slice(first, tokens.length - last);
    const spellings =
      trimmed.length === tokens.length ||
      trimmed.length < 2 ||
      trimmed.every((token) => placeholders.has(token.key))
        ? [tokens]
        : [tokens, trimmed];
    const slotted =
      tokens.filter((token) => !placeholders.has(token.key)).length >= 2;
    for (const words of spellings) {
      const phrase: Phrase = {
        tokens: words.map((token) => token.key),
        breaks: words.map((token) => token.breakBefore),
        joined: words.map((token) => token.joinedBefore),
        slots: words.map((token) => slotted && placeholders.has(token.key)),
        entryIds: ids,
        ...kind,
        order: phrases.length,
      };
      phrases.push(phrase);
      for (const key of new Set(phrase.tokens)) {
        const list = byWord.get(key);
        if (list === undefined) byWord.set(key, [phrase]);
        else list.push(phrase);
      }
    }
  }
  const byRarest = new Map<string, Array<Phrase>>();
  const count = (word: string) => byWord.get(word)?.length ?? 0;
  for (const phrase of phrases) {
    const words = phrase.tokens.filter(
      (word) => word !== language.context.reflexive && !placeholders.has(word),
    );
    const rarest = (words.length > 0 ? words : phrase.tokens).reduce(
      (best, word) => (count(word) < count(best) ? word : best),
    );
    const list = byRarest.get(rarest);
    if (list === undefined) byRarest.set(rarest, [phrase]);
    else list.push(phrase);
  }
  const index = { byWord, byRarest };
  indexes.set(db, index);
  return index;
};
