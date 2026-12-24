import { hiragana } from "@dict/core/kana";
import { lookupKey } from "@dict/core/lookupKey";
import { FormSource, GRAMMAR_SOURCE_POS } from "@dict/core/schema";
import { type LookupEntry, loadEntries } from "../common/entries.ts";
import type { FormRow } from "../common/forms.ts";
import { type Answer, type Click, PLAIN } from "./click.ts";
import { followsRule } from "./grammarAfter.ts";
import { morphemeParts } from "./parts/morphemeParts.ts";
import { splitResult } from "./parts/part.ts";
import { INFLECTING } from "./parts/pos.ts";
import { wholeIds } from "./parts/whole.ts";
import {
  dictionaryWords,
  endOf,
  hasPos,
  headOf,
  startOf,
  type Word,
} from "./words.ts";

/** Most words a phrase may span. */
const MAX_PHRASE_WORDS = 4;

/**
 * A phrase over several words around the clicked one, longest first: an entry
 * whose lemma is itself several words (`手に入る`, `かも知れない`; not
 * `似合う` for `に|あわせて`). It may end inside its last word
 * (`かもしれない` in `か|も|しれないです`), or be written with that word's
 * base form (`手に入れ|た` -> `手に入れる`). It is tried before the
 * segmenter's own piece: `によると` before `による`.
 *
 * A grammar-file phrase may also start at an ending of its first word
 * (`なければならない` in `行か|なけれ|ば|ならない`), or inside the ending of
 * a conjugated verb that the analyzer gives as one morpheme (`ようとする` in
 * `出よう|と|した`, `うとする` in `行こう|と|した`): a construction that
 * follows any verb. Wiktionary's phrases start where a word starts.
 */
export const phraseLookup = (c: Click): Answer => {
  const { words, index } = c;
  for (let size = MAX_PHRASE_WORDS; size >= 2; size--) {
    for (let first = Math.max(0, index - size + 1); first <= index; first++) {
      const span = words.slice(first, first + size);
      if (span.length < size) continue;
      // Words that touch, or in a language with spaces, words a space apart
      // (`-ㄹ 수 있다`, `예를 들어`).
      const gaps = span.some((w, i) => {
        if (i === 0) return false;
        const between = c.context.slice(endOf(span[i - 1]!), startOf(w));
        return (
          between !== "" && !(c.settings.spacedWords && /^ +$/.test(between))
        );
      });
      if (gaps) continue;
      for (const start of startsIn(c, span[0]!)) {
        const answer = phraseAt(c, span, start);
        if (answer !== undefined) return answer;
      }
      for (const lead of endingLeads(c, span[0]!)) {
        const answer = phraseAt(c, span, lead.start, lead);
        if (answer === undefined) continue;
        // From the clicked word's own ending, it says nothing of the word:
        // one that ends in the word comes first (`-지 않다` "not", then
        // `-을 것이다` "will", of `않을` in `가지 않을 거야`).
        const before =
          first === index && startsAtOwnEnding(c.found, lead)
            ? phraseInto(c)
            : [];
        if (before.length === 0 || answer === PLAIN) return answer;
        const same = (entry: LookupEntry) =>
          before.some(
            (one) =>
              one.lemma === entry.lemma &&
              one.pos === entry.pos &&
              one.senses[0]?.glosses[0] === entry.senses[0]?.glosses[0],
          );
        return {
          ...answer,
          entries: [
            ...before,
            ...answer.entries.filter((entry) => !same(entry)),
          ],
        };
      }
    }
  }
  return undefined;
};

/** The entries of the longest construction that ends in the clicked word, from an ending of a word before it. */
const phraseInto = (c: Click): ReadonlyArray<LookupEntry> => {
  const { words, index } = c;
  for (let size = Math.min(MAX_PHRASE_WORDS, index + 1); size >= 2; size--) {
    const span = words.slice(index - size + 1, index + 1);
    const spaced = span.every(
      (w, i) =>
        i === 0 ||
        /^ *$/.test(c.context.slice(endOf(span[i - 1]!), startOf(w))),
    );
    if (!spaced) continue;
    for (const lead of endingLeads(c, span[0]!)) {
      const answer = phraseAt(c, span, lead.start, lead);
      if (answer !== undefined && answer !== PLAIN) {
        return answer.entries.slice(0, 1);
      }
    }
  }
  return [];
};

