import type { DictionaryDb } from "@dict/core/DictionaryDb";
import { hiragana } from "@dict/core/kana";
import { lookupKey } from "@dict/core/lookupKey";
import type { Morpheme } from "../../common/analyzer.ts";
import { formRows } from "../../common/forms.ts";
import { hasPos, type Settings } from "./words.ts";

const NOUNS: ReadonlySet<string> = new Set(["NOUN", "PROPN"]);

/**
 * A `compoundPos` morpheme the dictionary doesn't have, cut into the nouns
 * it has, longest first, as morphemes of its part of speech: the analyzer
 * reads a compound it doesn't know as one noun (`간송미술관`, with
 * `미술관` "art museum"; `단중모리`, with `모리`). Pieces between them are
 * morphemes of their own, of `compoundPiece` letters or more, and the last piece is a
 * noun it has. Others stay as they are.
 */
export const withKnownPieces = (
  db: DictionaryDb,
  settings: Settings,
  morphemes: ReadonlyArray<Morpheme>,
): ReadonlyArray<Morpheme> => {
  if (settings.compoundPos.length === 0) return morphemes;
  const min = settings.compoundPiece;
  const rows = (text: string) => formRows(db, lookupKey(text));
  // A noun's own headword, not a form of another word (`베리` of `별`).
  const known = (text: string) =>
    rows(text).some(
      (row) => NOUNS.has(row.pos) && lookupKey(row.lemma) === lookupKey(text),
    );
  return morphemes.flatMap((m) => {
    const chars = [...m.surface];
    if (
      chars.length <= min ||
      chars.length !== m.end - m.start ||
      !hasPos(m.pos, settings.compoundPos) ||
      rows(m.surface).length > 0
    ) {
      return [m];
    }
    // The cut covering the most letters with known nouns, then the one with
    // fewest pieces.
    const best: Array<{ covered: number; pieces: number; cut: number[] }> = [
      { covered: 0, pieces: 0, cut: [] },
    ];
    for (let end = 1; end <= chars.length; end++) {
      let pick = {
        covered: best[end - 1]!.covered,
        pieces: best[end - 1]!.pieces + 1,
        cut: [...best[end - 1]!.cut, end],
      };
      for (let start = 0; start <= end - min; start++) {
        if (!known(chars.slice(start, end).join(""))) continue;
        const before = best[start]!;
        const covered = before.covered + end - start;
        if (
          covered > pick.covered ||
          (covered === pick.covered && before.pieces + 1 < pick.pieces)
        ) {
          pick = {
            covered,
            pieces: before.pieces + 1,
            cut: [...before.cut, end],
          };
        }
      }
      best.push(pick);
    }
    const { covered, cut } = best[chars.length]!;
    if (covered === 0) return [m];
    // Unknown letters next to each other are one piece.
    const knownPiece = (start: number, end: number) =>
      end - start >= min && known(chars.slice(start, end).join(""));
    const ends = cut.filter(
      (end, k) =>
        end === chars.length ||
        knownPiece(cut[k - 1] ?? 0, end) ||
        knownPiece(end, cut[k + 1]!),
    );
    // A compound ends in its head, a noun the dictionary has; what comes
    // before it may be a name (`간송`), not a letter left over: `김|연수`
    // is a person's name, `사이|클` a loanword.
    const starts = [0, ...ends.slice(0, -1)];
    if (
      !knownPiece(starts.at(-1)!, chars.length) ||
      ends.some((end, k) => end - starts[k]! < min)
    ) {
      return [m];
    }
    return ends.map((end, k): Morpheme => {
      const surface = chars.slice(ends[k - 1] ?? 0, end).join("");
      return {
        surface,
        start: m.start + (ends[k - 1] ?? 0),
        end: m.start + end,
        pos: m.pos,
        bases: [surface],
        spellings: [surface],
      };
    });
  });
};

/**
 * A `compoundVerbs` morpheme the dictionary doesn't have, by its spelling
 * or its base forms, cut into the two verbs it has: the analyzer reads a
 * compound verb it knows as one (`住み着い`, base `住み着く`), and the
 * dictionary may lack it. The second verb is the longest end of the base
 * form the dictionary has as a verb (`着く`), and the first is the stem
 * written before it, a form of a verb it has (`住み` of `住む`). Others
 * stay as they are.
 */
export const withVerbParts = (
  db: DictionaryDb,
  settings: Settings,
  morphemes: ReadonlyArray<Morpheme>,
): ReadonlyArray<Morpheme> => {
  if (settings.compoundVerbs.length === 0) return morphemes;
  const rows = (text: string) => formRows(db, lookupKey(text));
  const verbs = (text: string) =>
    rows(text).filter((row) => row.pos === "VERB");
  const readingQuery = db.$client.query<{ value: string }, [number]>(
    "SELECT value FROM pronunciations WHERE entry_id = ?1 AND kind = 'reading'",
  );
  // An entry's readings in hiragana; a lemma in kana is its own.
  const readingsOf = (id: number, lemma: string): ReadonlyArray<string> => {
    const own = readingQuery.all(id).map((row) => hiragana(row.value));
    return own.length > 0 ? own : [hiragana(lemma)];
  };
  return morphemes.flatMap((m) => {
    const base = m.bases[0];
    if (
      base === undefined ||
      m.surface.length !== m.end - m.start ||
      !hasPos(m.pos, settings.compoundVerbs) ||
      [m.surface, ...m.bases].some((form) => rows(form).length > 0)
    ) {
      return [m];
    }
    for (let k = 1; k < Math.min(base.length, m.surface.length); k++) {
      if (base.slice(0, k) !== m.surface.slice(0, k)) break;
      const second = base.slice(k);
      const first = m.surface.slice(0, k);
      // A stem may be two verbs' (`降り` of `降る` and `降りる`): the one
      // whose reading starts the compound's, but for its last letter,
      // which the stem changes, comes first (`降る` ふる, for フリツモル),
      // and gives the part its reading, as the analyzer gives a lemma's.
      const reading = m.reading === undefined ? "" : hiragana(m.reading);
      const firstRows = verbs(first).map((row) => ({
        lemma: row.lemma,
        read: readingsOf(row.id, row.lemma).find(
          (own) =>
            reading !== "" &&
            own.length > 1 &&
            reading.startsWith(own.slice(0, -1)),
        ),
      }));
      const ranked = [
        ...firstRows.filter((row) => row.read !== undefined),
        ...firstRows.filter((row) => row.read === undefined),
      ];
      const secondRows = verbs(second).filter(
        (row) => lookupKey(row.lemma) === lookupKey(second),
      );
      if (ranked.length === 0 || secondRows.length === 0) continue;
      const secondRead = secondRows
        .flatMap((row) => readingsOf(row.id, row.lemma))
        .find((own) => reading !== "" && reading.endsWith(own));
      return [
        {
          surface: first,
          start: m.start,
          end: m.start + k,
          pos: m.pos,
          bases: [...new Set(ranked.map((row) => row.lemma))],
          spellings: [first],
          ...(ranked[0]!.read !== undefined
            ? { reading: ranked[0]!.read }
            : {}),
        },
        {
          surface: m.surface.slice(k),
          start: m.start + k,
          end: m.end,
          pos: m.pos,
          bases: [second],
          spellings: [m.surface.slice(k)],
          ...(secondRead !== undefined ? { reading: secondRead } : {}),
          // The form is the last verb's (`住み|着きゃ`: 着く [ば form]).
          ...(m.labels !== undefined ? { labels: m.labels } : {}),
        },
      ];
    }
    return [m];
  });
};
