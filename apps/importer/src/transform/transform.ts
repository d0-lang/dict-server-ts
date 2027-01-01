import { compoundModifier } from "./compounds.ts";
import { cleanWord, lookupKey } from "@dict/core/lookupKey";
import { marksOf } from "@dict/core/marks";
import type { WiktextractEntry } from "../source/wiktextract.ts";
import { entryMaker } from "./entry.ts";
import { readForms } from "./forms.ts";
import type { LanguageRules } from "./languages.ts";
import { isLetterName, LETTER_NAME_POS, lineOf, withAdded } from "./lemma.ts";
import { dedupeLinks } from "./links.ts";
import { lineReading, pickPronunciations } from "./readings.ts";
import { pronounForms } from "./reflexive.ts";
import { noSkips, sortSenses } from "./senses.ts";
import { spelledWords } from "./spelled.ts";
import type { MarkedReading } from "./formGrammar.ts";
import type {
  FormOfLink,
  ImportEntry,
  Line,
  TransformResult,
} from "./types.ts";

/**
 * Nothing from this line but, for a soft redirect, its targets: a page about
 * a space (French has one for the narrow no-break space) has no word to look
 * up, and a line the language skips (a kana's `syllable`, a letter's
 * `character` line) none to show.
 */
const noEntry = (raw: WiktextractEntry): TransformResult => {
  const lemma = cleanWord(raw.word);
  return {
    entry: undefined,
    formOf: [],
    parentGlosses: [],
    skippedSenses: noSkips(),
    droppedForms: 0,
    ...(raw.pos === "soft-redirect" && lemma !== ""
      ? {
          redirect: {
            form: lookupKey(lemma),
            targets: (raw.redirects ?? []).map(cleanWord),
          },
        }
      : {}),
  };
};

/** How the line's own word is said, as its headword line writes it. */
const lemmaMarks = ({
  lemmaKey,
  shownLemma,
}: Line): ReadonlyArray<MarkedReading> => {
  const marks = marksOf(shownLemma);
  return marks === undefined ? [] : [{ form: lemmaKey, marks }];
};

/**
 * One wiktextract line (already known to be `rules.code`) as the entries it
 * makes, in steps:
 *
 * 1. its word (`lemma.ts`) and reading (`readings.ts`);
 * 2. each sense where it belongs (`senses.ts`): the entry's own, a
 *    reflexive's, out of use, historical, a later variety's, a link;
 * 3. its forms, and what each is in the grammar (`forms.ts`);
 * 4. a reflexive's forms with its pronoun (`reflexive.ts`);
 * 5. the entries, built from those (`entry.ts`), and the words spelled from
 *    the word (`spelled.ts`);
 * 6. for a language that compounds words, the compound's modifier from its
 *    etymology (`compounds.ts`).
 *
 * A line with no sense of its own makes no entry: its table belongs to the
 * word it points at.
 */
export const transformEntry = (
  rules: LanguageRules,
  raw: WiktextractEntry,
  /** Sounds earlier lines of the same page gave (`readingSounds`). */
  earlierSounds: ReadonlySet<string> = new Set(),
  /** The reading an earlier line of this etymology got (`readingSounds`). */
  etymologyReading?: string,
): TransformResult => {
  const result = transformWord(rules, raw, earlierSounds, etymologyReading);
  const modifier =
    rules.wordCompounds === true ? compoundModifier(raw) : undefined;
  return modifier === undefined ? result : { ...result, modifier };
};

