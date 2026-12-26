import { GRAMMAR_SOURCE_POS } from "@dict/core/schema";
import type { FormRow } from "../common/forms.ts";
import type { Click } from "./click.ts";
import { hasPos } from "./words.ts";

/**
 * Whether the grammar-file word `lemma` is another word at `start`, by what
 * stands right before it (`grammarNotAfter`: `いけない` "must not" is 行く +
 * ない after a て form, `ついて|いけない` "can't keep up").
 */
export const otherWordAfter = (
  c: Click,
  lemma: string,
  start: number,
): boolean => {
  const rules = c.settings.grammarNotAfter.filter((rule) =>
    rule.lines.includes(lemma),
  );
  if (rules.length === 0) return false;
  const before = c.words.flat().find((m) => m.end === start);
  return (
    before !== undefined &&
    rules.some(
      (rule) =>
        hasPos(before.pos, rule.pos) &&
        (rule.surface === undefined || rule.surface.includes(before.surface)),
    )
  );
};

/**
 * Whether `row`, found over words starting at `start`, may stand there: a
 * grammar-file phrase with `grammarAfter` rules only right after a morpheme
 * of theirs (`うちに` "while" after `若い`, not `うち` "home" and `に` at the
 * start of `うちに帰る`). Any other row, or a line without rules, may.
 */
export const followsRule = (c: Click, row: FormRow, start: number): boolean => {
  if (c.infoOf(row.id).sourcePos !== GRAMMAR_SOURCE_POS) return true;
  if (otherWordAfter(c, row.lemma, start)) return false;
  const rules = c.settings.grammarAfter.filter((rule) =>
    rule.lines.includes(row.lemma),
  );
  if (rules.length === 0) return true;
  const before = c.words.flat().find((m) => m.end === start);
  return (
    before !== undefined &&
    rules.some(
      (rule) =>
        hasPos(before.pos, rule.pos) &&
        (rule.surface === undefined || rule.surface.includes(before.surface)),
    )
  );
};
