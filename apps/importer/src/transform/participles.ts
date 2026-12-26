import type { LanguageRules } from "./languages.ts";

type Declension = {
  readonly tags: ReadonlyArray<string>;
  readonly ending: string;
  readonly endings: ReadonlyArray<string>;
};

const declined = (
  declension: Declension | undefined,
  key: string,
  tags: ReadonlyArray<string>,
): ReadonlyArray<string> => {
  if (
    declension === undefined ||
    !declension.tags.every((tag) => tags.includes(tag)) ||
    !key.endsWith(declension.ending) ||
    /\s/u.test(key)
  ) {
    return [];
  }
  const stem = key.slice(0, key.length - declension.ending.length);
  return declension.endings.map((ending) => stem + ending);
};

/**
 * The declined forms of an adjectival participle the table lists in one form
 * only (`wymagany` -> `wymaganego`, `wymaganej`; `ausgelegt` ->
 * `ausgelegte`), for a language with `participleDeclension`.
 */
export const participleForms = (
  rules: LanguageRules,
  key: string,
  tags: ReadonlyArray<string>,
): ReadonlyArray<string> => declined(rules.participleDeclension, key, tags);

/**
 * The declined forms of the noun a verb's table lists in one form only
 * (`wytrzymanie` -> `wytrzymania`), for a language with
 * `verbalNounDeclension`.
 */
export const verbalNounForms = (
  rules: LanguageRules,
  key: string,
  tags: ReadonlyArray<string>,
): ReadonlyArray<string> => declined(rules.verbalNounDeclension, key, tags);
