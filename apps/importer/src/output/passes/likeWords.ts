import { lookupKey } from "@dict/core/lookupKey";
import { CaseClass, FormSource, GRAMMAR_SOURCE_POS } from "@dict/core/schema";
import { type LikeWord, sharedEnding } from "../../grammar.ts";
import type { WriterContext } from "./context.ts";

const FUTURE = "=future";
const PERSON = /\bperson\b/u;

/**
 * A form's labels in a verb of another aspect: an imperfective's present is
 * its perfective's future (`падає` "falls", `пропаде` "will disappear"), and
 * the imperfective's own future (`падатиме`) is no form of the perfective.
 * Undefined for a form the other verb hasn't.
 */
const labelsInAspect = (
  grammar: string | null,
  from: string | undefined,
  to: LikeWord["aspect"],
): string | null | undefined => {
  if (grammar === null || from === to) return grammar;
  if (from !== "Imp" || to !== "Perf") return grammar;
  const labels = grammar.split(", ");
  if (labels.includes(FUTURE)) return undefined;
  return labels.some((label) => PERSON.test(label))
    ? [...labels, FUTURE].join(", ")
    : grammar;
};

/**
 * The forms of a grammar line's word that is `like` one the dictionary has
 * (`пропа́сти` like `па́сти`, `розсмішити` like `грішити`): that word's, with
 * the line's own beginning in place of what the two don't share, and their
 * labels. Another word's form stays the other's alone.
 */
export const inflectLike = (
  { sqlite, counts, insertForm }: WriterContext,
  lines: ReadonlyArray<readonly [number, LikeWord]>,
) => {
  const lineOf = sqlite.query<{ lemma: string; pos: string }, [number]>(
    "SELECT lemma, pos FROM entries WHERE id = ?",
  );
  const models = sqlite.query<
    { id: number; features: string | null },
    [string, string]
  >(
    `SELECT e.id, e.features FROM forms f JOIN entries e ON e.id = f.entry_id
     WHERE f.form = ? AND f.source = ${FormSource.Lemma} AND e.pos = ?
       AND e.source_pos <> '${GRAMMAR_SOURCE_POS}'
     ORDER BY e.id`,
  );
  const formsOf = sqlite.query<
    { form: string; grammar: string | null },
    [number]
  >("SELECT form, grammar FROM forms WHERE entry_id = ?");
  const taken = sqlite.query<{ id: number }, [string, number]>(
    `SELECT e.id FROM forms f JOIN entries e ON e.id = f.entry_id
     WHERE f.form = ? AND e.id <> ? AND e.case_class = ${CaseClass.Lower} LIMIT 1`,
  );
  const setFeatures = sqlite.prepare(
    "UPDATE entries SET features = ? WHERE id = ?",
  );
  const setGrammar = sqlite.prepare(
    "UPDATE forms SET grammar = ?3 WHERE form = ?1 AND entry_id = ?2",
  );
  for (const [id, like] of lines) {
    const line = lineOf.get(id)!;
    const model = models
      .all(lookupKey(like.lemma), line.pos)
      .map((row) => ({ ...row, forms: formsOf.all(row.id) }))
      .find(
        ({ forms }) =>
          forms.length > 1 &&
          (like.form === undefined ||
            forms.some(({ form }) => form === lookupKey(like.form!))),
      );
    if (model === undefined) {
      counts.likeWordsUnmatched++;
      continue;
    }
    const word = lookupKey(line.lemma);
    const modelWord = lookupKey(like.lemma);
    const shared = sharedEnding(word, modelWord).length;
    const beginning = word.slice(0, -shared);
    const modelBeginning = modelWord.slice(0, -shared);
    // The model's gender, but a verb's aspect is its own.
    if (like.aspect === undefined && model.features !== null) {
      setFeatures.run(model.features, id);
    }
    const from = /\bAspect=(\w+)$/mu.exec(model.features ?? "")?.[1];
    for (const { form, grammar } of model.forms) {
      if (!form.startsWith(modelBeginning)) continue;
      const spelled = beginning + form.slice(modelBeginning.length);
      const labels = labelsInAspect(grammar, from, like.aspect);
      if (labels === undefined) continue;
      if (spelled !== word && taken.get(spelled, id) !== null) continue;
      insertForm.run(spelled, id, FormSource.Inflection);
      if (labels !== null) setGrammar.run(spelled, id, labels);
    }
    counts.likeWords++;
  }
};
