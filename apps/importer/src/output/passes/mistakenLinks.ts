import { FormSource } from "@dict/core/schema";
import type { WriterContext } from "./context.ts";

/** How many of a word's forms a mistaken page gives another word: its own, and the one its table adds (`fatiguée`, `fatiguées`). */
const STRAY_FORMS = 2;

/** A link as `dropMistakenLinks` is told of it. */
export const linkKey = (form: string, lemma: string): string =>
  `${form}\u0000${lemma}`;

const firstLetter = (word: string): string | undefined =>
  word.normalize("NFD")[0];

const sharedStart = (a: string, b: string): number => {
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return i;
};

/**
 * Drops links a page gives by mistake, copied from another word's page:
 * Wiktionary's `fatiguée` is "feminine singular of parlé", so `fatiguée`
 * opened on `parler` "to speak". Such a link is told by analogy: `fatiguée` is
 * also a form of `fatigué`, and what makes it one (`+ e`) makes `parlée` of
 * `parlé`, a form `parlé` has already. Kept all the same:
 * - a link to a word with the same first letter (`feras` of `faire`), as
 *   homographs and spellings are many there, and mistakes few;
 * - a form the word's own table lists;
 * - a prefix written or left out (`gedachte` of `denken` and of `gedenken`);
 * - a page that says "alternative form of" (`altOf`, by `linkKey`: Polish
 *   `harnasić` of `bić się`), and the forms of one spelling naming another
 *   (`afflouera` of `renflouer`);
 * - a word more of whose forms name the other (Spanish `vete`, `andate` of
 *   `ir`): a mistake is one page's.
 * Returns how many links were dropped.
 */
export const dropMistakenLinks = (
  { sqlite }: WriterContext,
  altOf: ReadonlySet<string>,
): number => {
  // Dropped again below, so the passes after this one read the links in the
  // order they always did.
  sqlite.run("CREATE INDEX form_of_pending_lemma ON form_of_pending(lemma)");
  /** The words a form is of, by a table or a page. */
  const wordsOf = sqlite.query<{ lemma: string; pos: string }, [string]>(
    `SELECT l.form AS lemma, e.source_pos AS pos
     FROM forms f
     JOIN forms l ON l.entry_id = f.entry_id AND l.source = ${FormSource.Lemma}
     JOIN entries e ON e.id = f.entry_id
     WHERE f.form = ?1 AND f.source = ${FormSource.Inflection}
     UNION
     SELECT lemma, source_pos FROM form_of_pending
     WHERE form = ?1 AND marked = 0`,
  );
  const inTable = sqlite.query<{ found: number }, [string, string]>(
    `SELECT 1 AS found FROM forms f
     JOIN forms l ON l.entry_id = f.entry_id AND l.source = ${FormSource.Lemma}
     WHERE f.form = ? AND l.form = ?`,
  );
  const isLinked = sqlite.query<{ found: number }, [string, string]>(
    "SELECT 1 AS found FROM form_of_pending WHERE form = ? AND lemma = ?",
  );
  /** How many forms of a word pages give to another. */
  const formsNaming = sqlite.query<{ n: number }, [string, string]>(
    `SELECT count(DISTINCT p.form) AS n FROM form_of_pending p
     WHERE p.lemma = ?2 AND p.form IN (
       SELECT f.form FROM forms l JOIN forms f ON f.entry_id = l.entry_id
       WHERE l.form = ?1 AND l.source = ${FormSource.Lemma}
       UNION
       SELECT form FROM form_of_pending WHERE lemma = ?1 AND marked = 0
     )`,
  );

  /** `word` has the form, and by the same endings `lemma` has one of its own. */
  const isAnalogous = (
    word: string,
    form: string,
    lemma: string,
    pos: string,
  ): boolean => {
    const stem = sharedStart(word, form);
    const ending = word.slice(stem);
    if (stem < 2 || !lemma.endsWith(ending)) return false;
    const own = lemma.slice(0, lemma.length - ending.length) + form.slice(stem);
    return (
      own !== lemma &&
      !own.endsWith(form) &&
      !form.endsWith(own) &&
      wordsOf
        .all(own)
        .some((other) => other.lemma === lemma && other.pos === pos)
    );
  };
  const isMistaken = (form: string, lemma: string, pos: string): boolean =>
    firstLetter(form) !== firstLetter(lemma) &&
    !altOf.has(linkKey(form, lemma)) &&
    inTable.get(form, lemma) === null &&
    [...new Set(wordsOf.all(form).map((other) => other.lemma))].some(
      (word) =>
        word !== lemma &&
        word !== form &&
        isAnalogous(word, form, lemma, pos) &&
        isLinked.get(word, lemma) === null &&
        isLinked.get(lemma, word) === null &&
        formsNaming.get(word, lemma)!.n <= STRAY_FORMS,
    );

  // All are found before any is dropped, so the order of the links changes
  // nothing.
  const mistaken = sqlite
    .query<{ form: string; lemma: string; pos: string }, []>(
      `SELECT form, lemma, source_pos AS pos FROM form_of_pending
       WHERE pointer = 0 AND marked = 0`,
    )
    .all()
    .filter(({ form, lemma, pos }) => isMistaken(form, lemma, pos));
  const drop = sqlite.prepare(
    "DELETE FROM form_of_pending WHERE form = ? AND lemma = ? AND source_pos = ?",
  );
  sqlite.transaction(() => {
    for (const { form, lemma, pos } of mistaken) drop.run(form, lemma, pos);
  })();
  sqlite.run("DROP INDEX form_of_pending_lemma");
  return mistaken.length;
};
