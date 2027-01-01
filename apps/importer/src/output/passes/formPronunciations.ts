import { lookupKey } from "@dict/core/lookupKey";
import { marksOf, withDots } from "@dict/core/marks";
import { FormSource } from "@dict/core/schema";
import { isStressedElsewhere } from "../../transform/ipaStress.ts";
import type { WriterContext } from "./context.ts";

/** A line of a form's page that is only links, with what it says of the sound. */
type FormLine = {
  readonly targets: ReadonlySet<string>;
  readonly pos: string;
  /** How the form is said there (`forms.marks`), "" where the line doesn't say. */
  readonly marks: string;
  readonly ipa: ReadonlyArray<string>;
  readonly audio: ReadonlyArray<string>;
};

/** An entry a form is of. */
type Owner = {
  readonly id: number;
  readonly lemma: string;
  readonly pos: string;
};

const samePos = (a: string, b: string): boolean =>
  (a === "AUX" ? "VERB" : a) === (b === "AUX" ? "VERB" : b);

/** `lines` without the recordings that lines stressed elsewhere have too: a page has one for all. */
const withOwnAudio = (
  lines: ReadonlyArray<FormLine>,
): ReadonlyArray<FormLine> => {
  const shared = (url: string, marks: string) =>
    lines.some((other) => other.marks !== marks && other.audio.includes(url));
  return lines.map((line) => ({
    ...line,
    audio: line.audio.filter((url) => !shared(url, line.marks)),
  }));
};

/** `citare` and `citarsi`: a verb and its reflexive, said alike but for the ending. */
const isReflexivePair = (a: string, b: string): boolean =>
  a.startsWith(b.slice(0, -1)) || b.startsWith(a.slice(0, -1));

/** Whether `lines` all say the form in one way. */
const alike = (lines: ReadonlyArray<FormLine>): boolean =>
  new Set(lines.map(({ marks, ipa }) => JSON.stringify([marks, ipa]))).size ===
  1;

/**
 * `form_pronunciations`: each entry's forms sound as their own pages say
 * (`ging`, "preterite of gehen": /ɡɪŋ/). Of a form's lines with the entry's
 * part of speech, those that link to its word count (`convient` of `convenir`,
 * not of `convier`), or to a relative of it (`letto` of `leggere`), or all when none
 * does and all sound alike, unless they link to another word with the form.
 * None where two words spelled alike have
 * it and it is said in two ways, as a link doesn't say which it is of (`Bands`:
 * of `der Band` /bants/, of `die Band` /bɛnts/). In a language
 * with marked forms, one for each way the form is said (`руки́`, `ру́ки`), and
 * none for an IPA stressed on another vowel: a wrong stress is worse than
 * none. A form written without its optional letters (`жены` for `жёны`)
 * sounds as the full one. Reads `form_of_sounds`.
 */
