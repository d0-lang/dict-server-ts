import type { DictionaryDb } from "@dict/core/DictionaryDb";
import { lookupKey } from "@dict/core/lookupKey";
import {
  loadEntries,
  type LookupEntry,
  type LookupResult,
  type Segment,
} from "../../common/entries.ts";
import { grammarIds } from "../../common/forms.ts";
import type { Morpheme } from "../analyzer/morpheme.ts";
import type { Click } from "../click.ts";
import { INFLECTING } from "./pos.ts";

/** A word's entries as a whole, and its pieces as `segments`, each with its own entries (`splitResult`). */

/**
 * A written piece of the answer with its entries' ids. `main`: its entries
 * rank first, because it holds the click or carries the word's meaning.
 */
export type Part = {
  readonly text: string;
  readonly ids: ReadonlyArray<number>;
  readonly main?: boolean;
  /** Which word of a run over several it is of, from 0 (`Segment`'s `word`). */
  readonly wordNumber?: number;
  /** A label for these of `ids`: the piece a form ending closes (`並ぶ` in `並んで`, `て form`). */
  readonly form?: {
    readonly label: string;
    readonly ids: ReadonlyArray<number>;
  };
};

/**
 * A form the analyzer reads inside `last`, the last morpheme of `text`
 * (`formLabels`: `できゃ`, ていく [ば form]): its label on those of `ids`
 * that inflect, not a line spelled as written (`なきゃ`). A verb made from
 * another says so only at the end of a longer run (`ていけ`, ていく [can]):
 * alone its entries are told apart by `withFormLabels`.
 */
export const formRead = (
  c: Click,
  last: Morpheme | undefined,
  text: string,
  ids: ReadonlyArray<number>,
): Part["form"] => {
  const label =
    last?.labels?.[0] ??
    (last !== undefined && text !== last.surface
      ? last.derived?.label
      : undefined);
  if (label === undefined) return undefined;
  const spelled = grammarIds(c.db, lookupKey(text));
  const formed = ids.filter(
    (id) => INFLECTING.has(c.infoOf(id).pos) && !spelled.includes(id),
  );
  return formed.length > 0 ? { label, ids: formed } : undefined;
};

/** `entry` with `part`'s form label, when it is one of the ids the label is for. */
export const withForm = (
  part: Part,
  id: number,
  entry: LookupEntry,
): LookupEntry =>
  part.form?.ids.includes(id) === true
    ? { ...entry, labels: [...(entry.labels ?? []), part.form.label] }
    : entry;

/**
 * A result of entries for the whole run, then each part's: the main parts'
 * first, then the others' as written. `match` names the run the parts spell,
 * when it is more than the clicked word: on the whole run's entries, as the
 * protocol asks of the first entry. With none of those, on the entries of the
 * part shown first, all of them: entries with one headword are merged only
 * when their `match` is the same (`presentResult`). One part is the whole
 * run, and no segments (`食べて`, its form ending joined).
 */
export const splitResult = (
  db: DictionaryDb,
  whole: ReadonlyArray<LookupEntry>,
  parts: ReadonlyArray<Part>,
  match: Pick<LookupEntry, "match">,
): LookupResult => {
  const ranked = [
    ...parts.filter((part) => part.main === true),
    ...parts.filter((part) => part.main !== true),
  ];
  const from = new Map<Part, number>();
  let next = whole.length;
  for (const part of ranked) {
    from.set(part, next);
    next += part.ids.length;
  }
  const first =
    whole.length === 0 ? ranked.find((part) => part.ids.length > 0) : undefined;
  return {
    entries: [
      ...whole.map((entry) => ({ ...entry, ...match })),
      ...ranked.flatMap((part) =>
        loadEntries(db, part.ids).map((loaded, k) => {
          const entry = withForm(part, part.ids[k]!, loaded);
          return part === first ? { ...entry, ...match } : entry;
        }),
      ),
    ],
    ...(parts.length > 1
      ? {
          segments: parts.map((part): Segment => ({
            text: part.text,
            ...(part.ids.length > 0
              ? { entries: part.ids.map((_, k) => from.get(part)! + k) }
              : {}),
            ...((part.wordNumber ?? 0) > 0 ? { word: part.wordNumber! } : {}),
          })),
        }
      : {}),
  };
};
