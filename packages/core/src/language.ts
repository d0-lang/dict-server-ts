import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Effect, Schema } from "effect";
import { Compounds } from "./language/compounds.ts";
import { Context } from "./language/context.ts";
import { doc, LetterPair, orDefault } from "./language/fields.ts";
import { FormGrammar } from "./language/formGrammar.ts";
import { Headword } from "./language/headword.ts";
import { Import } from "./language/import.ts";

/**
 * A language's settings, from `languages/<code>/language.toml`: what the
 * importer and the server do differently for it. Every key but `code`,
 * `name` and `target` may be left out; the default is what a language that
 * doesn't need the setting gets. `spec/language.schema.json` is generated
 * from this schema (`bun run spec`).
 *
 * The schema is split by section, one file each in `language/`: `import`
 * (`import.ts`), `context` (`context.ts`, its analyzer in `analyzer.ts`),
 * `compounds`, `headword`, `formGrammar`. A feature's settings are in its
 * section's file, each with its description.
 */

export { type Supplement, supplementFile } from "./language/import.ts";

export const Language = doc(
  Schema.Struct({
    code: doc(
      Schema.String,
      "wiktextract `lang_code`, and the locale for word segmentation.",
    ),
    name: doc(
      Schema.String,
      "The language's English name, as in the `#Polish` anchors of wiktextract links.",
    ),
    target: doc(
      Schema.String,
      "Target (gloss) language; always `en` for the English Wiktionary dump.",
    ),
    optionalLetters: orDefault(
      doc(
        Schema.Array(LetterPair),
        "Letters running text may write as another letter. Every form with `letter` is also indexed with `plain`, and compound stems may be written without it.",
      ),
      [],
    ),
    elision: orDefault(
      doc(
        Schema.Boolean,
        "Elided words are written onto the next word with an apostrophe (French `l'homme`, `qu'il`; Italian `dell'anno`), and segmenters keep the two as one word. A word without an entry of its own is split after its first apostrophe when both parts have entries: the word after it comes first, then the elided word, each with its segment. Words with an entry of their own stay whole (`aujourd'hui`, `d'abord`).",
      ),
      false,
    ),
    negationPrefix: Schema.optionalKey(
      doc(
        Schema.String,
        "The negation written onto words (Latvian `ne`: `nezinu` \"I don't know\", `nesanāca`; Czech and Slovak work alike). A word without an entry of its own that is this and a word with one is shown by its two parts, with a segment each: the word's entries first, then the prefix's.",
      ),
    ),
    katakanaWords: orDefault(
      doc(
        Schema.Boolean,
        "A word of two or more letters written in katakana alone, with no entry of its own, finds the entries of its hiragana spelling (Japanese `タマ`: `たま`'s `玉`, `球`, `魂`): a native word written in katakana for slang or emphasis, which the dictionary lists in kanji and hiragana only.",
      ),
      false,
    ),
    import: orDefault(Import, {}),
    context: orDefault(Context, {}),
    compounds: Schema.optionalKey(Compounds),
    headword: orDefault(Headword, {}),
    formGrammar: Schema.optionalKey(FormGrammar),
  }),
  "A language record, languages/<code>/language.toml. Every key but code, name and target may be left out.",
);
export type Language = typeof Language.Type;

export class LanguageError extends Schema.TaggedError<LanguageError>()(
  "LanguageError",
  {
    file: Schema.String,
    message: Schema.String,
  },
) {}

/** The repo's `languages/` directory: one folder per language. */
export const LANGUAGES_DIR = join(
  import.meta.dirname,
  "..",
  "..",
  "..",
  "languages",
);

export const languageFile = (code: string, dir = LANGUAGES_DIR): string =>
  join(dir, code, "language.toml");

/** Codes of the languages that have a `language.toml`, sorted. */
export const languageCodes = (dir = LANGUAGES_DIR): ReadonlyArray<string> =>
  existsSync(dir)
    ? readdirSync(dir)
        .filter((code) => existsSync(languageFile(code, dir)))
        .sort()
    : [];

const decode = Schema.decodeUnknownSync(Language);

/** Decode a language record; unknown keys are an error, so a typo can't pass unnoticed. */
export const decodeLanguage = (input: unknown): Language =>
  decode(input, { onExcessProperty: "error" });

/** Read `languages/<code>/language.toml`; throws a `LanguageError` when it is missing or invalid. */
export const readLanguage = (code: string, dir = LANGUAGES_DIR): Language => {
  const file = languageFile(code, dir);
  if (!existsSync(file)) {
    throw new LanguageError({
      file,
      message: `no language record for "${code}" (known: ${languageCodes(dir).join(", ")})`,
    });
  }
  try {
    const language = decodeLanguage(Bun.TOML.parse(readFileSync(file, "utf8")));
    if (language.code !== code) {
      throw new Error(`code is "${language.code}", expected "${code}"`);
    }
    return language;
  } catch (cause) {
    throw new LanguageError({
      file,
      message: cause instanceof Error ? cause.message : String(cause),
    });
  }
};

/** `readLanguage` as an Effect. */
export const loadLanguage = (
  code: string,
  dir = LANGUAGES_DIR,
): Effect.Effect<Language, LanguageError> =>
  Effect.try({
    try: () => readLanguage(code, dir),
    catch: (cause) =>
      cause instanceof LanguageError
        ? cause
        : new LanguageError({
            file: languageFile(code, dir),
            message: String(cause),
          }),
  });

/**
 * The source language of a pair (`ru_en` -> `ru`): its record, or every
 * default when it has none, so a server can serve a pair before anyone
 * writes its record. Throws a `LanguageError` when the record is invalid.
 */
export const readPairLanguage = (
  pair: string,
  dir = LANGUAGES_DIR,
): Language => {
  const [code = pair, target = "en"] = pair.split("_");
  return existsSync(languageFile(code, dir))
    ? readLanguage(code, dir)
    : decodeLanguage({ code, name: code, target });
};

/** `readPairLanguage` as an Effect. */
export const pairLanguage = (
  pair: string,
  dir = LANGUAGES_DIR,
): Effect.Effect<Language, LanguageError> =>
  Effect.try({
    try: () => readPairLanguage(pair, dir),
    catch: (cause) =>
      cause instanceof LanguageError
        ? cause
        : new LanguageError({ file: pair, message: String(cause) }),
  });
