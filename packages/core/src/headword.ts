import { FEATURES, type Features } from "./features.ts";
import type { Language } from "./language.ts";

/**
 * The article a dictionary prints with a lemma (`headword.articles`): the
 * server puts it on headwords, and the importer writes it where a sense names
 * another word.
 */

type Articles = NonNullable<Language["headword"]["articles"]>;
type Elision = NonNullable<Language["headword"]["elision"]>;

/** The settings an article is chosen by. */
export type ArticleRules = {
  readonly articles?: Articles | undefined;
  readonly otherArticles?: ReadonlyArray<string> | undefined;
  readonly elision?: Elision | undefined;
};

/** A lemma with its article, and whether that shows the noun's gender. */
export type WithArticle = {
  readonly text: string;
  readonly showsGender: boolean;
};

/** The article(s) a noun's lemma starts with (`der/das`), or undefined. */
const articlesOf = (
  articles: Articles,
  features: Features,
): string | undefined => {
  if (features.Number?.includes("Ptan") === true) return articles.Ptan;
  const genders = FEATURES.Gender.flatMap((gender) => {
    const article = articles[gender as keyof Articles];
    return features.Gender?.includes(gender) === true && article !== undefined
      ? [article]
      : [];
  });
  return genders.length > 0 ? [...new Set(genders)].join("/") : undefined;
};

/** `Elision` patterns, compiled once each. */
const patterns = new Map<string, RegExp>();

const startsWith = (pattern: string, lemma: string): boolean => {
  let compiled = patterns.get(pattern);
  if (compiled === undefined) {
    compiled = new RegExp(`^(?:${pattern})`, "iu");
    patterns.set(pattern, compiled);
  }
  return compiled.test(lemma.normalize("NFC"));
};

/**
 * Whether the article elides before `lemma`; undefined when nothing tells. A
 * word marked both ways (French `haricot`) keeps the whole article.
 */
const elides = (
  elision: Elision,
  lemma: string,
  features: Features,
): boolean | undefined => {
  if (features.Elision?.includes("NoElision") === true) return false;
  // Only where the spelling doesn't tell: a phrase may be marked for a later
  // word (`trouble du déficit de l'attention avec ou sans hyperactivité`).
  if (elision.unsure !== undefined && startsWith(elision.unsure, lemma)) {
    return features.Elision?.includes("Elides") === true ? true : undefined;
  }
  return startsWith(elision.before, lemma);
};

/** `lemma` with the article its headword gets, if any. */
export const withArticle = (
  { articles, otherArticles = [], elision }: ArticleRules,
  lemma: string,
  pos: string,
  features: Features,
): WithArticle | undefined => {
  if (articles === undefined || pos !== "NOUN") return undefined;
  // A lemma may already start with one (`die Alten`, `l'art pour l'art`,
  // `un contre un`).
  if (
    [...Object.values(articles), ...otherArticles].some((a) =>
      lemma.startsWith(`${a} `),
    ) ||
    (elision !== undefined && lemma.startsWith(elision.article))
  ) {
    return undefined;
  }
  const article = articlesOf(articles, features);
  if (article === undefined) return undefined;
  if (elision !== undefined) {
    const elided = elides(elision, lemma, features);
    if (elided === undefined) return undefined;
    if (elided) {
      return { text: `${elision.article}${lemma}`, showsGender: false };
    }
  }
  return { text: `${article} ${lemma}`, showsGender: true };
};
