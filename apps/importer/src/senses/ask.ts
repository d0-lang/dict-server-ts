import { hasKanji } from "@dict/core/kana";
import {
  ODD_SPELLING,
  OUT_OF_USE,
  type JmdictEntry,
} from "../source/jmdict.ts";
import {
  entryHash,
  type Decided,
  type WordDecisions,
} from "../source/jmdictSenses.ts";

/**
 * What `bun run senses` asks a model about a JMdict word, and how it reads
 * the answer: plain functions, the CLI (`sensesCli.ts`) is the shell. The
 * model only picks and groups senses (`senses.prompt.md`); it never writes
 * glosses, and the importer only reads the file it fills (`jmdictSenses.ts`).
 */

/** Words with fewer senses in use pass through whole: short popovers already. */
export const MIN_SENSES = 5;

export type AskSense = {
  /** From 1, in JMdict's order, out-of-use senses counted. */
  readonly n: number;
  readonly labels: ReadonlyArray<string>;
  readonly field: boolean;
  readonly info: ReadonlyArray<string>;
  readonly glosses: ReadonlyArray<string>;
};

export type AskWord = {
  readonly seq: string;
  /** The headword as the importer picks it (`convert` in `jmdict.ts`). */
  readonly word: string;
  readonly reading: string;
  /** `entryHash`: what its decisions are made on. */
  readonly hash: string;
  /** The senses in use that hold for the headword. */
  readonly senses: ReadonlyArray<AskSense>;
};

/** An entry's headword, reading and the senses a reader of it sees. */
export const askWord = (entry: JmdictEntry): AskWord | undefined => {
  const plain = entry.kanji.filter(
    (k) => !k.info.some((i) => ODD_SPELLING.has(i)),
  );
  const head = (plain[0] ?? entry.kanji[0])?.text;
  const readings = entry.readings.filter(
    (r) => !r.info.some((i) => ODD_SPELLING.has(i)),
  );
  const firstReading = (readings[0] ?? entry.readings[0])?.text;
  if (firstReading === undefined) return undefined;
  const reading =
    head === undefined
      ? firstReading
      : (readings.find(
          (r) => !r.noKanji && (r.restr.length === 0 || r.restr.includes(head)),
        )?.text ?? firstReading);
  const word = head ?? reading;
  const senses = entry.senses.flatMap((sense, i): Array<AskSense> => {
    if (sense.glosses.length === 0) return [];
    if (sense.misc.some((m) => OUT_OF_USE.has(m))) return [];
    if (
      head !== undefined &&
      sense.stagk.length > 0 &&
      !sense.stagk.includes(head)
    )
      return [];
    if (sense.stagr.length > 0 && !sense.stagr.includes(reading)) return [];
    return [
      {
        n: i + 1,
        labels: [
          ...sense.misc,
          ...sense.field,
          ...sense.dial.map((d) => `dial:${d}`),
        ],
        field: sense.field.length > 0,
        info: sense.info,
        glosses: sense.glosses,
      },
    ];
  });
  return { seq: entry.seq, word, reading, hash: entryHash(entry), senses };
};

/** Whether a word's decisions were made on its senses as they are. */
export const decided = (
  word: AskWord,
  decisions: WordDecisions | undefined,
): boolean => decisions?.hash === word.hash;

export type Phrase = {
  readonly spellings: ReadonlyArray<string>;
  readonly gloss: string;
};

/** JMdict's expressions and idioms: entries a phrase decision may name. */
export const phraseOf = (entry: JmdictEntry): Phrase | undefined => {
  const isPhrase = entry.senses.some(
    (s) => s.pos.includes("exp") || s.misc.includes("id"),
  );
  if (!isPhrase) return undefined;
  return {
    spellings: [
      ...entry.kanji.map((k) => k.text),
      ...entry.readings.map((r) => r.text),
    ],
    gloss: entry.senses.find((s) => s.glosses.length > 0)?.glosses[0] ?? "",
  };
};

const PARTICLE = new Set([..."がをにのはでとも"]);

/**
 * Whether `word` stands on its own in `phrase`: a kanji word not joined to
 * other kanji (`手を焼く`, not `手間`); a kana word between particles or at
 * an end next to one (`気がある` for `ある`).
 */
export const standsIn = (phrase: string, word: string): boolean => {
  const kana = !hasKanji(word);
  for (
    let at = phrase.indexOf(word);
    at >= 0;
    at = phrase.indexOf(word, at + 1)
  ) {
    const before = phrase[at - 1] ?? "";
    const after = phrase[at + word.length] ?? "";
    if (kana) {
      const ok = (c: string) => c === "" || PARTICLE.has(c);
      if (ok(before) && ok(after) && (before !== "" || after !== ""))
        return true;
    } else if (!hasKanji(before) && !hasKanji(after)) {
      return true;
    }
  }
  return false;
};

