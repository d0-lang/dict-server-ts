import type { CompoundModifier } from "../transform/compounds.ts";
import { addCamelMorph, type CamelShares } from "./passes/camelMorph.ts";
import type { CamelWord } from "../source/camelMorph.ts";
import { writeModifiers } from "./passes/modifiers.ts";
import { writeOldSenses } from "./passes/oldSenses.ts";
import { keepShortForGlosses } from "./passes/shortFor.ts";
import type { DictionaryDb } from "@dict/core/DictionaryDb";
import { lookupKey } from "@dict/core/lookupKey";
import type { SupplementEntry } from "../source/supplement.ts";
import type { LanguageRules } from "../transform/languages.ts";
import type {
  FormOfLink,
  ImportEntry,
  TransformResult,
} from "../transform/types.ts";
import { type LanguageFiles, writeFileEntries } from "./fileEntries.ts";
import type { Later, Redirect, WriterContext } from "./passes/context.ts";
import { addDegreeForms, settleDegreeEntries } from "./passes/degrees.ts";
import {
  copyDerivedMeanings,
  putMeaningsFirst,
  putNotesLast,
} from "./passes/derived.ts";
import {
  addGrammarSenses,
  copyEntryPrincipalParts,
  copyGrammarPrincipalParts,
  copyGrammarPronunciations,
  dropUnreachedEntries,
  replaceGrammarWords,
} from "./passes/grammar.ts";
import {
  countUnresolvedLinks,
  followLinkChains,
  resolveFormOf,
  resolveRedirectedLinks,
} from "./passes/links.ts";
import { dropMistakenLinks, linkKey } from "./passes/mistakenLinks.ts";
import { separateSingleItems } from "./passes/singleItems.ts";
import { putFirstSenses, putInSenseOrder } from "./passes/firstSenses.ts";
import { replaceNumerals } from "./passes/numerals.ts";
import {
  restoreHistoricalEntries,
  keepReachedArchaicForms,
  takeSharedSpellings,
  writeOutOfUseEntries,
  yieldToOtherEntries,
} from "./passes/outOfUse.ts";
import { elideAsFirstWord } from "./passes/elision.ts";
import { writeFormPronunciations } from "./passes/formPronunciations.ts";
import { markPeople } from "./passes/people.ts";
import { addParticipleForms } from "./passes/participles.ts";
import { addRedirects } from "./passes/redirects.ts";
import { takeReflexiveOwnForms } from "./passes/reflexiveOwn.ts";
import { copySameAsSenses } from "./passes/sameAs.ts";
import { resolveSee } from "./passes/see.ts";
import { splitSpellingNotes } from "./passes/spellingNotes.ts";
import {
  addAbbreviations,
  addLetterVariants,
  addUnspacedAbbreviations,
} from "./passes/spellings.ts";
import { spelledWordPasses } from "./passes/spelledWords.ts";
import { snapshotForms, writeSupplement } from "./passes/supplement.ts";
import { supplementFirst } from "./passes/supplementFirst.ts";
import { supplementSenses } from "./passes/supplementSenses.ts";
import { makeEntryStore } from "./store.ts";

export type { LanguageFiles } from "./fileEntries.ts";

export type FormOfResult = {
  /** fallback rows actually added to `forms` (not already covered by an inflection table) */
  readonly added: number;
  /** words with a link, directly or through a chain, to no entry in this file */
  readonly unresolved: number;
};

/**
 * Writes a dictionary file from the dump's transformed lines:
 *
 * 1. the language's own files' entries (`fileEntries.ts`), first;
 * 2. each batch of lines (`writeBatch`, one transaction each): their
 *    entries, merged by word (`store.ts`), and their form-of links; entries
 *    that wait for the whole dump are kept for later (`Later`);
 * 3. `finish`, once: the passes in `passes/` that need the whole dump, in
 *    order.
 *
 * The language's settings (`rules`) say which passes do what.
 */
