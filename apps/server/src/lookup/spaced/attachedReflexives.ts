import { parseReadings } from "@dict/core/formGrammar";
import { joinedLabels } from "@dict/core/labels";
import { lookupKey } from "@dict/core/lookupKey";
import type { LookupResult } from "../common/entries.ts";
import { formRows } from "../common/forms.ts";
import { clickedPieces, isBreak, taggedPieces } from "./partOfSpeech.ts";
import type { Sentence } from "./sentence.ts";

/**
 * A verb with a pronoun written onto it that the sentence says is its own
 * subject's: the reflexive comes first (`voy a sentarme`: `sentarse`). That is
 * so where the verb before it is done by the same person
 * (`attachedPronouns.reflexive`: `voy` is "I", `me` too), or has the same
 * pronoun before it (`me gusta sentarme`). Without that `verme` is mostly "to
 * see me" (`¿quieres verme?`).
 */
export const orderAttachedReflexive = (
  s: Sentence,
  own: LookupResult,
): LookupResult => {
  const settings = s.language.attachedPronouns;
  const particle = s.language.import.reflexiveParticle;
  const [host, pronoun] = own.segments ?? [];
  if (
    settings === undefined ||
    particle === undefined ||
    host?.entries === undefined ||
    pronoun === undefined
  ) {
    return own;
  }
  const key = lookupKey(pronoun.text);
  const persons = settings.reflexive[key];
  const isReflexive = (i: number) => own.entries[i]!.lemma.endsWith(particle);
  const reflexives = host.entries.filter(isReflexive);
  if (persons === undefined || reflexives.length === 0) return own;
  const pieces = taggedPieces(s);
  if (pieces === undefined) return own;
  const [at] = clickedPieces(s, pieces, lookupKey(s.word));
  if (at === undefined) return own;

  // The verb before it that says who does it, in the same clause.
  const whoLabels = joinedLabels(s.language);
  const whoOf = (i: number): ReadonlyArray<string> =>
    /^(?:VERB|AUX)/u.test(pieces[i]!.tag)
      ? formRows(s.db, pieces[i]!.key)
          .flatMap((row) => parseReadings(row.grammar, new Set()))
          .flatMap(({ label }) =>
            label !== undefined &&
            whoLabels.some((all) =>
              label.split("/").every((one) => all.has(one)),
            )
              ? [label]
              : [],
          )
      : [];
  let verb = at - 1;
  while (verb >= 0 && !isBreak(pieces[verb]!) && whoOf(verb).length === 0) {
    verb--;
  }
  if (verb < 0 || isBreak(pieces[verb]!)) return own;
  const agrees =
    pieces[verb - 1]?.key === key ||
    whoOf(verb).some((label) => persons.includes(label));
  if (!agrees) return own;

  const order = [...reflexives, ...host.entries.filter((i) => !isReflexive(i))];
  const entries = [...own.entries];
  host.entries.forEach((position, k) => {
    entries[position] = own.entries[order[k]!]!;
  });
  return { ...own, entries };
};
