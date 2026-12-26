import type { DictionaryDb } from "@dict/core/DictionaryDb";
import type { Language } from "@dict/core/language";
import { withCuts } from "./cuts.ts";
import { kanaVerbReader } from "./kanaVerbs.ts";
import { loadKiwi } from "./kiwi.ts";
import { loadLindera } from "./lindera.ts";
import type { Analyzer, Morpheme } from "./morpheme.ts";
import { morphemeReader } from "./morphemes.ts";
import { reread } from "./reread.ts";
import { variantReader } from "./variants.ts";

/**
 * A morphological analyzer, for scripts without spaces: it cuts a sentence
 * into morphemes and gives each its part of speech and base forms
 * (`morpheme.ts`). A language names its backend in `context.analyzer`:
 * Lindera with one of its dictionaries (`lindera.ts`), Kiwi (`kiwi.ts`), or
 * `words`, no analyzer of its own but the dictionary's words
 * (`dictionaryWords.ts`), for a script whose words don't inflect. Each
 * backend is loaded once, when the server opens the language
 * (`loadAnalyzer`), and stays loaded.
 *
 * A sentence goes through these steps, each off unless the language's
 * settings turn it on:
 *
 * 1. the backend reads it (`morphemes.ts`);
 * 2. runs written otherwise are read as their variant where that reads
 *    better (`variants.ts`: `ち～っと`, `ヤベえ`);
 * 3. verb forms written in kana that the backend misreads are read as the
 *    verb (`kanaVerbs.ts`: `くんできた`);
 * 4. runs it cuts wrong wherever they stand are read in the parts the
 *    language gives (`cuts.ts`: `おかけ|して`);
 * 5. morphemes the backend takes for something else are read again
 *    (`reread.ts`);
 * 6. a stem with a longer ending fused onto it is cut after the syllable they
 *    share (`Piece.cut`: `만날|까요`).
 */

/**
 * Loads the language's analyzer now, so no lookup waits for it (every
 * request would, since lookups are synchronous). Rejects when its package
 * or model can't be loaded.
 */
export const loadAnalyzer = async (language: Language): Promise<void> => {
  const settings = language.context.analyzer;
  if (settings === undefined) return;
  if (settings.dictionary === "kiwi") await loadKiwi();
  else if (settings.dictionary !== "words") loadLindera(settings.dictionary);
};

/** By dictionary: `words` reads it, and a file is one language's. */
const analyzers = new WeakMap<DictionaryDb, Analyzer>();

/**
 * The language's analyzer, or undefined when it names none. `words` reads the
 * dictionary `db`, the language's own.
 */
export const analyzerFor = (
  language: Language,
  db: DictionaryDb,
): Analyzer | undefined => {
  const settings = language.context.analyzer;
  if (settings === undefined) return undefined;
  const cached = analyzers.get(db);
  if (cached !== undefined) return cached;
  const morphemesOf = morphemeReader(settings, db);
  const withVariants = variantReader(settings, morphemesOf);
  const withKanaVerbs = kanaVerbReader(settings, db, morphemesOf, withVariants);
  // Characters it reads only in full width (`%` as `％`), one for one, so
  // each morpheme stays where it is in the text, and is spelled as written.
  const fullWidth = new Set(settings.fullWidth);
  const widened = (text: string) =>
    text.replace(/[!-~]/gu, (c) =>
      fullWidth.has(c) ? String.fromCharCode(c.charCodeAt(0) + 0xfee0) : c,
    );
  // A run of digits the analyzer does not know (`3000` of `3000円`, where
  // it splits `5|0|0|0` of `5000円`) is a number all the same.
  const number = settings.numbers[0];
  const unknownDigits = (m: Morpheme) =>
    number !== undefined && m.pos === "UNK" && /^[0-9０-９]+$/u.test(m.surface)
      ? { ...m, pos: number }
      : m;
  const tokenize: Analyzer = (raw) => {
    const text = fullWidth.size === 0 ? raw : widened(raw);
    const morphemes = reread(
      withCuts(
        text,
        withKanaVerbs(text, withVariants(text)),
        settings.cuts,
        morphemesOf,
      ),
      settings.reread,
    )
      .flatMap((m) => m.cut ?? [m])
      .map(unknownDigits);
    if (text === raw) return morphemes;
    return morphemes.map((m) => {
      const written = raw.slice(m.start, m.end);
      return written !== m.surface && widened(written) === m.surface
        ? { ...m, surface: written }
        : m;
    });
  };
  // The same sentence is analyzed again for each word clicked in it (a
  // reader clicks several; a corpus collection sends every word), and one
  // lookup analyzes it, and the lemmas it finds, several times: the most
  // recent analyses are kept, up to `RECENT_CHARS` characters of text.
  const recent = new Map<string, ReadonlyArray<Morpheme>>();
  let chars = 0;
  const analyze: Analyzer = (text) => {
    const cached = recent.get(text);
    if (cached !== undefined) {
      recent.delete(text);
      recent.set(text, cached);
      return cached;
    }
    const morphemes = tokenize(text);
    if (text.length > RECENT_CHARS) return morphemes;
    recent.set(text, morphemes);
    chars += text.length;
    for (const oldest of recent.keys()) {
      if (chars <= RECENT_CHARS) break;
      recent.delete(oldest);
      chars -= oldest.length;
    }
    return morphemes;
  };
  analyzers.set(db, analyze);
  return analyze;
};

/**
 * How much analyzed text each language keeps. An analysis takes about 200
 * bytes of memory per character (measured on Japanese with UniDic), so
 * 64k characters stay under about 13 MB, however long the sentences: about
 * 1,300 sentences of average length, against the few a lookup needs.
 */
const RECENT_CHARS = 64_000;
