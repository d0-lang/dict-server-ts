import type { DictionaryDb } from "@dict/core/DictionaryDb";
import { hiragana } from "@dict/core/kana";
import { lookupKey } from "@dict/core/lookupKey";
import { formRows } from "../../common/forms.ts";
import { type AnalyzerSettings, hasPos, type Morpheme } from "./morpheme.ts";

/** The longest kana stem `kanaVerbs` reads, in letters (`うかが` of `うかがって`). */
const MAX_KANA_STEM = 4;

/**
 * The dictionary's verbs of `kanaVerbs`' class written in kanji, by their
 * reading in hiragana (`くむ`: `組む`, `汲む`), in the dictionary's order:
 * built the first time a reading is asked for.
 */
const kanaVerbIndex = (
  db: DictionaryDb,
  settings: AnalyzerSettings,
): ((reading: string) => ReadonlyArray<string>) => {
  let index: Map<string, Array<string>> | undefined;
  return (reading) => {
    const feature = settings.kanaVerbs?.feature;
    if (feature === undefined) return [];
    if (index === undefined) {
      // Built whole before it is kept, so a failed read is tried again.
      const built = new Map<string, Array<string>>();
      const rows = db.$client
        .query<{ lemma: string; reading: string; features: string }, []>(
          `SELECT e.lemma AS lemma, p.value AS reading, e.features AS features
           FROM entries e JOIN pronunciations p ON p.entry_id = e.id AND p.kind = 'reading'
           WHERE e.pos = 'VERB' AND e.features IS NOT NULL ORDER BY e.id`,
        )
        .all();
      for (const row of rows) {
        const kana = hiragana(row.reading);
        // Written with kanji, its okurigana ending as its reading does.
        if (
          !row.features.split("|").includes(feature) ||
          !/\p{Script=Han}/u.test(row.lemma) ||
          row.lemma.at(-1) !== kana.at(-1)
        ) {
          continue;
        }
        const lemmas = built.get(kana) ?? [];
        if (!lemmas.includes(row.lemma)) lemmas.push(row.lemma);
        built.set(kana, lemmas);
      }
      index = built;
    }
    return index.get(reading) ?? [];
  };
};

/**
 * The step that reads verb forms written in kana that the analyzer misreads
 * (`kanaVerbs`): `morphemesOf` reads a text with the backend, `withVariants`
 * as the analyzer does before this step.
 */