/**
 * Where in its first word a phrase may start, earliest first: the word's
 * start, then each ending after its head, and inside a conjugated morpheme
 * from the head on, each place past its stem, the part it shares with its
 * base form (`よう` of `食べよう`, base `食べる`).
 */
const startsIn = (c: Click, w: Word): ReadonlyArray<number> => {
  const head = w.findIndex((m) => !hasPos(m.pos, c.settings.prefixes));
  const starts = [startOf(w)];
  if (dictionaryWords(c.settings)) return starts;
  w.forEach((m, i) => {
    if (head < 0 || i < head) return;
    if (i > head) starts.push(m.start);
    const upos = c.uposOf(m);
    if (!["VERB", "ADJ", "AUX"].some((tag) => upos.has(tag))) return;
    const base = m.bases[0] ?? "";
    let stem = 0;
    while (stem < base.length && m.surface[stem] === base[stem]) stem++;
    for (let k = Math.max(1, stem); k < m.surface.length; k++) {
      starts.push(m.start + k);
    }
  });
  return [...new Set(starts)];
};

/**
 * A phrase's start at an ending or particle, written as the dictionary
 * writes it, with its hyphen (`baseSpellings`), and in each of its other
 * spellings (`leadSpellings`): what a construction over words a space apart
 * starts with in a language with spaces. `갈` (`가` + `ㄹ`) of `갈 수 있다`
 * starts `-ㄹ 수 있다`, and `될` of `될 것이다` `-을 것이다`; `에` of
 * `급수에 따라`, `-에 따라`. The run underlined starts where that morpheme
 * does.
 */
type Lead = {
  readonly start: number;
  readonly end: number;
  readonly text: string;
};

const endingLeads = (c: Click, w: Word): ReadonlyArray<Lead> => {
  if (!c.settings.spacedWords) return [];
  const head = w.findIndex((m) => !hasPos(m.pos, c.settings.prefixes));
  // Not an ending inside a word that is an adverb of its own as written:
  // the `-게` of `이렇게` "like this" or `어떻게` "how" starts no `-게 하다`.
  // A particle that is a word of its own (`에` of `-에 따라`) still does.
  const word = c.context.slice(startOf(w), endOf(w));
  const adverb = c
    .rows(word)
    .some(
      (row) =>
        row.source === FormSource.Lemma &&
        row.pos === "ADV" &&
        lookupKey(row.lemma) === lookupKey(word),
    );
  return w.flatMap((m, i) => {
    const text = m.bases.at(-1);
    return i >= head &&
      !(adverb && i > head) &&
      text !== undefined &&
      text.startsWith("-")
      ? [text, ...(c.settings.leadSpellings[text] ?? [])].map((spelled) => ({
          start: m.start,
          end: m.end,
          text: spelled,
        }))
      : [];
  });
};

/** Where the run of text between spaces that holds `at` starts. */
const spacedStart = (context: string, at: number): number =>
  at - (/\S+$/u.exec(context.slice(0, at))?.[0].length ?? 0);

/**
 * Whether `lead` is an ending of the word `w` with a stem before it, or
 * fused onto one (`갈`: `가다` + `-ㄹ`), not a particle or ending alone.
 */
const startsAtOwnEnding = (w: Word, lead: Lead): boolean =>
  w.some(
    (m, i) =>
      m.start === lead.start &&
      m.end === lead.end &&
      (i > 0 || m.bases[0]?.startsWith("-") !== true),
  );

/**
 * The phrase over `span` from `start` on, if the dictionary has one; a start
 * past the first word's own grammar-file phrases only, as is one from a
 * `lead`, written in its place.
 */