export const writeFormPronunciations = (
  { sqlite, optionalLetters }: WriterContext,
  markedForms: boolean,
) => {
  const rows = sqlite.query<
    {
      line: number;
      lemma: string;
      targets: string;
      pos: string;
      kind: string;
      value: string;
    },
    [string]
  >(
    `SELECT line, lemma, targets, pos, kind, value FROM form_of_sounds
     WHERE form = ? AND kind <> 'reading' ORDER BY rowid`,
  );
  const linesOf = (form: string): ReadonlyArray<FormLine> => {
    const lines = new Map<
      number,
      FormLine & { ipa: Array<string>; audio: Array<string> }
    >();
    for (const row of rows.all(form)) {
      const line = lines.get(row.line) ?? {
        targets: new Set(JSON.parse(row.targets) as ReadonlyArray<string>),
        pos: row.pos,
        marks: markedForms ? (marksOf(row.lemma) ?? "") : "",
        ipa: [],
        audio: [],
      };
      lines.set(row.line, line);
      if (row.kind === "audio") line.audio.push(row.value);
      else if (!markedForms || !isStressedElsewhere(row.lemma, row.value)) {
        line.ipa.push(row.value);
      }
    }
    return withOwnAudio([...lines.values()]);
  };
  const entries = sqlite.query<Owner, [string]>(
    `SELECT e.id, e.lemma, e.pos FROM forms f JOIN entries e ON e.id = f.entry_id
     WHERE f.form = ? AND f.source IN (${FormSource.Inflection}, ${FormSource.FormOf}, ${FormSource.Degree})`,
  );
  const hasForm = sqlite.query<{ one: number }, [string, number]>(
    "SELECT 1 AS one FROM forms WHERE form = ? AND entry_id = ?",
  );
  // No grammar on the line: another spelling of the word, not what it is in it.
  const hasSpelling = sqlite.query<{ one: number }, [string, number]>(
    "SELECT 1 AS one FROM forms WHERE form = ? AND entry_id = ? AND grammar IS NULL",
  );
  const insert = sqlite.prepare(
    "INSERT OR IGNORE INTO form_pronunciations (form, entry_id, marks, ipa, audio) VALUES (?, ?, ?, ?, ?)",
  );
  const column = (values: ReadonlyArray<string>) =>
    values.length === 0 ? null : JSON.stringify(values);
  const forms = sqlite
    .query<{ form: string }, []>("SELECT DISTINCT form FROM form_of_sounds")
    .all();
  for (const { form } of forms) {
    const owners = entries.all(form);
    if (owners.length === 0) continue;
    const lines = linesOf(form);
    for (const { id, lemma, pos } of owners) {
      const some = lines.filter((line) => samePos(line.pos, pos));
      const linked = some.filter((line) => line.targets.has(lookupKey(lemma)));
      const key = lookupKey(lemma);
      const twin = owners.some(
        (other) =>
          other.id !== id &&
          samePos(other.pos, pos) &&
          lookupKey(other.lemma) === key,
      );
      const isOther = ({ pos: otherPos, lemma: other }: Owner): boolean =>
        samePos(otherPos, pos) && lookupKey(other) !== key;
      // `letta` links to `letto`, a form of `leggere`, `längere` to `lang`,
      // whose form `länger` is, and `setzt` to `setzen`, of `sich setzen`. But
      // `kost` of `kosen` isn't that of `kosten`, spelled as the past of `kosen`.
      const isOf = pos === "VERB" ? hasSpelling : hasForm;
      const isRelated = (target: string): boolean =>
        hasForm.get(target, id) !== null ||
        owners.some(
          (other) =>
            isOther(other) &&
            lookupKey(other.lemma) === target &&
            ((pos === "VERB" && isReflexivePair(target, key)) ||
              isOf.get(key, other.id) !== null),
        );
      const related = some.filter((line) => [...line.targets].some(isRelated));
      // `capiti` of `capitare` is not that of `capire`.
      const ofOther = some.some((line) =>
        owners.some(
          (other) => isOther(other) && line.targets.has(lookupKey(other.lemma)),
        ),
      );
      const own =
        linked.length > 0
          ? linked
          : alike(related)
            ? related
            : !ofOther && alike(some)
              ? some
              : [];
      for (const marks of new Set(own.map((line) => line.marks))) {
        const said = own.filter((line) => line.marks === marks);
        if (twin && !alike(said)) continue;
        const ipa = said.find((line) => line.ipa.length > 0)?.ipa ?? [];
        const audio = said.find((line) => line.audio.length > 0)?.audio ?? [];
        if (ipa.length + audio.length > 0) {
          insert.run(form, id, marks, column(ipa), column(audio));
        }
      }
    }
  }
  for (const [letter, plain] of optionalLetters) {
    const full = sqlite
      .query<
        {
          form: string;
          id: number;
          marks: string;
          ipa: string | null;
          audio: string | null;
        },
        [string, string]
      >(
        `SELECT p.form, p.entry_id AS id, p.marks, p.ipa, p.audio
         FROM form_pronunciations p
         WHERE instr(p.form, ?1) > 0 AND EXISTS (
           SELECT 1 FROM forms f
           WHERE f.form = replace(p.form, ?1, ?2) AND f.entry_id = p.entry_id)`,
      )
      .all(letter, plain);
    for (const { form, id, marks, ipa, audio } of full) {
      insert.run(
        form.replaceAll(letter, plain),
        id,
        markedForms ? withDots(marks, form) : marks,
        ipa,
        audio,
      );
    }
  }
};
