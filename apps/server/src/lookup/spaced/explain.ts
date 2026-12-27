import type { LookupEntry, LookupResult } from "../common/entries.ts";
import type { Sentence } from "./sentence.ts";

/**
 * What the sentence made of the clicked word, in words, for whoever works on
 * the rules: `bun run dev` prints it for each click. A rule says why with
 * `s.because?.(...)`, which is nothing at all on a server that doesn't
 * explain, and a step says what it changed.
 */

export type Step = (s: Sentence, own: LookupResult) => LookupResult;

const clip = (text: string): string =>
  text.length > 60 ? `${text.slice(0, 60)}…` : text;

/** An entry in a few words: `Hast NOUN "haste, hurry"`. */
export const named = ({ lemma, pos, senses }: LookupEntry): string =>
  `${lemma} ${pos} "${clip(senses[0]?.glosses.join("; ") ?? "")}"`;

/** What `step` made of `before`, or nothing where a reader sees no difference. */
const changed = (
  before: LookupResult,
  after: LookupResult,
): string | undefined => {
  const [first] = before.entries;
  const [now] = after.entries;
  if (first !== undefined && now !== undefined && named(first) !== named(now)) {
    return `opens on ${named(now)}, not on ${named(first)}`;
  }
  const left = after.entries.map(named);
  const gone = before.entries.map(named).filter((one) => !left.includes(one));
  if (gone.length > 0) return `leaves out ${gone.join(", ")}`;
  if (first?.formGrammar !== now?.formGrammar) {
    return `has the form label ${now?.formGrammar ?? "none"}, not ${first?.formGrammar ?? "none"}`;
  }
  return undefined;
};

/** `step`, which says what it changed and why where the sentence is explained. */
export const explained =
  (name: string, step: Step): Step =>
  (s, own) => {
    const { because } = s;
    if (because === undefined) return step(s, own);
    const reasons: Array<string> = [];
    const after = step({ ...s, because: (why) => reasons.push(why) }, own);
    const change = changed(own, after);
    if (change !== undefined) {
      const why = reasons.length === 0 ? "" : `, as ${reasons.join(" and ")}`;
      because(`${name}: ${change}${why}`);
    }
    return after;
  };
