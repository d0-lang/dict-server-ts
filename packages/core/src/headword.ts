import { FEATURES, type Features } from "./features.ts";
import type { Language } from "./language.ts";

/**
 * The article a dictionary prints with a lemma (`headword.articles`): the
 * server puts it on headwords, and the importer writes it where a sense names
 * another word.
 */

type Articles = NonNullable<Language["headword"]["articles"]>;

/** The article(s) a noun's lemma starts with (`der/das`), or undefined. */
const articlesOf = (
  articles: Articles,
  features: Features,
): string | undefined => {
  if (
    features.Number?.includes("Ptan") === true &&
    articles.Ptan !== undefined
  ) {
    return articles.Ptan;
  }
  const genders = FEATURES.Gender.flatMap((gender) => {
    const article = articles[gender as keyof Articles];
    return features.Gender?.includes(gender) === true && article !== undefined
      ? [article]
      : [];
  });
  return genders.length > 0 ? [...new Set(genders)].join("/") : undefined;
};

/** The article the headword of `lemma` gets, if any. */
export const headwordArticle = (
  articles: Articles | undefined,
  lemma: string,
  pos: string,
  features: Features,
): string | undefined => {
  if (articles === undefined || pos !== "NOUN") return undefined;
  // A lemma may already start with one (`die Alten`, `der wahre Jakob`).
  return Object.values(articles).some((a) => lemma.startsWith(`${a} `))
    ? undefined
    : articlesOf(articles, features);
};
