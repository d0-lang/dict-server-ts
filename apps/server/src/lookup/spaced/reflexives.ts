import type { ContextRules } from "./contextRules.ts";
import type { TokenInfo } from "../common/forms.ts";
import type { Word } from "./sentence.ts";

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
 * The words of the part of its clause a word stands in: up to a clause break
 * or one of `conjunctions`, which opens the next part (`ich mache das | und
 * das freut mich`).
 */
export const partOf = (
  word: Word,
  conjunctions: ReadonlySet<string>,
): ReadonlyArray<Word> => {
  const { clause } = word;
  const at = clause.indexOf(word);
  const joins = ({ key }: Word) => conjunctions.has(key);
  const first = clause.slice(0, at + 1).findLastIndex(joins);
  const next = clause.slice(at + 1).findIndex(joins);
  return clause.slice(Math.max(0, first), next < 0 ? undefined : at + 1 + next);
};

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
 * Where the subject of `word` may stand: its part of the clause
 * (`partOf`), and where that part opens with a conjunction and its verb or
 * a reflexive pronoun, the part before it too, whose subject it shares
 * (`ich stehe auf und freue mich`, `dass ich komme und mir keine Sorgen
 * mache`, `je me lève et (ne) me douche (pas)`; not `ich mache das und das
 * freut mich`).
 */
const subjectPart = (
  info: Info,
  rules: Rules,
  word: Word,
): ReadonlyArray<Word> => {
  let part = partOf(word, rules.conjunctions);
  const shares = ({ next }: Word) => {
    const { key } =
      (next && rules.preverbalNegation.has(next.key) ? next.next : next) ?? {};
    return (
      key !== undefined &&
      (info(key).verb ||
        rules.reflexives?.has(key) === true ||
        rules.reflexiveSubjects.has(key))
    );
  };
  for (;;) {
    const [first] = part;
    const { before, key } = first!;
    if (
      before === undefined ||
      !rules.conjunctions.has(key) ||
      !shares(first!)
    ) {
      return part;
    }
    part = [...partOf(before, rules.conjunctions), ...part];
  }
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
 * The reflexive pronoun `word` is one: `sich`, or one that is also a plain
 * object with its subject where the subject may stand (`subjectPart`: `ich
 * freue mich`, not `das freut mich`), or one an imperative takes, with the
 * imperative opening the parts that share a subject (`Freu dich!`, `Setz
 * dich und freu dich!`; not `Freut dich das?`, nor `ich habe das gesehen
 * und habe an dich gedacht`), or with the negation and it opening them
 * (`Ne te lève pas !`).
 */
export const reflexiveAgrees = (
  info: Info,
  rules: Rules,
  word: Word,
): boolean => {
  const { key } = word;
  const subjects = rules.reflexiveSubjects.get(key);
  if (subjects === undefined) return true;
  const part = subjectPart(info, rules, word);
  if (part.some((one) => isSubject(subjects, one.key))) return true;
  if (!rules.imperativeReflexives.has(key)) return false;
  const [verb, ...rest] = rules.conjunctions.has(part[0]!.key)
    ? part.slice(1)
    : part;
  // A negative imperative opens with the negation and the pronoun (`Ne te
  // lève pas !`).
  if (
    verb !== undefined &&
    rules.preverbalNegation.has(verb.key) &&
    rest[0] === word
  ) {
    return word.after !== undefined && info(word.after.key).verb;
  }
  // An imperative has no subject (`comme je te disais` is no imperative).
  const anySubject = new Set(
    [...rules.reflexiveSubjects.values()].flatMap((s) => [...s]),
  );
  const at = rest.indexOf(word);
  return (
    at >= 0 &&
    verb !== undefined &&
    info(verb.key).verb &&
    !notImperative(rules, info, verb.key, key) &&
    !rest.slice(0, at).some((one) => isSubject(anySubject, one.key))
  );
};
