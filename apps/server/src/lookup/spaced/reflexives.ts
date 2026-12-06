import type { ContextRules } from "./contextRules.ts";
import type { TokenInfo } from "../common/forms.ts";
import { endsClause, type Token } from "../common/tokenize.ts";

type Info = (key: string) => TokenInfo;

type Rules = Pick<
  ContextRules,
  | "conjunctions"
  | "reflexives"
  | "reflexiveSubjects"
  | "imperativeReflexives"
  | "preverbalNegation"
  | "imperativeStem"
>;

/**
 * The first and last context word of the part of its clause the word at `i`
 * stands in: up to a clause break or one of `conjunctions`, which opens the
 * next part (`ich mache das | und das freut mich`).
 */
export const partOf = (
  tokens: ReadonlyArray<Token>,
  conjunctions: ReadonlySet<string>,
  i: number,
): readonly [number, number] => {
  let start = i;
  while (
    start > 0 &&
    !tokens[start]!.breakBefore &&
    !conjunctions.has(tokens[start]!.key)
  ) {
    start--;
  }
  let end = i;
  while (!endsClause(tokens, end, conjunctions)) end++;
  return [start, end];
};

/** The word at `at`, or the one after it where it is `preverbalNegation`. */
const afterNegation = (
  tokens: ReadonlyArray<Token>,
  rules: Rules,
  at: number,
): number =>
  tokens[at] !== undefined && rules.preverbalNegation.has(tokens[at]!.key)
    ? at + 1
    : at;

/**
 * The context word `key` is `subject`, or that elided subject written onto
 * another word (`j'` in `j'en`, `j'ai`).
 */
const isSubject = (subjects: ReadonlySet<string>, key: string): boolean =>
  subjects.has(key) ||
  [...subjects].some(
    (subject) =>
      subject.endsWith("'") && key.startsWith(subject) && key !== subject,
  );

/**
 * Where the subject of the word at `i` may stand: its part of the clause
 * (`partOf`), and where that part opens with a conjunction and its verb or
 * a reflexive pronoun, the part before it too, whose subject it shares
 * (`ich stehe auf und freue mich`, `dass ich komme und mir keine Sorgen
 * mache`, `je me lève et (ne) me douche (pas)`; not `ich mache das und das
 * freut mich`).
 */
const subjectPart = (
  tokens: ReadonlyArray<Token>,
  info: Info,
  rules: Rules,
  i: number,
): readonly [number, number] => {
  let [start, end] = partOf(tokens, rules.conjunctions, i);
  const shares = (at: number) => {
    const next = tokens[afterNegation(tokens, rules, at)];
    return (
      next !== undefined &&
      (info(next.key).verb ||
        rules.reflexives?.has(next.key) === true ||
        rules.reflexiveSubjects.has(next.key))
    );
  };
  while (
    start > 0 &&
    !tokens[start]!.breakBefore &&
    rules.conjunctions.has(tokens[start]!.key) &&
    shares(start + 1)
  ) {
    [start] = partOf(tokens, rules.conjunctions, start - 1);
  }
  return [start, end];
};

/**
 * The verb `verb` opening a clause with `pronoun` after it is its stem + one
 * of `imperativeStem.notEndings`, so a question or statement, not the
 * imperative (`Freut dich das?`, `Freut er dich?`; `Freu dich!`, `Halt dich
 * fest!`).
 */
const notImperative = (
  rules: Rules,
  info: Info,
  verb: string,
  pronoun: string,
): boolean => {
  const stem = rules.imperativeStem;
  if (stem === undefined || !stem.pronouns.has(pronoun)) return false;
  return [...info(verb).lemmas].some((lemma) => {
    const ending = stem.infinitiveEndings.find((e) => lemma.endsWith(e));
    if (ending === undefined) return false;
    const base = lemma.slice(0, lemma.length - ending.length);
    return stem.notEndings.some((e) => verb === base + e);
  });
};

/**
 * The reflexive pronoun at `at` is one: `sich`, or one that is also a plain
 * object with its subject where the subject may stand (`subjectPart`: `ich
 * freue mich`, not `das freut mich`), or one an imperative takes, with the
 * imperative opening the parts that share a subject (`Freu dich!`, `Setz
 * dich und freu dich!`; not `Freut dich das?`, nor `ich habe das gesehen
 * und habe an dich gedacht`), or with the negation and it opening them
 * (`Ne te lève pas !`).
 */
export const reflexiveAgrees = (
  tokens: ReadonlyArray<Token>,
  info: Info,
  rules: Rules,
  at: number,
): boolean => {
  const { key } = tokens[at]!;
  const subjects = rules.reflexiveSubjects.get(key);
  if (subjects === undefined) return true;
  const [start, end] = subjectPart(tokens, info, rules, at);
  for (let i = start; i <= end; i++) {
    if (isSubject(subjects, tokens[i]!.key)) return true;
  }
  if (!rules.imperativeReflexives.has(key)) return false;
  const first = rules.conjunctions.has(tokens[start]!.key) ? start + 1 : start;
  // A negative imperative opens with the negation and the pronoun (`Ne te
  // lève pas !`).
  const pronounAt = afterNegation(tokens, rules, first);
  if (pronounAt > first && pronounAt === at) {
    const next = tokens[at + 1];
    return next !== undefined && !next.breakBefore && info(next.key).verb;
  }
  const verb = tokens[first];
  // An imperative has no subject (`comme je te disais` is no imperative).
  const anySubject = new Set(
    [...rules.reflexiveSubjects.values()].flatMap((s) => [...s]),
  );
  return (
    first < at &&
    verb !== undefined &&
    info(verb.key).verb &&
    !notImperative(rules, info, verb.key, key) &&
    !tokens.slice(first + 1, at).some((t) => isSubject(anySubject, t.key))
  );
};
