import { Context, Effect, Layer } from "effect";
import { AppConfig, DATA_DIR } from "../config.ts";
import { compoundRules } from "./word/compounds/split.ts";
import { warmTagger } from "./spaced/partOfSpeech.ts";
import { hyphenAffixes } from "./spaced/hyphenWords.ts";
import { phraseIndex } from "./spaced/phrases/phraseIndex.ts";
import { openDictionary, type DictionaryDb } from "@dict/core/DictionaryDb";
import { pairLanguage, type Language } from "@dict/core/language";
import { preparedOf } from "./spaced/constructions.ts";
import { lookupWord } from "./lookup.ts";
import { warmCompounds } from "./word/compounds/stems.ts";
import type { LabelExplanation } from "@dict/core/labels";
import type { LookupBody } from "../domain/schemas.ts";
import { pairLabels } from "./labels.ts";
import { analyzerFor, loadAnalyzer } from "./analyzed/analyzer/analyzer.ts";
import { spellingsByLemma } from "./scripts.ts";

/** The dictionary files of the language pairs this server lists. */
export class Dictionaries extends Context.Service<
  Dictionaries,
  {
    /**
     * `context` is the sentence around `word`, when the client sent one, and
     * `at` which copy of `word` in it was clicked.
     */
    readonly lookup: (
      pair: string,
      word: string,
      context?: string,
      at?: number,
    ) => LookupBody;
    /** What the pair's labels mean (`/v1/get-labels`); undefined for a pair it doesn't serve. */
    readonly labels: (
      pair: string,
    ) => Readonly<Record<string, LabelExplanation>> | undefined;
  }
>()("server/dictionary/Dictionaries") {
  /**
   * Opens `<dir>/<pair>.sqlite` for each listed pair, with the source
   * language's record (`languages/<lang>/language.toml`, defaults when there
   * is none); a missing file or an invalid record is fatal.
   * What lookups read from the whole file (the phrase index and the like) is
   * built here, so that no reader waits for it on the first click.
   * So are the label explanations, and an invalid labels file is fatal too.
   * The language's analyzer loads here as well, and one that can't is fatal.
   */
  static readonly layer = (dir = DATA_DIR) =>
    Layer.effect(
      Dictionaries,
      Effect.gen(function* () {
        const { languages, context, explain } = yield* AppConfig;
        const files = new Map<
          string,
          {
            readonly db: DictionaryDb;
            readonly language: Language;
            readonly labels: Readonly<Record<string, LabelExplanation>>;
          }
        >();
        for (const pair of languages) {
          const db = yield* openDictionary(`${dir}/${pair}.sqlite`);
          const language = yield* pairLanguage(pair);
          yield* Effect.tryPromise({
            try: () => loadAnalyzer(language),
            catch: (cause) =>
              new Error(`analyzer of ${pair}: ${String(cause)}`, { cause }),
          });
          analyzerFor(language, db);
          if (language.headword.otherSpellings) spellingsByLemma(db);
          if (context) {
            phraseIndex(db, language);
            yield* Effect.try({
              try: () => warmTagger(language),
              catch: (cause) =>
                new Error(`tagger of ${pair}: ${String(cause)}`, { cause }),
            });
            if (language.context.hyphenWords) hyphenAffixes(db);
            yield* Effect.try({
              try: () => preparedOf(db, language),
              catch: (cause) =>
                new Error(`construction cards of ${pair}: ${String(cause)}`, {
                  cause,
                }),
            });
          }
          const rules = compoundRules(language);
          if (rules !== undefined) warmCompounds(db, rules);
          const labels = yield* Effect.try({
            try: () => pairLabels(db, language),
            catch: (cause) =>
              new Error(`labels of ${pair}: ${String(cause)}`, { cause }),
          });
          files.set(pair, { db, language, labels });
          // Building the indexes leaves garbage that Bun doesn't collect
          // while startup runs on: with every pair it held up to 3 GB
          // before listening, against about 1 GB after.
          Bun.gc(true);
        }
        return Dictionaries.of({
          lookup: (pair, word, sentence, at) => {
            const file = files.get(pair);
            if (file === undefined) return { entries: [] };
            const { db, language } = file;
            if (!explain) return lookupWord(db, language, word, sentence, at);
            const reasons: Array<string> = [];
            const found = lookupWord(db, language, word, sentence, at, (why) =>
              reasons.push(why),
            );
            if (reasons.length > 0) {
              console.log(
                [`${word} in "${sentence}"`, ...reasons].join("\n  "),
              );
            }
            return found;
          },
          labels: (pair) => files.get(pair)?.labels,
        });
      }),
    ).pipe(Layer.orDie);
}
