import type { DictionaryDb } from "@dict/core/DictionaryDb";
import type { Language } from "@dict/core/language";
import { lookupKey } from "@dict/core/lookupKey";
import { GRAMMAR_SOURCE_POS } from "@dict/core/schema";
import {
  dropLiteralSenses,
  loadEntries,
  type LookupResult,
} from "../common/entries.ts";
import type { Reader } from "../common/reader.ts";
import { ownEntries } from "../word/ownEntries.ts";
import { acrossWords, knownPiece } from "./acrossWords.ts";
import { aroundWord } from "./aroundWord.ts";
import { type Answer, type Click, clickOf, PLAIN } from "./click.ts";
import { constructionLookup } from "./constructions.ts";
import { withFusedEndings } from "./fusedEndings.ts";
import { numberLookup } from "./numbers.ts";
import { withClauseStart, withUsualReading } from "./firstEntry.ts";
import { withNounUse } from "./nounUse.ts";
import { fitsParticle, INFLECTING, LEXICALIZED } from "./parts/pos.ts";
import { withLines } from "./parts/whole.ts";
import { phraseLookup } from "./phrases.ts";
import { pieceInWord } from "./pieceInWord.ts";
import { singleWord } from "./singleWord.ts";
import { withWrittenHeadwords } from "./writtenHeadwords.ts";

/**
 * Words found by a morphological analyzer (`context.analyzer`), for a script
 * without spaces. The segmenter, client's and server's alike, cuts inflected
 * words short (`食|べ|ま|した`), so a click on `食` would show "food". With the
 * sentence, the analyzer cuts it into morphemes with their base forms, the
 * language's `join` rules make words of them (`食べ` + `まし` + `た`), and the
 * lookup returns the word around the clicked piece as `match`: its entries
 * first (`食べる`, by the head's base form), then each morpheme as a part
 * (`segments`), an ending by its grammar-file line (`ます`, `た`). A phrase the
 * dictionary lists over several words (`手に入る`, `かもしれない`) comes first.
 *
 * `match` is the protocol's: only on entries the sentence adds, and always a
 * run that holds the clicked piece and more. A piece the analyzer reads as
 * several words (`よ|ね`), or that is cut across them (`たん` of
 * `なかった|ん`), is answered by those words as parts, not by the first of
 * them alone.
 */

/**
 * The steps, in order; the first that answers decides. The order matters:
 * a piece over two words can be spelled like the first of them (`ポロポロ`
 * across `ポロポロ|ポロっ`), and then `singleWord` answers it before
 * `acrossWords`.
 */
const STEPS: ReadonlyArray<(click: Click) => Answer> = [
  // a phrase over several words (`手に入る`)
  phraseLookup,
  // a construction with a word in it (`お|待ち|し|ます`)
  constructionLookup,
  // a piece over several words that the dictionary knows (`そうですね`, `年代`)
  knownPiece,
  // a number and its counter (`10|月`)
  numberLookup,
  // the piece is spelled as the word (`もの`)
  singleWord,
  // a piece over several words (`よ|ね`, `そう|して`)
  acrossWords,
  // a word inside one of the dictionary's own words (`都` of `都会`)
  pieceInWord,
  // the word around the piece (`食べました` for `食`)
  aroundWord,
];

/**
 * The plain lookup's entries, or undefined to leave them as they are. A
 * grammar-file line that can't be the particle or interjection the analyzer
 * reads at the piece (`fitsParticle`) goes last when it would come first:
 * `ねえ` the particle ("right?") is not `ねえ` the casual `ない`, nor the `ん`
 * of the filler `んんっ` the negative.
 */
const plainLookup = (c: Click): LookupResult | undefined => {
  const upos = new Set(
    c.touched
      .flat()
      .filter((m) => m.start < c.piece.end && m.end > c.piece.start)
      .flatMap((m) => [...c.uposOf(m)]),
  );
  const ids = [...new Set(c.rows(c.word).map((row) => row.id))];
  const misfit = (id: number) => {
    const info = c.infoOf(id);
    return (
      info.sourcePos === GRAMMAR_SOURCE_POS && !fitsParticle(upos, info.pos)
    );
  };
  if (ids.length < 2 || !misfit(ids[0]!)) return undefined;
  return {
    entries: loadEntries(c.db, [
      ...ids.filter((id) => !misfit(id)),
      ...ids.filter(misfit),
    ]),
  };
};

