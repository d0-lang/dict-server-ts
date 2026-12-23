import { FEATURES, type Features } from "./features.ts";
import type { Language } from "./language.ts";

/**
 * The article a dictionary prints with a lemma (`headword.articles`): the
 * server puts it on headwords, and the importer writes it where a sense names
 * another word.
 */

type Articles = NonNullable<Language["headword"]["articles"]>;
type ArticlesBefore = NonNullable<Language["headword"]["articlesBefore"]>;
type Elision = NonNullable<Language["headword"]["elision"]>;

/** The settings an article is chosen by. */
export type ArticleRules = {
  readonly articles?: Articles | undefined;
  readonly articlesBefore?: ArticlesBefore | undefined;
  readonly otherArticles?: ReadonlyArray<string> | undefined;
  readonly elision?: Elision | undefined;
};

/** A lemma with its article, and whether that shows the noun's gender. */
export type WithArticle = {
  readonly text: string;
  readonly showsGender: boolean;
};

/** The settings' patterns, compiled once each. */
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
 * The article(s) a noun's lemma starts with (`der/das`, `lo/la`), and whether
 * they show its gender; undefined when it gets none. An article of another
 * gender (Spanish `el agua`) doesn't show it, and a noun of both genders keeps
 * its own there (`el/la árabe`).
 */
const articlesOf = (
  articles: Articles,
  before: ArticlesBefore,
  lemma: string,
  features: Features,
): { readonly text: string; readonly showsGender: boolean } | undefined => {
  if (features.Number?.includes("Ptan") === true) {
    return articles.Ptan === undefined
      ? undefined
      : { text: articles.Ptan, showsGender: true };
  }
  const genders = FEATURES.Gender.filter(
    (gender) =>
      features.Gender?.includes(gender) === true &&
      articles[gender as keyof Articles] !== undefined,
  );
  const found = genders.map((gender) => {
    const usual = articles[gender as keyof Articles]!;
    const other = before.find(
      (rule) => rule.gender === gender && startsWith(rule.before, lemma),
    )?.article;
    if (other === undefined) return { text: usual, showsGender: true };
    const showsGender = !Object.values(articles).includes(other);
    return !showsGender && genders.length > 1
      ? { text: usual, showsGender: true }
      : { text: other, showsGender };
  });
  return found.length === 0
    ? undefined
    : {
        text: [...new Set(found.map(({ text }) => text))].join("/"),
        showsGender: found.every(({ showsGender }) => showsGender),
      };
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

/** Every article a headword may get in front of its lemma, but the elided one. */
export const headwordArticles = ({
  articles = {},
  articlesBefore = [],
}: ArticleRules): ReadonlyArray<string> => [
  ...new Set([
    ...Object.values(articles),
    ...articlesBefore.map(({ article }) => article),
  ]),
];

/** `lemma` with the article its headword gets, if any. */
export const withArticle = (
  rules: ArticleRules,
  lemma: string,
  pos: string,
  features: Features,
): WithArticle | undefined => {
  const { articles, articlesBefore = [], otherArticles = [], elision } = rules;
  if (articles === undefined || pos !== "NOUN") return undefined;
  // A lemma may already start with one (`die Alten`, `l'art pour l'art`,
  // `un contre un`).
  if (
    [...headwordArticles(rules), ...otherArticles].some((a) =>
      lemma.startsWith(`${a} `),
    ) ||
    (elision !== undefined && lemma.startsWith(elision.article))
  ) {
    return undefined;
  }
  const article = articlesOf(articles, articlesBefore, lemma, features);
  if (article === undefined) return undefined;
  if (elision !== undefined) {
    const elided = elides(elision, lemma, features);
    if (elided === undefined) return undefined;
    if (elided) {
      return { text: `${elision.article}${lemma}`, showsGender: false };
    }
  }
  return {
    text: `${article.text} ${lemma}`,
    showsGender: article.showsGender,
  };
};
