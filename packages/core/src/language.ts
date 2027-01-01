import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Effect, Schema } from "effect";
import { Attached } from "./language/attached.ts";
import { Compounds } from "./language/compounds.ts";
import { Context } from "./language/context.ts";
import { parseWordPattern } from "./wordRules.ts";
import { doc, LetterPair, orDefault, strings } from "./language/fields.ts";
import { FormGrammar } from "./language/formGrammar.ts";
import { Headword } from "./language/headword.ts";
import { Import } from "./language/import.ts";
import { Pair } from "./language/pairs.ts";
import { VerbPrefix } from "./language/verbPrefix.ts";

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
export type { Affix, Attached } from "./language/attached.ts";
export { type Pair, PAIR_SOURCES, pairSourceFile } from "./language/pairs.ts";
export type { VerbPrefix } from "./language/verbPrefix.ts";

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
      "Target (gloss) language of the record's own pair; always `en` for the English Wiktionary dump. `pairs` adds others.",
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
    enclitics: orDefault(
      doc(
        strings,
        "Words written onto the end of another with an apostrophe (English `'s`, `'ll`: `the dog's tail`, `John'll come`), which segmenters keep with it as one word. A word that ends in one, with no entry of its own but a noun's or a name's (`dog's`, short for a vulgar phrase), is split when both parts have entries: the word's come first, then the enclitic's, then the whole's own, with a segment for each part. Other words with an entry of their own stay whole (`it's`, `let's`).",
      ),
      [],
    ),
    attachedPronouns: Schema.optionalKey(
      doc(
        Schema.Struct({
          words: doc(
            strings,
            "The pronouns, as written onto the verb (Spanish `me`, `lo`; Italian `mi`, `me`, `glie`).",
          ),
          hostLabels: doc(
            strings,
            "The labels (`formGrammar.tagged`) of the verb forms that take one: a command, a gerund. The infinitive always does. A form with any other label carries none (`hablase` is a past, not `habla` + `se`).",
          ),
          reflexive: orDefault(
            doc(
              Schema.Record(Schema.String, strings),
              'The pronouns that may be the verb\'s own, of its subject, each with the labels of the forms where it is nothing else (`*` for all): Spanish `{ se = ["*"], te = ["command"], me = [] }`. The reflexive verb comes first in those (`quédate` is `quedarse`), last where the pronoun may be another\'s (`verme`), and not at all in other commands (`dime`). Labels that say who (`1st person`) are of the verb before it in the sentence: the reflexive comes first where it is done by the same person (`voy a sentarme`).',
            ),
            {},
          ),
          restored: orDefault(
            doc(
              Schema.Array(Schema.Tuple([Schema.String, Schema.String])),
              'How the verb form ends on its own, as [ending before the pronoun, whole ending]: Italian `["r", "re"]` (`usarlo`, `usare`). An acute accent the pronoun brought (`dándole`) is dropped by itself.',
            ),
            [],
          ),
        }),
        "Object pronouns written onto the end of a verb (Spanish `verlo`, `dámelo`; Italian `usarlo`, `dimmi`). Such a word, with no other entry of its own, is split: the verb's entries first, then each pronoun's, with a segment for each part.",
      ),
    ),
    negationPrefix: Schema.optionalKey(
      doc(
        Schema.String,
        "The negation written onto words (Latvian `ne`: `nezinu` \"I don't know\", `nesanāca`; Czech and Slovak work alike). A word without an entry of its own that is this and a word with one is shown by its two parts, with a segment each: the word's entries first, then the prefix's.",
      ),
    ),
    verbPrefix: Schema.optionalKey(VerbPrefix),
    attached: Schema.optionalKey(Attached),
    declinedEndings: orDefault(
      doc(
        Schema.Array(
          Schema.Struct({
            features: doc(
              Schema.Record(Schema.String, Schema.String),
              'The features an entry must have to be found so (`{ Participle = "PastPass" }`), as in `packages/core/src/features.ts`.',
            ),
            lemma: doc(
              Schema.String,
              "The ending of such an entry's lemma, which takes the place of the word's (`ts`: `runātajā` is `runāts`).",
            ),
            lemmaShifts: orDefault(
              doc(
                Schema.Array(Schema.Tuple([Schema.String, Schema.String])),
                "[end, replacement] pairs: a stem ending in `end` is also tried with `replacement` before `lemma`, the first that fits (Latvian `palikušo` is `palicis`, k turning c before -is).",
              ),
              [],
            ),
            endings: doc(
              strings,
              "The endings of the word's declined forms, which the dictionary doesn't store (`ta`, `tajā`, `tie`).",
            ),
          }),
        ),
        "Words that decline like adjectives, whose dictionary form alone is stored (Latvian participles: 23 forms each, for every verb). A word without an entry of its own that ends in one of a rule's `endings` finds the entries spelled with the rule's `lemma` in their place that have its `features`: `runātajā` is the participle `runāts`, `palikušo` is `palicis`. A word that has an entry of its own keeps it (`sēta` the fence is not `sēts`).",
      ),
      [],
    ),
    untypedEndings: orDefault(
      doc(
        Schema.Array(
          Schema.Struct({
            lemma: doc(
              Schema.String,
              "The ending of the word's dictionary form, which takes the place of the clicked word's (`s`: `reģistrēti` is `reģistrēts`).",
            ),
            endings: doc(
              strings,
              "The endings of its declined forms (`a`, `am`, `iem`).",
            ),
            unlessStemEnding: orDefault(
              doc(
                strings,
                "Ends of the stem that keep the rule from fitting: a Latvian word in a vowel and -s (`lielis`, `pensionēties`) doesn't decline so.",
              ),
              [],
            ),
          }),
        ),
        "How words the dictionary gives no part of speech decline, which it therefore mostly has no forms of (Tēzaurs: 41,000 in -s and -š, terms and participles used as adjectives). A word nothing else finds, not even in its sentence, that ends in one of a rule's `endings` answers as such a word spelled with the rule's `lemma` in its place: `droniem` is `drons`, `traucēti` is `traucēts` and its verb `traucēt`. A word capitalised inside a sentence is a name and finds none (`Japānā` is not `japāns`).",
      ),
      [],
    ),
    misspellings: orDefault(
      doc(
        Schema.Array(
          Schema.Struct({
            written: doc(Schema.String, "The letters as the text has them."),
            meant: doc(
              Schema.String,
              "The letters they stand for; empty for none.",
            ),
            atEnd: orDefault(
              doc(Schema.Boolean, "Only at the end of the word."),
              false,
            ),
            atStart: orDefault(
              doc(
                Schema.Boolean,
                "Only at the start of the word, before at least two letters.",
              ),
              false,
            ),
          }),
        ),
        "Letters people often write in place of others, by mistake or as the word's other spelling. A word nothing else finds, not even in its sentence, answers as the word with one of these put right, the first that finds one (Arabic `إنتظر` is `انتظر`, `المكتبه` is `المكتبة`; Ukrainian `утратив` is `втратив`, `прогулялась` is `прогулялася`), unless its capital says it is a name. A word whose entries are all archaic opens on that word too (German `mußte` on `musste`).",
      ),
      [],
    ),
    usualWords: orDefault(
      doc(
        Schema.Record(Schema.String, Schema.String),
        'Forms several words share that are nearly always one of them, each with that word as it is spelled in the dictionary (stress marks may be left out), and its part of speech where another entry is spelled so (Ukrainian `жила` is `жити`, not `жила` "vein"; `жаль` is `жаль VERB`). It comes first, whatever the counts say. A rule of `context.wordRule` still decides after it. Not for a form whose readings are both common: that takes such a rule.',
      ),
      {},
    ),
    rareForms: Schema.optionalKey(
      doc(
        Schema.Struct({
          labels: doc(
            Schema.Array(Schema.String),
            "Labels of a verb's form (`cond`).",
          ),
          endings: doc(
            Schema.Array(Schema.String),
            "What the rare ones of them end in.",
          ),
        }),
        'Forms of a verb that are rarely written, so that another verb with the form as an ordinary one goes first, whatever the counts say: German `führt` is `führen` "to lead", not what `ihr` would do of `fahren`.',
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
    pairs: orDefault(
      doc(
        Schema.Record(Schema.String, Pair),
        "Dictionaries of the language in other target languages, by the target's code (`[pairs.lv]` is `lv_lv`); under the record's own `target`, settings of its own pair (`[pairs.en]` of English).",
      ),
      {},
    ),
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

/** Decode a language record; unknown keys are an error, so a typo can't pass unnoticed, and so is a pattern nobody can read. */
export const decodeLanguage = (input: unknown): Language => {
  const language = decode(input, { onExcessProperty: "error" });
  const { sets, wordRule } = language.context;
  for (const { when } of wordRule) {
    for (const pattern of when) parseWordPattern(pattern, sets);
  }
  return language;
};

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

/** The settings of a pair that `pairs` doesn't list: the record's own. */
const OWN_PAIR: Pair = Schema.decodeUnknownSync(Pair)({});

/**
 * The settings of the pair a language was read for (`readPairLanguage`):
 * its `pairs` entry, or the record's own pair's.
 */
export const pairSettings = (language: Language): Pair =>
  language.pairs[language.target] ?? OWN_PAIR;

/**
 * The glosses the importer writes in English (`Pair.glosses`): each
 * `derivedWords` rule's, and "reflexive of" with `reflexiveSuffix`.
 */
export const englishGlosses = (language: Language): ReadonlyArray<string> => [
  ...new Set([
    ...language.import.derivedWords.map((rule) => rule.gloss),
    ...(language.import.reflexiveSuffix === undefined ? [] : ["reflexive of"]),
  ]),
];

/**
 * The source language of a pair (`ru_en` -> `ru`): its record, with the
 * pair's target, or every default when it has none, so a server can serve a
 * pair before anyone writes its record. A target other than the record's
 * own must be one of its `pairs`, which gives the importer's glosses in it.
 * Throws a `LanguageError` when the record is invalid or has no such pair.
 */
export const readPairLanguage = (
  pair: string,
  dir = LANGUAGES_DIR,
): Language => {
  const [code = pair, asked] = pair.split("_");
  if (!existsSync(languageFile(code, dir))) {
    return decodeLanguage({ code, name: code, target: asked ?? "en" });
  }
  const language = readLanguage(code, dir);
  const target = asked ?? language.target;
  if (target === language.target) return language;
  const settings = language.pairs[target];
  if (settings === undefined) {
    throw new LanguageError({
      file: languageFile(code, dir),
      message: `no pair ${pair}: target is "${language.target}", and pairs has ${Object.keys(language.pairs).join(", ") || "none"}`,
    });
  }
  const missing = englishGlosses(language).filter(
    (gloss) => settings.glosses[gloss] === undefined,
  );
  if (target !== "en" && missing.length > 0) {
    throw new LanguageError({
      file: languageFile(code, dir),
      message: `pairs.${target}.glosses has no text for ${missing.map((gloss) => `"${gloss}"`).join(", ")}`,
    });
  }
  return {
    ...language,
    target,
    headword: {
      ...language.headword,
      labelSpellings: {
        ...language.headword.labelSpellings,
        ...settings.labelSpellings,
      },
    },
  };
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
