import type { LookupResult } from "../common/entries.ts";
import { clickedIs, type Sentence } from "./sentence.ts";

/**
 * The word's own entries without the label of a command where the clause says
 * that the speaker does it (`context.speaker`): in speech German drops the
 * ending of `ich habe`, `ich finde`, and what is left is spelled as the
 * command: `ich hab Zeit`, `das find ich gut`. Before the verb `ich` is
 * anywhere in its clause, after it only right next to it.
 */
export const withoutCommandOfSpeaker = (
  s: Sentence,
  own: LookupResult,
): LookupResult => {
  const { speaker } = s.language.context;
  if (speaker === undefined || own.segments !== undefined) return own;
  const isCommand = ({ formGrammar }: LookupResult["entries"][number]) =>
    formGrammar === `=${speaker.command}`;
  if (
    !own.entries.some(isCommand) ||
    !clickedIs(
      s,
      ({ after, wordsBefore }) =>
        after?.isOneOf(speaker.words) === true ||
        wordsBefore.some((word) => word.isOneOf(speaker.words)),
    )
  ) {
    return own;
  }
  s.because?.("the speaker does it, so it is no command");
  return {
    ...own,
    entries: own.entries.map((entry) => {
      if (!isCommand(entry)) return entry;
      const { formGrammar: _command, ...rest } = entry;
      return rest;
    }),
  };
};
