import { hiragana, isKana } from "@dict/core/kana";
import type { DictionaryDb } from "@dict/core/DictionaryDb";
import { wordPieces } from "./dictionaryWords.ts";
import { kiwiPieces } from "./kiwi.ts";
import { linderaPieces } from "./lindera.ts";
import {
  type AnalyzerSettings,
  hasPos,
  type Morpheme,
  type Piece,
} from "./morpheme.ts";

/** `surface` spelled the way `other` spells what `base` spells (`しれ`, `しれる`, `知れる` -> `知れ`). */
const respell = (
  surface: string,
  base: string,
  other: string,
): string | undefined => {
  let common = 0;
  while (
    common < base.length &&
    common < other.length &&
    base[base.length - 1 - common] === other[other.length - 1 - common]
  ) {
    common++;
  }
  const head = base.slice(0, base.length - common);
  const otherHead = other.slice(0, other.length - common);
  return head !== "" && head !== otherHead && surface.startsWith(head)
    ? otherHead + surface.slice(head.length)
    : undefined;
};

/**
 * A fused morpheme's parts, stems before the particles and endings fused
 * onto them (`baseSpellings`' `affix`): `걸` is `거` (`것`) + `ㄹ`, `했` is
 * `하` + `았`.
 */
const stemsFirst = (
  parts: ReadonlyArray<{ readonly base: string; readonly pos: string }>,
  settings: AnalyzerSettings,
): ReadonlyArray<{ readonly base: string; readonly pos: string }> => {
  const affix = (part: { readonly pos: string }) =>
    settings.baseSpellings.find((rule) => hasPos(part.pos, rule.pos))?.affix ===
    true;
  return [...parts.filter((part) => !affix(part)), ...parts.filter(affix)];
};

/**
 * `base` with the ending people use where the analyzer files the word under
 * an older one the text doesn't write (`baseEndings`): `信じ` is `信じる`,
 * which UniDic files under `信ずる`; `信ず` is that one.
 */
const usualEnding = (
  base: string,
  surface: string,
  settings: AnalyzerSettings,
): string => {
  for (const [older, usual] of Object.entries(settings.baseEndings)) {
    if (base.endsWith(older) && !surface.includes(older.slice(0, -1))) {
      return base.slice(0, -older.length) + usual;
    }
  }
  return base;
};

/** Each base form as the dictionary spells it (`baseLetters`, `baseSpellings`): `먹` (`VV`) is `먹다`, `에서` (`JKB`) is `-에서`. */
const spelledBases = (
  raw: ReadonlyArray<{ readonly base: string; readonly pos: string }>,
  settings: AnalyzerSettings,
): ReadonlyArray<string> => {
  const letters = Object.entries(settings.baseLetters);
  return [
    ...new Set(
      raw.flatMap(({ base, pos }) => {
        const written = letters.reduce(
          (text, [from, to]) => text.replaceAll(from, to),
          base,
        );
        const rule = settings.baseSpellings.find((r) => hasPos(pos, r.pos));
        return rule === undefined
          ? [written]
          : rule.spellings.map((spelling) => spelling.replace("*", written));
      }),
    ),
  ];
};

/** A backend's piece as a morpheme: its base forms as the dictionary spells them, and its spellings. */
const toMorpheme = (settings: AnalyzerSettings, token: Piece): Morpheme => {
  const raw = stemsFirst(token.parts, settings);
  const filed = spelledBases(raw, settings).map((base) =>
    usualEnding(base, token.surface, settings),
  );
  // The word meant by the kana last: the last base form is the lemma.
  const meant = isKana(token.surface)
    ? filed.flatMap((base) => settings.kanaLemmas[base] ?? [])
    : [];
  const bases = [...new Set([...filed, ...meant])];
  const respelled = raw.some(({ pos }) =>
    settings.baseSpellings.some((rule) => hasPos(pos, rule.pos)),
  );
  const { labels, cut } = token;
  // A reading keeps its script otherwise: katakana tells a loanword counter.
  const read = token.reading === undefined ? "" : hiragana(token.reading);
  const usual = usualEnding(read, token.surface, settings);
  const reading = usual === read ? token.reading : usual;
  const morpheme: Morpheme = {
    ...(reading !== undefined ? { reading } : {}),
    ...(labels !== undefined ? { labels } : {}),
    ...(respelled ? { respelled } : {}),
    ...(cut !== undefined
      ? {
          cut: [
            toMorpheme(settings, cut[0]),
            toMorpheme(settings, cut[1]),
          ] as const,
        }
      : {}),
    surface: token.surface,
    start: token.start,
    end: token.end,
    pos: token.pos,
    bases,
    spellings: [
      ...new Set([
        token.surface,
        ...bases
          .slice(1)
          .flatMap((other) => respell(token.surface, bases[0]!, other) ?? []),
      ]),
    ],
  };
  return morpheme;
};

/**
 * The morphemes the language's backend (`settings.dictionary`) reads in
 * `text`, placed from `from`: Kiwi, the dictionary's own words (`words`,
 * which reads `db`), or Lindera with the named dictionary.
 */
export const morphemeReader =
  (settings: AnalyzerSettings, db: DictionaryDb) =>
  (text: string, from: number): ReadonlyArray<Morpheme> =>
    (settings.dictionary === "kiwi"
      ? kiwiPieces(text, from)
      : settings.dictionary === "words"
        ? wordPieces(db, text, from)
        : linderaPieces(settings, text, from)
    ).map((token) => toMorpheme(settings, token));