const transformWord = (
  rules: LanguageRules,
  raw: WiktextractEntry,
  earlierSounds: ReadonlySet<string>,
  etymologyReading: string | undefined,
): TransformResult => {
  if (
    raw.pos === "soft-redirect" ||
    cleanWord(raw.word) === "" ||
    rules.skippedPos?.includes(raw.pos)
  ) {
    return noEntry(raw);
  }
  const line = lineOf(rules, raw);
  const { lemma, lemmaKey, added } = line;
  const sorted = sortSenses(rules, line);
  const reading = lineReading(rules, raw, earlierSounds, etymologyReading);
  const read = readForms(rules, line, reading);
  const makeEntry = entryMaker(
    rules,
    line,
    reading,
    read,
    pronounForms(rules, line, sorted, read),
  );
  const { senses, laterSenses, historicalSenses, derived } = sorted;
  const formOf = [...sorted.formOf, ...read.alternatives];
  const common = {
    parentGlosses: [...sorted.parentGlosses],
    skippedSenses: sorted.skippedSenses,
    droppedForms: read.dropped,
  };

  const reflexiveEntries = [...sorted.reflexive].flatMap(([particle, own]) =>
    own.senses.groups.size > 0
      ? [makeEntry(own.senses.senses(), own.derived, particle)]
      : [],
  );
  const withReflexive = reflexiveEntries.length > 0 ? { reflexiveEntries } : {};
  // A language that skips letter names skips them in every entry it keeps,
  // an out-of-use or historical one too (`makeEntry` labels them).
  const keptPos = (entry: ImportEntry) =>
    !(
      entry.sourcePos === LETTER_NAME_POS &&
      rules.skippedPos?.includes(LETTER_NAME_POS) === true
    );
  const outOfUseEntries = [...sorted.outOfUse]
    .flatMap(([particle, old]): ReadonlyArray<ImportEntry> =>
      old.senses.groups.size === 0
        ? []
        : [
            {
              ...makeEntry(old.senses.senses(), [], particle),
              ...(old.obsolete ? {} : { archaicOnly: true as const }),
            },
          ],
    )
    .filter(keptPos);
  const historicalEntry =
    historicalSenses.groups.size > 0
      ? makeEntry(historicalSenses.senses(), [])
      : undefined;
  const withOutOfUse = outOfUseEntries.length > 0 ? { outOfUseEntries } : {};

  if (
    senses.groups.size === 0 &&
    laterSenses.groups.size === 0 &&
    reflexiveEntries.length === 0
  ) {
    // No entry here, so this word's table belongs to the word it points at.
    const targets = new Map(dedupeLinks(formOf).map((l) => [l.lemma, l]));
    // A form is what the word is, and what the table says of it: Russian
    // `предлагается` is `passive` and `3rd person` of `предлагать`.
    const withTable = (link: FormOfLink, form: string): FormOfLink => {
      const readings = [
        ...read.tagged.flatMap((one) =>
          one.form === form ? [one.reading] : [],
        ),
        ...(link.reading === undefined ? [] : [link.reading]),
      ];
      return readings.length === 0
        ? { ...link, form }
        : { ...link, form, reading: [...new Set(readings)].join(", ") };
    };
    const tableLinks = read.forms.flatMap((form) =>
      [...targets.values()]
        .filter((link) => link.lemma !== form)
        .map((link) => withTable(link, form)),
    );
    const sounds = pickPronunciations(
      rules,
      raw.word,
      raw.sounds ?? [],
      withAdded(reading, added),
      line.shownLemma,
    );
    return {
      entry: undefined,
      ...(sounds.length > 0
        ? {
            formOfSounds: {
              form: lemmaKey,
              lemma: line.shownLemma,
              targets: [...targets.keys()],
              pos: line.pos,
              pronunciations: sounds,
            },
          }
        : {}),
      ...(historicalEntry !== undefined && keptPos(historicalEntry)
        ? { historicalEntry }
        : {}),
      ...withOutOfUse,
      ...(rules.markedForms === true
        ? {
            linkMarks: {
              sourcePos: raw.pos,
              marked: [...lemmaMarks(line), ...read.marked],
            },
          }
        : {}),
      formOf: dedupeLinks([
        ...formOf.map((link) =>
          link.form === lemmaKey ? withTable(link, lemmaKey) : link,
        ),
        ...tableLinks,
      ]),
      ...common,
      // A page of no meaning that points elsewhere, as a soft redirect does,
      // though its line has a part of speech (Chinese `说`, a `character`
      // line pointing at `說`). Only in a language written in two scripts:
      // Japanese has such lines too (`いみ` -> `意味`, but also `39` ->
      // `未来`), not yet checked.
      ...((raw.redirects ?? []).length > 0 &&
      (rules.otherScriptTags ?? []).length > 0
        ? {
            redirect: {
              form: lemmaKey,
              targets: (raw.redirects ?? []).map(cleanWord),
            },
          }
        : {}),
    };
  }

  // A noun that only names its letter (`letter-name`, as `makeEntry` tells
  // by its first kept sense), for a language that skips them.
  if (
    rules.skippedPos?.includes(LETTER_NAME_POS) === true &&
    isLetterName(
      lemma,
      senses.groups.size > 0 ? senses.senses() : laterSenses.senses(),
    )
  ) {
    return noEntry(raw);
  }

  const spelled =
    senses.groups.size > 0
      ? spelledWords(rules, line, read.features, makeEntry)
      : { suffixReflexive: undefined, derivedWords: [] };
  return {
    ...(spelled.derivedWords.length > 0
      ? { derivedWords: spelled.derivedWords }
      : {}),
    entry:
      senses.groups.size > 0
        ? makeEntry([...senses.senses(), ...laterSenses.senses()], derived)
        : undefined,
    ...(spelled.suffixReflexive !== undefined
      ? { suffixReflexive: spelled.suffixReflexive }
      : {}),
    ...(senses.groups.size === 0 && laterSenses.groups.size > 0
      ? { laterEntry: makeEntry(laterSenses.senses(), derived) }
      : {}),
    ...withReflexive,
    ...withOutOfUse,
    formOf: dedupeLinks(formOf),
    ...common,
  };
};
