import type { Language } from "@dict/core/language";
import { lookupKey } from "@dict/core/lookupKey";
import type { WriterContext } from "./context.ts";

type SingleItems = NonNullable<Language["import"]["singleItems"]>;

/**
 * The noun for one item and the noun for many or for the material keep their
 * own forms only (`import.singleItems`): in Wiktionary's Arabic tables
 * `تُفَّاحَة` "an apple" has the forms of `تُفَّاح` "apples" and the other way
 * round, so `زجاجة` "a bottle" could open on "glass". Two nouns are such a
 * pair where one is the other with `ending`, and each has the other's
 * headword among its forms.
 *
 * The forms that start as the one item's headword does, less its last letter
 * with the ending's (`زجاجة`, `زجاجتان`, `زجاجات`), are its; the rest that
 * start as the other's are the other's. A plural made otherwise (`أوراق`)
 * stays with both, and so does a form that is a plural of the other
 * (`قردة` "monkeys", also "a female monkey").
 */
export const separateSingleItems = (
  { sqlite }: Pick<WriterContext, "sqlite">,
  { ending, before, article, plural }: SingleItems,
): number => {
  type Row = { id: number; lemma: string };
  const nouns = sqlite
    .query<Row, []>("SELECT id, lemma FROM entries WHERE pos = 'NOUN'")
    .all();
  const byLemma = new Map<string, Array<number>>();
  for (const { id, lemma } of nouns) {
    byLemma.set(lemma, [...(byLemma.get(lemma) ?? []), id]);
  }
  const formsOf = sqlite.query<
    { form: string; grammar: string | null },
    [number]
  >("SELECT form, grammar FROM forms WHERE entry_id = ?");
  const drop = sqlite.query(
    "DELETE FROM forms WHERE form = ? AND entry_id = ?",
  );
  const has = sqlite.query<{ n: number }, [string, number]>(
    "SELECT COUNT(*) AS n FROM forms WHERE form = ? AND entry_id = ?",
  );
  let pairs = 0;
  for (const one of nouns) {
    if (!one.lemma.endsWith(ending)) continue;
    const base = one.lemma.slice(0, -ending.length);
    const oneKey = lookupKey(one.lemma);
    const baseKey = lookupKey(base);
    const bare = (form: string): string =>
      form.startsWith(article) ? form.slice(article.length) : form;
    const isOne = (form: string): boolean =>
      bare(form) === oneKey ||
      before.some((letters) => bare(form).startsWith(baseKey + letters));
    const isMany = (form: string): boolean =>
      bare(form).startsWith(baseKey) && !isOne(form);
    for (const many of byLemma.get(base) ?? []) {
      if (has.get(baseKey, one.id)?.n !== 1 || has.get(oneKey, many)?.n !== 1) {
        continue;
      }
      pairs++;
      const manyForms = formsOf.all(many);
      const oneForms = formsOf.all(one.id);
      const own = new Set(oneForms.map(({ form }) => form));
      const others = new Set(manyForms.map(({ form }) => form));
      for (const { form, grammar } of manyForms) {
        if (!isOne(form) || !own.has(form)) continue;
        if (form === oneKey && grammar?.includes(plural)) continue;
        drop.run(form, many);
      }
      for (const { form } of oneForms) {
        if (isMany(form) && others.has(form)) drop.run(form, one.id);
      }
    }
  }
  return pairs;
};