const phraseAt = (
  c: Click,
  span: ReadonlyArray<Word>,
  start: number,
  lead?: Lead,
): Answer => {
  const { context, piece, found, word } = c;
  const morphemes = span.flat().filter((m) => m.end > start);
  const grammarOnly = lead !== undefined || start !== startOf(span[0]!);
  // The phrase holds the clicked piece from its start on (not `より…`
  // for `たより`, which starts in the word before). In a language with
  // spaces the click is a whole word, and a construction may start at its
  // ending (`-으면 좋겠다` from `왔으면`, `-을 수 있다` from `먹을`).
  if (start > piece.start && lead === undefined) return undefined;
  const last = span.at(-1)!;
  const head = headOf(last, c.settings);
  // How much longer a form is than the text before what follows the lead:
  // the lead's spelling (`-ㄹ`) stands for its morpheme as written (`될`).
  const shift =
    lead === undefined ? 0 : lead.text.length - (lead.end - lead.start);
  // `base`: the last word in its base form, so its endings are no part of
  // the phrase (`-어 있다` in `들어 있으면`).
  const forms: Array<{
    form: string;
    written: string;
    shift: number;
    base?: boolean;
  }> = [];
  // Spelled as written, and with each morpheme spelled its lemma's way
  // (`かもしれない` -> `かも知れない`, `手にいれ` -> `手に入れ`).
  // A morpheme the phrase starts inside is written as it is.
  // The spaces between the words stay (`예를 들어`).
  const respelled = (upTo: number) =>
    morphemes
      .slice(0, upTo)
      .map(
        (m, i) =>
          (i > 0 ? context.slice(morphemes[i - 1]!.end, m.start) : "") +
          (m.start < start ? context.slice(start, m.end) : m.spellings.at(-1)!),
      )
      .join("");
  // From a lead, its spelling, then the text as written.
  const fromLead = (end: number) =>
    lead === undefined ? undefined : lead.text + context.slice(lead.end, end);
  // The dictionary's own words end where a phrase may (`的|话题` holds no
  // `的话`).
  const shortest = dictionaryWords(c.settings) ? last.length : 1;
  for (let k = last.length; k >= shortest; k--) {
    const end = last[k - 1]!.end;
    // The phrase holds the whole clicked piece (`による` in `に|よる|と`).
    if (end < piece.end) break;
    const written = context.slice(start, end);
    const upTo = morphemes.indexOf(last[k - 1]!) + 1;
    const led = fromLead(end);
    if (led !== undefined) forms.push({ form: led, written, shift });
    else {
      forms.push(
        { form: written, written, shift },
        { form: respelled(upTo), written, shift },
      );
    }
    // Words that don't inflect have no base form to write it with.
    if (k === last.length && !dictionaryWords(c.settings)) {
      const before = morphemes.indexOf(head);
      // The last word's head is before the start: nothing to put in its base form.
      if (head.start < start || (lead !== undefined && head.start < lead.end)) {
        continue;
      }
      // The space before it stays too: `이 다` "all" is not `이다` "is".
      const spaceBefore =
        before > 0
          ? context.slice(
              Math.max(start, morphemes[before - 1]!.end),
              head.start,
            )
          : "";
      for (const base of head.bases) {
        const ledBase = fromLead(head.start);
        if (ledBase !== undefined)
          forms.push({ form: ledBase + base, written, shift, base: true });
        else {
          forms.push(
            {
              form: context.slice(start, head.start) + base,
              written,
              shift,
              base: true,
            },
            {
              form: respelled(before) + spaceBefore + base,
              written,
              shift,
              base: true,
            },
          );
        }
      }
    }
  }
  // A particle the dictionary writes otherwise in its phrases
  // (`phraseParticles`): 手**は**ある is 手**が**ある. Swapped where the
  // form still has it as written.
  for (const { form, written, shift, base } of [...forms]) {
    for (const m of morphemes) {
      const at =
        m.start -
        start +
        (lead !== undefined && m.start >= lead.end ? shift : 0);
      // Inside the phrase, with more of it after (not `ものは` as `ものを`
      // "although").
      if (
        at <= 0 ||
        at + m.surface.length >= form.length ||
        form.slice(at, at + m.surface.length) !== m.surface
      ) {
        continue;
      }
      for (const rule of c.settings.phraseParticles) {
        if (!hasPos(m.pos, rule.pos) || !rule.surface.includes(m.surface)) {
          continue;
        }
        for (const other of rule.spelled) {
          forms.push({
            form: form.slice(0, at) + other + form.slice(at + m.surface.length),
            written,
            shift,
            ...(base === true ? { base } : {}),
          });
        }
      }
    }
  }
  // A name over a span written with digits is read with one of its numbers
  // (`第2次世界大戦`, with に in it). `四月一日` the surname, read わたぬき,
  // is not `4月1日`.
  const numbers = morphemes.flatMap((m) =>
    /[0-9０-９]/u.test(m.surface) && m.reading !== undefined
      ? [hiragana(m.reading)]
      : [],
  );
  const otherName = (row: FormRow) => {
    const { pos, readings } = c.infoOf(row.id);
    return (
      pos === "PROPN" &&
      numbers.length > 0 &&
      readings.length > 0 &&
      !readings.some((reading) => numbers.some((n) => reading.includes(n)))
    );
  };
  // A grammar-file line found over these words is a phrase, even if the
  // analyzer reads its spelling alone as one word (`がする`, a verb to it).
  const grammar = (row: FormRow) =>
    c.infoOf(row.id).sourcePos === GRAMMAR_SOURCE_POS;
  // From an ending, also a dictionary's own construction written from one
  // (`-ㄴ 것 같다`, `-나 보다`): its lemma says it follows any word.
  const construction = (row: FormRow) =>
    lead !== undefined && row.lemma.startsWith("-");
  // One that follows a verb's ending starts at no particle spelled as that
  // ending: `그는 한` holds no `-는 한` "as long as". The grammar file has a
  // line for each of the two.
  const leading = morphemes.find((m) => m.start === lead?.start);
  const particle =
    lead !== undefined &&
    leading !== undefined &&
    c.uposOf(leading).has("PART") &&
    // Not the copula and its ending in one (`인` of `학생인 것 같다`).
    !c.uposOf(leading).has("X") &&
    c
      .rows(lead.text)
      .some(
        (row) => row.lemma === lead.text && row.pos === "X" && grammar(row),
      );
  const fits = (row: FormRow) =>
    (c.severalWords(row) || grammar(row)) &&
    !otherName(row) &&
    (!grammarOnly || grammar(row) || construction(row)) &&
    !(particle && row.pos === "X") &&
    followsRule(c, row, start);
  for (const { form, written, base } of forms) {
    const phrase = c.rows(form).filter(fits);
    if (phrase.length === 0) continue;
    // The phrase is just the clicked piece (`日本語`, `日本|語` to the
    // analyzer): the plain lookup answers, if it has the piece.
    if (written === word && c.rows(word).length > 0) return PLAIN;
    // In a language with spaces, a grammar-file line before a dictionary's
    // own entry of the same construction (`-어야 되다`, "synonym of …").
    const phraseIds = [
      ...new Set(
        (c.settings.spacedWords
          ? [...phrase].sort((a, b) => Number(grammar(b)) - Number(grammar(a)))
          : phrase
        ).map((row) => row.id),
      ),
    ];
    // In a language with spaces, the clicked word's own headword too, when
    // it is more than the analyzer's word (`때문에` "because of", `때문` +
    // `-에`, in `-기 때문에`). Not when the phrase starts at its ending:
    // it is then a stem and its endings (`하면` of `-면 되다` is no
    // `하면` "bottom surface").
    const ending = lead !== undefined && startsAtOwnEnding(found, lead);
    const clicked =
      c.settings.spacedWords && start <= startOf(found) && !ending
        ? c
            .rows(word)
            .filter(
              (row) =>
                row.source === FormSource.Lemma &&
                lookupKey(row.lemma) === lookupKey(word),
            )
            .map((row) => row.id)
        : [];
    const own = [...new Set([...clicked, ...wholeIds(c, found, c.text)])];
    // Each underlines what it covers, when that is more than the clicked
    // word: the phrase (`手に入る` for `入る`), and the word around the
    // piece (`しれないです` for `れ`). The clicked word's own entries
    // (`入る`) underline nothing.
    // In a language with spaces, the run starts where the text between them
    // does (`가고 싶어요` for `-고 싶다`): whole words are underlined.
    const phraseMatch = c.matchOf(
      c.settings.spacedWords ? spacedStart(context, start) : start,
      start + written.length,
    );
    const ownMatch = c.matchOf(startOf(found), endOf(found));
    const phraseEntries = loadEntries(c.db, phraseIds).map((entry) => ({
      ...entry,
      ...phraseMatch,
    }));
    const ownEntries = loadEntries(
      c.db,
      own.filter((id) => !phraseIds.includes(id)),
    ).map((entry) => ({ ...entry, ...ownMatch }));
    // The construction starts at the ending of the clicked word itself
    // (`먹고` in `먹고 싶어요`): what the word means comes first, then what
    // its ending builds. A click on `싶어요` shows the construction first.
    const entries = ending
      ? [...ownEntries.slice(0, 1), ...phraseEntries, ...ownEntries.slice(1)]
      : [...phraseEntries, ...ownEntries];
    // A phrase keeps the clicked word's own pieces, as the word alone would,
    // when it ends where that word ends: a construction (`に|し|たい|です`
    // for `にする`: たい "want to" is there too), or a dictionary phrase
    // (`手を|出さ|ず` for `手を出す`: ず "without").
    const parts =
      start + written.length === endOf(found) && phraseMatch.match !== undefined
        ? morphemeParts(c, found, new Set([...phraseIds, ...own]))
        : [];
    // Segments split the match (PROTOCOL.md), which in a language with
    // spaces runs over several words (`알 수 있는`): the construction is
    // shown without them there.
    // The clicked word's own entries go in its head's part, as a click on
    // the word alone shows them: only the phrase underlines the run
    // (`気をつけた` for `気を付ける`, not `つけた` for `付ける` as well). Not
    // where the parts are the word's letters (`dictionaryWords`): `奥` is
    // no place for `奥林匹克运动会`.
    if (parts.length > 1 && !c.settings.spacedWords) {
      const before = context.slice(start, startOf(found));
      if (dictionaryWords(c.settings)) {
        return splitResult(
          c.db,
          entries,
          [...(before === "" ? [] : [{ text: before, ids: [] }]), ...parts],
          {},
        );
      }
      const ownIds = own.filter((id) => !phraseIds.includes(id));
      const head = parts.find((part) => part.main === true) ?? parts[0]!;
      const withOwn = parts.map((part) =>
        part === head
          ? {
              ...part,
              ids: [...ownIds, ...part.ids],
              ...(part.form !== undefined
                ? {
                    form: {
                      ...part.form,
                      ids: [
                        ...ownIds.filter((id) =>
                          INFLECTING.has(c.infoOf(id).pos),
                        ),
                        ...part.form.ids,
                      ],
                    },
                  }
                : {}),
            }
          : part,
      );
      return splitResult(
        c.db,
        entries.slice(0, phraseIds.length),
        [...(before === "" ? [] : [{ text: before, ids: [] }]), ...withOwn],
        {},
      );
    }
    // A construction from the clicked word's own ending: then the word's
    // own entries, its stem's as a click on it alone shows them (all of
    // `있다`, and an ending fused into it, `-었-` of `했을`), and what
    // comes between the stem and that ending, which the construction says
    // nothing of: `-어지다` "become" of `유명해지고` before `-고 싶다`,
    // `주다` of `해주고` before `-고 있다`.
    if (lead !== undefined && lead.start > startOf(found)) {
      const at = found.findIndex(
        (m) => m.start === lead.start && m.end === lead.end,
      );
      const pieces =
        at < 0
          ? []
          : morphemeParts(
              c,
              found.slice(0, at),
              new Set([...phraseIds, ...own]),
            );
      const main = pieces.findIndex((part) => part.main === true);
      const stem =
        main < 0 ? [] : pieces.slice(main).flatMap((part) => part.ids);
      return {
        entries: [...entries, ...loadEntries(c.db, [...new Set(stem)])],
      };
    }
    // In a language with spaces, the endings of the clicked word after a
    // phrase that ends in its base form, which say what the phrase's form
    // does: `-으면` "if" of `들어 있으면` after `-어 있다`.
    if (base === true && endOf(found) === endOf(last)) {
      const pieces = morphemeParts(c, found, new Set([...phraseIds, ...own]));
      const main = pieces.findIndex((part) => part.main === true);
      const endings =
        main < 0 ? [] : pieces.slice(main + 1).flatMap((part) => part.ids);
      return {
        entries: [...entries, ...loadEntries(c.db, [...new Set(endings)])],
      };
    }
    return { entries };
  }
  return undefined;
};