/**
 * The lookup of `word` as part of the word the analyzer finds around it in
 * `context`, or undefined when that word is just `word` (or the click can't be
 * placed): then the plain lookup answers.
 */
export const analyzedLookup = (
  db: DictionaryDb,
  word: string,
  context: string,
  language: Language,
  at?: number,
): LookupResult | undefined => {
  const click = clickOf(db, word, context, language, at);
  if (click === undefined) return undefined;
  for (const step of STEPS) {
    const answer = step(click);
    if (answer !== undefined) {
      const result =
        answer === PLAIN ? plainLookup(click) : dropLiteralSenses(answer);
      // The plain lookup's own entries, with the endings fused into the
      // word (`빠른`: `빠르다`, then `-ㄴ`), when it has any.
      const plain = result ?? ownEntries(db, language, word);
      const ended = withClauseStart(
        click,
        withUsualReading(
          click,
          withNounUse(click, withFusedEndings(click, plain)),
        ),
      );
      if (result === undefined && ended === plain) return undefined;
      return withWrittenHeadwords(
        click,
        inOnePiece(click, withFormLabels(click, ended)),
      );
    }
  }
  return undefined;
};

/**
 * With spaces, a word that names nothing and is a word of its own as written
 * (`아니면` "or", `아직도` "still") is one piece: cut (`아니` + `면`), it
 * opens on a tab that holds less than the word its first entry explains.
 */
const inOnePiece = (c: Click, result: LookupResult): LookupResult => {
  const { entries, segments } = result;
  const first = entries[0];
  if (
    !c.settings.spacedWords ||
    segments === undefined ||
    first === undefined ||
    !LEXICALIZED.has(first.pos) ||
    lookupKey(first.lemma) !== lookupKey(c.word) ||
    segments.map(({ text }) => text).join("") !== c.word
  ) {
    return result;
  }
  const inParts = new Set(segments.flatMap((segment) => segment.entries ?? []));
  return { entries: entries.filter((_, i) => i === 0 || !inParts.has(i)) };
};

/**
 * A form the analyzer reads inside a morpheme of the clicked word
 * (`formLabels`: `行きゃ`, 行く [ば form]), labelled on the entries of its
 * base forms that inflect, whichever step answered.
 */
const withFormLabels = (c: Click, result: LookupResult): LookupResult => {
  const formed = c.found.flatMap((m) =>
    (m.labels ?? []).map((label) => ({
      label,
      bases: new Set(m.bases.map(lookupKey)),
    })),
  );
  if (formed.length === 0) return result;
  return {
    ...result,
    entries: result.entries.map((entry) => {
      if (!INFLECTING.has(entry.pos)) return entry;
      const labels = formed
        .filter(
          ({ label, bases }) =>
            bases.has(lookupKey(entry.lemma)) &&
            !(entry.labels ?? []).includes(label),
        )
        .map(({ label }) => label);
      return labels.length > 0
        ? { ...entry, labels: [...(entry.labels ?? []), ...labels] }
        : entry;
    }),
  };
};

/**
 * The reader of a language with an analyzer: in a sentence, the word the
 * analyzer finds around the clicked piece (`analyzedLookup`), or when that
 * is just the word, its own entries (`word/`). Alone, its own entries; when
 * it has none, the analyzer splits it by itself, as it would in a sentence:
 * `お送り` has no entry, but the analyzer reads it as the prefix `お` and
 * `送り`, a form of `送る`, so the lookup shows `送る`.
 */
export const analyzedReader: Reader = {
  alone: ({ db, language, word }) => {
    const plain = ownEntries(db, language, word);
    if (plain.entries.length > 0) {
      // The endings fused into it (`빠른`: `빠르다`, then `-ㄴ`), which the
      // analyzer reads in it; only a language with spaces has them.
      if (language.context.analyzer?.spacedWords !== true) return plain;
      const click = clickOf(db, word, word, language);
      if (click === undefined) return plain;
      // A form of an entry that a grammar-file line replaced (`저는`) is read
      // as in a sentence, by the line.
      const rows = click.rows(word);
      const lines = withLines(click, click.found, rows);
      return lines[0]?.id === rows[0]?.id
        ? withFusedEndings(click, plain)
        : (analyzedLookup(db, word, word, language) ?? plain);
    }
    return analyzedLookup(db, word, word, language) ?? plain;
  },
  inSentence: ({ db, language, word, context, at }) =>
    analyzedLookup(db, word, context, language, at) ??
    ownEntries(db, language, word),
};