/** The phrases a word stands in, each by one spelling, shortest first. */
export const phrasesFor = (
  word: string,
  phrases: ReadonlyArray<Phrase>,
  limit = 300,
): ReadonlyArray<{ readonly text: string; readonly gloss: string }> => {
  const kana = !hasKanji(word);
  const found = new Map<string, string>();
  for (const phrase of phrases) {
    const text = phrase.spellings.find(
      (s) => s !== word && (kana || hasKanji(s)) && standsIn(s, word),
    );
    if (text !== undefined && !found.has(text)) found.set(text, phrase.gloss);
  }
  return [...found]
    .sort((a, b) => a[0].length - b[0].length)
    .slice(0, limit)
    .map(([text, gloss]) => ({ text, gloss }));
};

export type AskItem = {
  readonly word: AskWord;
  /** The senses to decide. */
  readonly open: ReadonlyArray<number>;
  readonly phrases: ReadonlyArray<{
    readonly text: string;
    readonly gloss: string;
  }>;
};

/** A word as the model reads it: senses numbered, then its phrases. */
export const block = (item: AskItem): string =>
  [
    `word: ${item.word.word} (${item.word.reading})   jmdict: ${item.word.seq}`,
    "JMdict:",
    ...item.word.senses.map(
      (s) =>
        ` ${s.n}. ${s.labels.length > 0 ? `[${s.labels.join(", ")}] ` : ""}${s.glosses.join("; ")}${s.info.length > 0 ? ` (info: ${s.info.join("; ")})` : ""}`,
    ),
    "Phrases with entries of their own:",
    item.phrases.length > 0
      ? ` ${item.phrases.map((p) => `${p.text} (${p.gloss})`).join(" · ")}`
      : " (none)",
    ...(item.open.length < item.word.senses.length
      ? [`Decide only senses ${item.open.join(", ")}; the others are decided.`]
      : []),
  ].join("\n");

/**
 * A model's drop the file does not follow: a field's sense (baseball, go)
 * stays, and so does one dropped as rare, dated or literary, which readers
 * of fiction meet (此方 "me" in period drama).
 */
const SOFT_DROP =
  /rare|dated|literary|histor|archaic|uncommon|old-fashioned|obscure|period/i;

/**
 * One sense's answer, as the run's cache keeps it: the decision, and what a
 * person checking it wants (`unsure`, `why`), which the file leaves out.
 */
export type Answer = {
  readonly seq: string;
  readonly sense: number;
  /** The word's `entryHash` when it was asked. */
  readonly hash: string;
  readonly word: string;
  readonly decided: Decided;
  readonly unsure: boolean;
  readonly why: string;
};

/**
 * The decisions in a model's answer for `items`: one JSON object per line.
 * A line for a sense not asked, or that breaks a rule (a fold into a later
 * sense or one not offered, a phrase not in the word's list), is left out,
 * and its sense is asked again.
 */
export const readAnswer = (
  text: string,
  items: ReadonlyArray<AskItem>,
): ReadonlyArray<Answer> => {
  const answers = new Map<string, Answer>();
  for (const line of text.split("\n")) {
    if (!line.trim().startsWith("{")) continue;
    let d: Record<string, unknown>;
    try {
      d = JSON.parse(line) as Record<string, unknown>;
    } catch {
      continue;
    }
    const item = items.find((i) => i.word.seq === String(d.seq));
    const n = Number(d.sense);
    if (item === undefined || !item.open.includes(n)) continue;
    const sense = item.word.senses.find((s) => s.n === n)!;
    const why = typeof d.why === "string" ? d.why : "";
    let decision: Decided;
    switch (d.do) {
      case "keep":
        decision =
          d.first === true ? { do: "keep", first: true } : { do: "keep" };
        break;
      case "drop":
        // A field's sense, or one dropped as rare, stays (`SOFT_DROP`).
        decision =
          sense.field || SOFT_DROP.test(why) ? { do: "keep" } : { do: "drop" };
        break;
      case "fold": {
        const into = Number(d.into);
        if (!(into < n && item.word.senses.some((s) => s.n === into))) continue;
        decision = { do: "fold", into };
        break;
      }
      case "phrase": {
        const named = (Array.isArray(d.phrase) ? d.phrase : [d.phrase]).map(
          String,
        );
        if (
          named.length === 0 ||
          !named.every((p) => item.phrases.some((q) => q.text === p))
        )
          continue;
        decision = { do: "phrase", phrases: named };
        break;
      }
      default:
        continue;
    }
    const softened = d.do === "drop" && decision.do === "keep";
    answers.set(`${item.word.seq}:${n}`, {
      seq: item.word.seq,
      sense: n,
      hash: item.word.hash,
      word: item.word.word,
      decided: decision,
      unsure: d.unsure === true,
      why: softened ? `kept, model dropped it: ${why}` : why,
    });
  }
  return [...answers.values()];
};
