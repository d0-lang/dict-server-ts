import { grammarIds } from "../../common/forms.ts";
import type { Morpheme } from "../analyzer/morpheme.ts";
import type { Click } from "../click.ts";
import { hasPos, type Word } from "../words.ts";
import { INFLECTING } from "./pos.ts";
import type { Part } from "./part.ts";

/** The form ending `m` is (`formEndings`: the て of `食べて`, the に of `確かに`). */
export const formEndingOf = (c: Click, m: Morpheme) =>
  c.settings.formEndings.find(
    (ending) =>
      hasPos(m.pos, ending.pos) &&
      (ending.surface === undefined || ending.surface.includes(m.surface)),
  );

/**
 * The parts with each form ending moved onto the part before it, which it
 * closes (`並ん|で` is `並んで`): that part's entries get the ending's label,
 * and the ending's own line follows them. The parts after it, up to the next
 * form ending, are one part (`い|ます` is `います`), holding each one's
 * entries (`ている`, `ます`).
 */
export const withFormEndings = (
  c: Click,
  w: Word,
  head: number,
  parts: ReadonlyArray<Part & { readonly from: number; readonly to: number }>,
  shown: ReadonlySet<number>,
): ReadonlyArray<Part> => {
  const endingOf = (m: Morpheme) => formEndingOf(c, m);
  const out: Array<Part> = [];
  /** Whether the last part takes in the parts after it: what follows a form ending. */
  let open = false;
  let opensNext = false;
  for (const part of parts) {
    const first = w[part.from]!;
    const ending = part.from > head ? endingOf(first) : undefined;
    const before = out.at(-1);
    if (ending !== undefined && before !== undefined) {
      // The ending's own line: an ending's line spelled as it is written
      // (`に` "makes an adverb", not its base form `だ` "is"), else its base
      // form's (`で` is `て`).
      const spelled = grammarIds(c.db, first.surface).filter(
        (id) => c.infoOf(id).pos === "X",
      );
      const own = (
        spelled.length > 0
          ? spelled
          : first.bases.flatMap((base) => grammarIds(c.db, base))
      ).filter((id) => !shown.has(id) && !before.ids.includes(id));
      out[out.length - 1] = {
        ...before,
        text: before.text + first.surface,
        ids: [...new Set([...before.ids, ...own])],
        // Only what inflects has the form (not `見` the noun in `見て`).
        form: {
          label: ending.label,
          ids: before.ids.filter((id) => INFLECTING.has(c.infoOf(id).pos)),
        },
      };
      open = false;
      opensNext = part.to - part.from === 1;
      if (!opensNext) {
        out.push({
          text: part.text.slice(first.surface.length),
          ids: part.ids,
          // A form read inside it stays (`で|くりゃ`: てくる [ば form]).
          ...(part.form !== undefined ? { form: part.form } : {}),
        });
        open = true;
      }
      continue;
    }
    if (open) {
      const last = out.at(-1)!;
      out[out.length - 1] = {
        ...last,
        text: last.text + part.text,
        ids: [...new Set([...last.ids, ...part.ids])],
      };
      continue;
    }
    out.push({
      text: part.text,
      ids: part.ids,
      ...(part.main === true ? { main: true } : {}),
      ...(part.form !== undefined ? { form: part.form } : {}),
    });
    if (opensNext) {
      open = true;
      opensNext = false;
    }
  }
  return out;
};