export const kanaVerbReader = (
  settings: AnalyzerSettings,
  db: DictionaryDb,
  morphemesOf: (text: string, from: number) => ReadonlyArray<Morpheme>,
  withVariants: (text: string) => ReadonlyArray<Morpheme>,
) => {
  const verbsRead = kanaVerbIndex(db, settings);
  /**
   * `morphemes` of `text` with each verb form written in kana that they
   * misread (`kanaVerbs`) read as the verb: from where its stem starts, as
   * the text reads with the stem in kanji (`くんできた` as `組んできた`).
   */
  const withKanaVerbs = (
    text: string,
    morphemes: ReadonlyArray<Morpheme>,
  ): ReadonlyArray<Morpheme> => {
    const rule = settings.kanaVerbs;
    if (rule === undefined) return morphemes;
    let out = morphemes;
    for (const form of rule.forms) {
      const stemEnd = form.written.length - 1;
      for (
        let at = text.indexOf(form.written);
        at >= 0;
        at = text.indexOf(form.written, at + 1)
      ) {
        // The letter before the particle ends the form (`ん` of `んで`).
        const end = at + stemEnd;
        const read = out.findIndex((m) => m.end === end);
        if (
          read >= 0 &&
          hasPos(out[read]!.pos, rule.read) &&
          out[read + 1]?.surface === form.written.slice(stemEnd)
        ) {
          continue;
        }
        const better = rereadVerb(text, out, at, form, rule, verbsRead);
        if (better !== undefined) out = better;
      }
    }
    return out;
  };
  /**
   * The verbs `stem` and one of `endings` spell (`か`: `かう`, `かつ`,
   * `かる`), each by its spellings in kanji, the most likely first: the
   * dictionary has no word counts. The readings come in the order the
   * dictionary lists the form as written under them, as the plain lookup
   * shows them (`かって`: `かう` before `かる`; `しんで`: `しぬ` before
   * `しむ`), then those the analyzer reads in kana by itself as a verb
   * (`しぬ`; `しむ` alone is none), then the others. Of one reading, the lemma the analyzer gives it
   * in kana by itself comes first (`くむ` is `汲む`, before `組む`), then the
   * dictionary's order (`かえる`: `帰る` before `返る`).
   */
  const candidates = (
    stem: string,
    written: string,
    endings: ReadonlyArray<string>,
    verbs: (reading: string) => ReadonlyArray<string>,
  ): ReadonlyArray<{ readonly kana: string; readonly lemma: string }> => {
    const listed = formRows(db, lookupKey(stem + written)).map(
      (row) => row.lemma,
    );
    const rank = (lemma: string) => {
      const i = listed.indexOf(lemma);
      return i < 0 ? listed.length : i;
    };
    const readings = endings
      .map((ending) => {
        const kana = stem + ending;
        const lemmas = [...verbs(kana)].sort((a, b) => rank(a) - rank(b));
        const alone = morphemesOf(kana, 0);
        const read =
          alone.length === 1 && alone[0]!.bases[0] === kana
            ? alone[0]!.bases.find((base) => lemmas.includes(base))
            : undefined;
        return {
          kana,
          lemmas:
            read === undefined
              ? lemmas
              : [read, ...lemmas.filter((lemma) => lemma !== read)],
          first: Math.min(listed.length, ...lemmas.map(rank)),
          read: read === undefined ? 1 : 0,
        };
      })
      .sort((a, b) => a.first - b.first || a.read - b.read);
    return readings.flatMap(({ kana, lemmas }) =>
      lemmas.map((lemma) => ({ kana, lemma })),
    );
  };
  /**
   * `out` read again from the start of the kana stem before `at`: the
   * longest stem first (`かえ` of `かえって`), each verb its reading makes
   * (`candidates`), the first the analyzer then reads as the verb, the
   * particle and `then`.
   */
  const rereadVerb = (
    text: string,
    out: ReadonlyArray<Morpheme>,
    at: number,
    form: { readonly written: string; readonly bases: ReadonlyArray<string> },
    rule: NonNullable<AnalyzerSettings["kanaVerbs"]>,
    verbs: (reading: string) => ReadonlyArray<string>,
  ): ReadonlyArray<Morpheme> | undefined => {
    const stemEnd = form.written.length - 1;
    const end = at + stemEnd;
    const particle = form.written.slice(stemEnd);
    for (let start = Math.max(0, at - MAX_KANA_STEM); start < at; start++) {
      const stem = text.slice(start, at);
      // A stem of kana that the analysis starts a morpheme with.
      if (!/^\p{Script=Hiragana}+$/u.test(stem)) continue;
      if (!out.some((m) => m.start === start)) continue;
      if (out.some((m) => m.start < start && m.end > start)) continue;
      // A stem read as a word that stays (`な` before the quoting `って`), or
      // one word over the form up to where the letters end (a reading in
      // brackets: `海程（かいてい）`).
      const first = out.find((m) => m.start === start)!;
      if (hasPos(first.pos, rule.keep)) continue;
      if (first.end > end && !/\p{L}/u.test(text[first.end] ?? "")) continue;
      for (const { kana, lemma } of candidates(
        stem,
        form.written,
        form.bases,
        verbs,
      )) {
        const written = lemma.slice(0, -1) + form.written.slice(0, stemEnd);
        const shift = written.length - (end - start);
        const again = withVariants(
          text.slice(0, start) + written + text.slice(end),
        );
        const i = again.findIndex((m) => m.start === start);
        const verb = again[i];
        if (
          verb === undefined ||
          verb.end !== start + written.length ||
          !hasPos(verb.pos, rule.verb) ||
          again[i + 1]?.surface !== particle ||
          !hasPos(again[i + 2]?.pos ?? "", rule.then)
        ) {
          continue;
        }
        const surface = text.slice(start, end);
        return [
          ...out.filter((m) => m.end <= start),
          {
            ...verb,
            surface,
            end,
            bases: [...new Set([kana, lemma, ...verb.bases])],
            spellings: [...new Set([surface, ...verb.spellings])],
          },
          ...again.slice(i + 1).map((m) => ({
            ...m,
            start: m.start - shift,
            end: m.end - shift,
          })),
        ];
      }
    }
    return undefined;
  };
  return withKanaVerbs;
};
