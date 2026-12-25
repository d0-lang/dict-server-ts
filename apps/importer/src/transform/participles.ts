import type { LanguageRules } from "./languages.ts";

/**
 * The declined forms of an adjectival participle the table lists in one form
 * only (`wymagany` -> `wymaganego`, `wymaganej`; `ausgelegt` ->
 * `ausgelegte`), for a language with `participleDeclension`.
 */
export const participleForms = (
  rules: LanguageRules,
  key: string,
  tags: ReadonlyArray<string>,
): ReadonlyArray<string> => {
  const declension = rules.participleDeclension;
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