export const makeWriter = (
  db: DictionaryDb,
  rules: LanguageRules,
  files: LanguageFiles,
) => {
  const sqlite = db.$client;
  /** The language is written in two scripts (`otherScriptTags`): soft redirects are lemmas. */
  const otherScript = (rules.otherScriptTags ?? []).length > 0;
  const store = makeEntryStore(sqlite, rules.reflexive !== undefined);
  const { counts, writeEntry, settled } = store;
  sqlite.run(`CREATE TEMP TABLE form_of_pending (
    form       TEXT NOT NULL,
    lemma      TEXT NOT NULL,
    written    TEXT,
    source_pos TEXT NOT NULL,
    pointer    INTEGER NOT NULL,
    marked     INTEGER NOT NULL,
    grammar    TEXT,
    PRIMARY KEY (form, lemma, source_pos)
  ) WITHOUT ROWID`);

  // Sounds of form-of-only lines (`va`), for the entries they are forms of
  // and the words the grammar file lists.
  sqlite.run(`CREATE TEMP TABLE form_of_sounds (
    line  INTEGER NOT NULL,
    form  TEXT NOT NULL,
    lemma TEXT NOT NULL,
    targets TEXT NOT NULL,
    pos   TEXT NOT NULL,
    kind  TEXT NOT NULL,
    value TEXT NOT NULL
  )`);
  let soundLines = 0;
  const grammarKeys = new Set(
    files.grammar.map((entry) => lookupKey(entry.lemma)),
  );
  const keepsSounds = (form: string): boolean =>
    rules.formLines === true || grammarKeys.has(form);
  const insertSound = sqlite.prepare(
    "INSERT INTO form_of_sounds (line, form, lemma, targets, pos, kind, value) VALUES (?, ?, ?, ?, ?, ?, ?)",
  );

  // Two links between the same words: the less weak one wins whole, as in
  // `dedupeLinks`, so a marked link and a pointer link don't merge into a
  // plain one. (A chain instead takes the weaker value of each flag.) Two as
  // strong that spell the lemma differently (`ihrer` -> `sie`, `Ihrer` ->
  // `Sie`) keep no spelling, so the link reaches every entry of the lemma,
  // and two that say it is different forms no grammar, but for two labels of
  // one set (`1st person` and `3rd person plural` of `sono`), which are joined.
  const labelStart = (label: string) =>
    `substr(${label}, 1, nullif(instr(${label}, ': '), 0))`;
  const labelRest = (label: string) =>
    `substr(${label}, instr(${label}, ': ') + 2)`;
  const insertPending = sqlite.prepare(
    `INSERT INTO form_of_pending (form, lemma, written, source_pos, pointer, marked, grammar) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT DO UPDATE SET
       pointer = CASE WHEN excluded.pointer + excluded.marked < pointer + marked
         THEN excluded.pointer ELSE pointer END,
       marked = CASE WHEN excluded.pointer + excluded.marked < pointer + marked
         THEN excluded.marked ELSE marked END,
       written = CASE WHEN excluded.pointer + excluded.marked < pointer + marked
         THEN excluded.written
         WHEN written IS excluded.written THEN written END,
       grammar = CASE WHEN excluded.pointer + excluded.marked < pointer + marked
         THEN excluded.grammar
         WHEN grammar IS NULL THEN excluded.grammar
         WHEN excluded.grammar IS NULL OR grammar = excluded.grammar THEN grammar
         WHEN ${labelStart("grammar")} = ${labelStart("excluded.grammar")}
           AND instr(grammar || excluded.grammar, ', ') = 0
         THEN CASE
           WHEN instr('/' || ${labelRest("grammar")} || '/', '/' || ${labelRest("excluded.grammar")} || '/') > 0
           THEN grammar
           ELSE grammar || '/' || ${labelRest("excluded.grammar")} END
         END
     WHERE excluded.pointer + excluded.marked < pointer + marked
       OR (excluded.pointer + excluded.marked = pointer + marked
         AND ((written IS NOT NULL AND written IS NOT excluded.written)
           OR grammar IS NOT excluded.grammar))`,
  );

  const addingLines = writeFileEntries(
    store,
    files,
    otherScript,
    rules.formLines === true,
  );

  const later: Later = {
    historicalEntries: [],
    outOfUseEntries: [],
    laterEntries: [],
    suffixReflexives: [],
    spelledWords: [],
  };
  /** Soft redirects, resolved once every entry is written (`addRedirects`). */
  const redirects: Array<Redirect> = [];
  /** Compound modifiers, written once every entry is (`writeModifiers`). */
  const modifiers: Array<CompoundModifier> = [];
  /** Links whose gloss says what the word means (`keepShortForGlosses`). */
  const meaningLinks: Array<FormOfLink> = [];
  /** Links a lemma's own line marks, marked again once all are in. */
  const outOfUseLinks: Array<FormOfLink> = [];

  /** Links of `alt-of` senses, which `dropMistakenLinks` keeps. */
  const altOfLinks = new Set<string>();

  const writeLinks = (links: ReadonlyArray<FormOfLink>) => {
    for (const link of links) {
      if (link.altOf === true && rules.dropMistakenLinks === true) {
        altOfLinks.add(linkKey(link.form, link.lemma));
      }
      if (link.gloss !== undefined) meaningLinks.push(link);
      if (link.outOfUse === true) outOfUseLinks.push(link);
      counts.formOfLinks += insertPending.run(
        link.form,
        link.lemma,
        link.written ?? null,
        link.sourcePos,
        link.pointer ? 1 : 0,
        link.marked ? 1 : 0,
        link.reading ?? null,
      ).changes;
    }
  };

  const writeBatch = sqlite.transaction(
    (
      items: ReadonlyArray<{
        readonly entry: ImportEntry | undefined;
        readonly historicalEntry?: ImportEntry;
        readonly laterEntry?: ImportEntry;
        readonly outOfUseEntries?: ReadonlyArray<ImportEntry>;
        readonly reflexiveEntries?: ReadonlyArray<ImportEntry>;
        readonly suffixReflexive?: ImportEntry;
        readonly derivedWords?: ReadonlyArray<ImportEntry>;
        readonly formOf: ReadonlyArray<FormOfLink>;
        readonly linkMarks?: TransformResult["linkMarks"];
        readonly redirect?: Redirect;
        readonly formOfSounds?: TransformResult["formOfSounds"];
        readonly modifier?: CompoundModifier;
      }>,
    ) => {
      for (const item of items) {
        if (item.redirect !== undefined) redirects.push(item.redirect);
        if (item.modifier !== undefined) modifiers.push(item.modifier);
        const sounds = item.formOfSounds;
        if (sounds !== undefined && keepsSounds(sounds.form)) {
          soundLines++;
          const targets = JSON.stringify(sounds.targets);
          for (const pron of sounds.pronunciations) {
            insertSound.run(
              soundLines,
              sounds.form,
              sounds.lemma,
              targets,
              sounds.pos,
              pron.kind,
              pron.value,
            );
          }
        }
        if (item.entry !== undefined) writeEntry(item.entry);
        for (const entry of item.reflexiveEntries ?? []) writeEntry(entry);
        if (item.historicalEntry !== undefined) {
          later.historicalEntries.push(item.historicalEntry);
        }
        for (const entry of item.outOfUseEntries ?? []) {
          later.outOfUseEntries.push(settled(entry));
        }
        if (item.laterEntry !== undefined)
          later.laterEntries.push(item.laterEntry);
        if (item.suffixReflexive !== undefined) {
          later.suffixReflexives.push(item.suffixReflexive);
        }
        for (const entry of item.derivedWords ?? [])
          later.spelledWords.push(entry);
        writeLinks(item.formOf);
        if (item.linkMarks !== undefined)
          store.marks.addToLinks(item.linkMarks);
      }
    },
  );

  /** What the passes in `passes/` work with. */
  const ctx: WriterContext = {
    redirects,
    sqlite,
    counts,
    insertSense: store.insertSense,
    insertForm: store.insertForm,
    addPages: store.addPages,
    moveMarks: store.marks.move,
    optionalLetters: rules.optionalLetters ?? [],
    joinedLabels: new Set(
      (rules.formGrammar?.tagged ?? []).flatMap(({ joined, tags }) =>
        joined ? Object.values(tags) : [],
      ),
    ),
    hasEntry: store.hasEntry,
    reflexiveVerbs: store.reflexiveVerbs,
    verbalNouns: store.verbalNouns,
    participleForms: store.participleForms,
    participlesSharedWithOwn:
      rules.participleDeclension?.sharedWithParticiple ?? false,
    verbChainsThroughEntries: rules.verbChainsThroughEntries ?? false,
    otherScript,
    naming: rules,
    definitions: rules.definitions,
    derivedByEntry: store.derivedByEntry,
    degreeFormsByEntry: store.degreeFormsByEntry,
  };
  const spelled = spelledWordPasses(store, later, addingLines);

  /**
   * Everything that needs the whole dump, in order. Call once, after the last
   * `writeBatch`. `formOfFallback: false` skips only the link fallback.
   */
  const finish = (
    formOfFallback: boolean,
    supplement: ReadonlyArray<SupplementEntry> = [],
    camelMorph: ReadonlyArray<CamelWord> = [],
  ): FormOfResult & { readonly shares: CamelShares } => {
    // The passes find and move forms by entry; the shipped file has no use for
    // that index, so it is dropped again before the file is compacted.
    sqlite.run("CREATE INDEX forms_entry_tmp ON forms(entry_id)");
    sqlite.run("CREATE INDEX form_of_sounds_form ON form_of_sounds(form)");
    // After every other line's entry, so they rank last among the word's.
    sqlite.transaction(() => later.laterEntries.forEach(writeEntry))();
    // Words that depend on others, which may come later in the dump.
    restoreHistoricalEntries(store, later.historicalEntries);
    writeOutOfUseEntries(store, later);
    spelled.writeSuffixReflexives();
    spelled.writeDerivedWords();
    spelled.addSharedForms();
    // A plain link loses to the lemma's own label: `arme` is `arma`'s only
    // where no other word is spelled so.
    const markOwn = sqlite.prepare(
      "UPDATE form_of_pending SET marked = 1 WHERE form = ? AND lemma = ? AND source_pos = ?",
    );
    sqlite.transaction(() => {
      for (const link of outOfUseLinks) {
        markOwn.run(link.form, link.lemma, link.sourcePos);
      }
    })();
    // The word in the other script is a lemma before any link resolves, so a
    // marked variant (`个` on `搿`) sees that it reaches a word (`個`).
    if (otherScript) addRedirects(ctx);
    if (rules.dropMistakenLinks === true) {
      counts.mistakenLinks = dropMistakenLinks(ctx, altOfLinks);
    }
    followLinkChains(ctx);
    // Before a definition writes a noun with its article.
    sqlite.transaction(() => elideAsFirstWord(ctx))();
    copyDerivedMeanings(ctx);
    if (rules.meaningsFirst === true) putMeaningsFirst(ctx);
    settleDegreeEntries(ctx);
    copySameAsSenses(ctx);
    const unresolved = countUnresolvedLinks(ctx);
    let added = formOfFallback ? resolveFormOf(ctx) : 0;
    // After the form-of links, which add a table's forms to its base too.
    addDegreeForms(ctx);
    addParticipleForms(ctx);
    takeReflexiveOwnForms(store);
    // After every form spelled so, which decide what has an entry of its own.
    if (!otherScript) addRedirects(ctx);
    // Once every spelling reaches its word, and before a supplement checks
    // which words have an entry.
    splitSpellingNotes(ctx, {
      nextId: store.nextId,
      insertEntry: store.insertEntry,
      insertPron: store.insertPron,
    });
    // After the split, so a form reaches the spelling's own entry (`取り`
    // the split `取る`, not `とる` with every spelling's senses); before a
    // supplement checks which words have an entry.
    if (!otherScript && formOfFallback) added += resolveRedirectedLinks(ctx);
    let orders: ReadonlyArray<ReadonlyArray<number>> = [];
    if (supplement.length > 0) {
      if (rules.supplementFirst === true) {
        snapshotForms(store);
        const first = supplementFirst(store, supplement);
        counts.supplementFirst = first.tally;
        orders = first.orders;
        writeSupplement(store, first.rest);
      } else if (rules.supplementSenses === true) {
        snapshotForms(store);
        const senses = supplementSenses(store, supplement);
        counts.supplementSenses = senses.tally;
        writeSupplement(store, senses.rest);
      } else writeSupplement(store, supplement);
    }
    const shares = addCamelMorph(store, camelMorph);
    yieldToOtherEntries(store, rules.analyzed ?? false);
    spelled.markTakenForms();
    // Then the steps that need every form in place (and `replaceGrammarWords`
    // the links, to tell which rows only the fallback added).
    sqlite.transaction(() => {
      // First: a line added to an entry is no line any more.
      addGrammarSenses(ctx, addingLines);
      // Before Wiktionary's entries the lines replace are dropped.
      copyGrammarPronunciations(ctx);
      if (rules.principalParts?.some(({ regular }) => regular.length > 0)) {
        copyEntryPrincipalParts(ctx, store.reflexiveVerbs);
      }
      copyGrammarPrincipalParts(ctx);
      replaceGrammarWords(ctx);
      replaceNumerals(ctx);
      dropUnreachedEntries(ctx);
      addUnspacedAbbreviations(ctx);
      addAbbreviations(ctx);
      store.writeFormGrammar();
      if (rules.markedForms === true) store.marks.write(ctx.optionalLetters);
      // Before the variants, which are made of the forms.
      if (rules.singleItems !== undefined) {
        separateSingleItems(ctx, rules.singleItems);
      }
      addLetterVariants(ctx);
      takeSharedSpellings(store, rules.analyzed ?? false);
      dropUnreachedEntries(ctx);
      keepReachedArchaicForms(store, ctx.optionalLetters);
      // Once each form's rows are final.
      if (rules.formLines === true) {
        writeFormPronunciations(ctx, rules.markedForms === true);
      }
    })();
    // Once no form or entry is dropped any more.
    resolveSee(ctx);
    keepShortForGlosses(store, meaningLinks);
    // Last, so no pass copies or drops them as the word's own senses.
    writeModifiers(sqlite, modifiers);
    if (rules.wordCompounds === true) {
      writeOldSenses(store, later.outOfUseEntries);
    }
    markPeople(store);
    // Every other pass is done with the entries' ids.
    sqlite.transaction(() => {
      putInSenseOrder(ctx, orders);
      putFirstSenses(ctx, files.firstSenses ?? [], rules);
    })();
    // After it, as its lines name a sense by how Wiktionary starts it.
    if (rules.meaningsFirst === true) putNotesLast(ctx);
    sqlite.run("DROP TABLE form_of_pending");
    sqlite.run("DROP TABLE form_of_sounds");
    sqlite.run("DROP VIEW lemma_rows");
    sqlite.run("DROP TABLE out_of_use");
    sqlite.run("DROP INDEX forms_entry_tmp");
    return { added, unresolved, shares };
  };

  return {
    counts,
    writeBatch,
    finish,
    /** Whether a `lookupKey` is a form of a written entry, in use. */
    hasForm: store.hasForm,
    reflexiveVerbs: store.reflexiveVerbs,
  };
};

export type Writer = ReturnType<typeof makeWriter>;
