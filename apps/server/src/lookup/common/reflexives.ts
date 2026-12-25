import type { Language } from "@dict/core/language";

/** `lemma`'s reflexive, spelled as the importer spells it (`alzarsi`, `quedarse`). */
export const reflexiveOf = (language: Language, lemma: string): string => {
  const particle = language.import.reflexiveParticle ?? "";
  const ending = language.import.reflexiveForms?.lemmaEndings.find(([end]) =>
    lemma.endsWith(end),
  );
  return ending === undefined
    ? lemma + particle
    : lemma.slice(0, lemma.length - ending[0].length) + ending[1];
};
