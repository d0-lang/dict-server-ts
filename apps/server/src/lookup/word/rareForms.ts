import type { Language } from "@dict/core/language";
import { lookupKey } from "@dict/core/lookupKey";
import { isArchaic, type LookupResult } from "../common/entries.ts";
import { putFirst } from "../common/putFirst.ts";

/**
 * The entries of a form several verbs share, with the verb whose form is a
 * rare one (`rareForms`) after one it is an ordinary form of: German `führt`
 * opens on `führen` "to lead", not on `fahren`, whose `ihr führt` "you would
 * drive" nobody writes, though `fahren` is the commoner verb. A split word
 * keeps its order.
 */
export const rareFormsLast = (
  { rareForms }: Pick<Language, "rareForms">,
  word: string,
  own: LookupResult,
): LookupResult => {
  const { entries } = own;
  const [first] = entries;
  const key = lookupKey(word);
  if (
    rareForms === undefined ||
    first?.pos !== "VERB" ||
    own.segments !== undefined ||
    !rareForms.labels.some((label) => first.formGrammar === `=${label}`) ||
    !rareForms.endings.some((ending) => key.endsWith(ending))
  ) {
    return own;
  }
  const ordinary = entries.findIndex(
    (entry) =>
      entry.pos === "VERB" &&
      !entry.lemma.includes(" ") &&
      !isArchaic(entry) &&
      // `gelangt`: a participle of `gelangen` too.
      (entry.formGrammar === undefined || entry.formGrammar.startsWith("=or ")),
  );
  return ordinary < 0 ? own : putFirst(own, [ordinary]);
};
