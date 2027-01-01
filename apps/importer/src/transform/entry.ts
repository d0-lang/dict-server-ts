import { lookupKey } from "@dict/core/lookupKey";
import type { LineForms } from "./forms.ts";
import { degreeOnlyForms, isPerson } from "./forms.ts";
import type { LanguageRules } from "./languages.ts";
import {
  isLetterName,
  LETTER_NAME_POS,
  toEtymology,
  withAdded,
} from "./lemma.ts";
import { principalPartsOf } from "./principalParts.ts";
import { pickPronunciations } from "./readings.ts";
import { type PronounForms, reflexiveLemma } from "./reflexive.ts";
import { isVerbalNounForm } from "./rules.ts";
import type { DerivedSense, ImportEntry, ImportSense, Line } from "./types.ts";

/** Builds an entry of the line from some of its senses; with `particle`, the reflexive's. */
export type MakeEntry = (
  entrySenses: ReadonlyArray<ImportSense>,
  derivedSenses: ReadonlyArray<DerivedSense>,
  particle?: string,
) => ImportEntry;

/**
 * How the line's entries are built: each with the line's lemma, forms,
 * pronunciations and grammar, and the senses it is given. A reflexive
 * entry (`particle`) has the reflexive's lemma and forms with its pronoun,
 * and is found by the verb's forms, the verb itself included.
 */
export const entryMaker =
  (
    rules: LanguageRules,
    line: Line,
    reading: string | undefined,
    read: LineForms,
    pronoun: PronounForms,
  ): MakeEntry =>
  (entrySenses, derivedSenses, particle) => {
    const { raw, lemma, lemmaKey, added, shownLemma } = line;
    const { verbForms, pronounForms, pageForms, noElision } = pronoun;
    const { participles, formReadings, tagged, features, scriptForms } = read;
    const principalParts = principalPartsOf(
      rules,
      line.pos,
      shownLemma,
      features,
      raw.forms ?? [],
    );
    return {
      lemma:
        particle === undefined
          ? shownLemma
          : reflexiveLemma(rules, particle, shownLemma, noElision),
      page: raw.page_url ?? lemma,
      pos: line.pos,
      sourcePos: isLetterName(lemma, entrySenses) ? LETTER_NAME_POS : raw.pos,
      etymology: toEtymology(raw.etymology_number),
      senses: entrySenses,
      pronunciations: pickPronunciations(
        rules,
        raw.word,
        raw.sounds ?? [],
        withAdded(reading, added),
        shownLemma,
      ),
      // A reflexive entry is found by the verb's forms, the verb itself included.
      forms:
        particle === undefined
          ? verbForms
          : [...new Set([lemmaKey, ...verbForms])],
      ...(particle !== undefined && pronounForms.length > 0
        ? { reflexiveForms: pronounForms }
        : particle === undefined && pageForms.length > 0
          ? { reflexiveForms: pageForms }
          : {}),
      derived: derivedSenses,
      verbalNouns: (raw.forms ?? [])
        .filter(isVerbalNounForm)
        .map((form) => lookupKey(form.form)),
      degreeForms: degreeOnlyForms(raw.forms ?? []),
      ...(participles.length > 0 ? { participleForms: participles } : {}),
      // A reflexive verb's forms are the verb's, and so are their tenses
      // (`lubiła` is past of `lubić się` too); cases belong to the bare verb.
      ...(particle === undefined && formReadings.length > 0
        ? { formReadings }
        : particle !== undefined && tagged.length > 0
          ? { formReadings: tagged }
          : {}),
      ...(particle === undefined && read.marked.length > 0
        ? { marked: read.marked }
        : {}),
      ...(features !== undefined ? { features } : {}),
      ...(isPerson(rules, raw, line.pos) ? { person: true as const } : {}),
      // A reflexive's with a word of its own are the verb's: `bać się (boję, boisz)`.
      ...(principalParts !== undefined ? { principalParts } : {}),
      ...(particle !== undefined ? { reflexiveOf: shownLemma } : {}),
      ...(added !== "" ? { bareLemma: lemma } : {}),
      ...(scriptForms.length > 0 ? { scriptForms } : {}),
      ...(line.pos === "VERB" &&
      (raw.forms ?? []).some((form) => form.tags?.includes("present"))
        ? { conjugates: true as const }
        : {}),
    };
  };
