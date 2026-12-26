import { assert, describe, it } from "@effect/vitest";
import { Database } from "bun:sqlite";
import { Effect } from "effect";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { importWiktextract } from "./Importer.ts";

/** Trimmed Japanese lines, as the dump writes them. */
const LINES = [
  {
    word: "捏造",
    pos: "noun",
    forms: [
      {
        form: "捏造",
        ruby: [
          ["捏", "ねつ"],
          ["造", "ぞう"],
        ],
        tags: ["canonical"],
      },
    ],
    senses: [{ glosses: ["fabrication"] }],
  },
  {
    word: "捏造",
    pos: "verb",
    head_templates: [{ name: "ja-verb-suru" }],
    forms: [
      {
        form: "捏造する",
        ruby: [
          ["捏", "ねつ"],
          ["造", "ぞう"],
        ],
        tags: ["canonical"],
      },
      { form: "捏造した", tags: ["past"], source: "conjugation" },
      {
        form: "ねつぞうした",
        tags: ["past", "hiragana"],
        source: "conjugation",
      },
    ],
    senses: [{ glosses: ["to fabricate"] }],
  },
  { word: "ねつぞう", pos: "soft-redirect", redirects: ["捏造"] },
  {
    word: "カール",
    pos: "verb",
    head_templates: [{ name: "ja-verb-suru" }],
    // Wiktionary's tables of katakana する-verbs leave out the word.
    forms: [
      { form: "し", tags: ["continuative"], source: "conjugation" },
      { form: "しろ", tags: ["imperative"], source: "conjugation" },
    ],
    senses: [{ glosses: ["to curl"] }],
  },
  { word: "は", pos: "particle", senses: [{ glosses: ["topic marker"] }] },
  {
    word: "は",
    pos: "syllable",
    senses: [{ glosses: ["The hiragana syllable は (ha)."] }],
  },
  {
    word: "ふ",
    pos: "suffix",
    forms: [{ form: "は", tags: ["imperfective"], source: "conjugation" }],
    senses: [
      {
        glosses: ["expresses repetition of an action"],
        tags: ["morpheme"],
      },
    ],
  },
  { word: "き", pos: "particle", senses: [{ glosses: ["marks a reason"] }] },
  {
    word: "き",
    pos: "suffix",
    senses: [
      {
        glosses: ["Indicates past tense: -ed"],
        tags: ["Classical", "Japanese", "morpheme"],
      },
    ],
  },
  // A kana page gathering words read alike, each sense noting its spellings.
  {
    word: "とる",
    pos: "verb",
    forms: [
      { form: "取る", tags: ["alternative", "kanji"] },
      { form: "撮る", tags: ["alternative", "kanji"] },
      { form: "採る", tags: ["alternative", "kanji"] },
    ],
    senses: [
      { glosses: ["取る: to take"] },
      { glosses: ["撮る: to photograph"] },
      { glosses: ["採る, 取る: to adopt"] },
      {
        glosses: ["to get", "取る: to get hold of", "採る: to get from nature"],
      },
    ],
  },
  // A spelling that is another word and a particle (方 + に).
  { word: "方", pos: "noun", senses: [{ glosses: ["direction"] }] },
  {
    word: "まさに",
    pos: "adv",
    forms: [
      { form: "正に", tags: ["alternative", "kanji"] },
      { form: "方に", tags: ["alternative", "kanji"] },
    ],
    senses: [{ glosses: ["正に, 方に: exactly"] }],
  },
  // A name's spellings are names of their own.
  {
    word: "ひろし",
    pos: "name",
    forms: [{ form: "博", tags: ["alternative", "kanji"] }],
    senses: [{ glosses: ["博: a male given name"] }],
  },
  // Pages for conjugated forms, glossed only as the form of a verb.
  {
    word: "付ける",
    pos: "verb",
    forms: [{ form: "つける", tags: ["hiragana"] }],
    senses: [{ glosses: ["to attach"] }],
  },
  {
    word: "付けた",
    pos: "verb",
    senses: [
      {
        glosses: ["past tense and perfective aspect of 付ける (tsukeru)"],
        links: [
          ["past tense", "past tense"],
          ["付ける", "付ける#Japanese"],
        ],
      },
    ],
  },
  // A form of a word whose kanji page only sends the reader to its kana.
  { word: "あげる", pos: "verb", senses: [{ glosses: ["to raise"] }] },
  { word: "上げる", pos: "soft-redirect", redirects: ["あげる"] },
  {
    word: "上げ",
    pos: "verb",
    senses: [
      {
        glosses: [
          "imperfective and stem (or continuative) forms of 上げる (ageru)",
        ],
        links: [["上げる", "上げる#Japanese"]],
      },
    ],
  },
  // A word spelled alike keeps its entry beside the verb's form.
  { word: "上げ", pos: "noun", senses: [{ glosses: ["a raise"] }] },
  // One kana page for two verbs, each with its own kanji.
  {
    word: "もちかえる",
    pos: "verb",
    etymology_number: 1,
    forms: [{ form: "持ち替える", tags: ["alternative", "kanji"] }],
    senses: [{ glosses: ["to shift from one hand to the other"] }],
  },
  {
    word: "もちかえる",
    pos: "verb",
    etymology_number: 2,
    forms: [{ form: "持ち帰る", tags: ["alternative", "kanji"] }],
    senses: [{ glosses: ["to take home"] }],
  },
  { word: "持ち帰る", pos: "soft-redirect", redirects: ["もちかえる"] },
  // A page in kana that lists no kanji.
  { word: "どこ", pos: "pron", senses: [{ glosses: ["where"] }] },
  { word: "何処", pos: "soft-redirect", redirects: ["どこ"] },
  // A form of a spelling the notes of a kana page give an entry (取る of とる).
  { word: "取る", pos: "soft-redirect", redirects: ["とる"] },
  {
    word: "取り",
    pos: "verb",
    senses: [
      {
        glosses: ["stem or continuative form of 取る (toru)"],
        links: [["取る", "取る#Japanese"]],
      },
    ],
  },
].map((line) => JSON.stringify({ lang_code: "ja", ...line }));

/** Trimmed JMdict entries, as `JMdict_e` writes them. */
const JMDICT = `<!-- JMdict created: 2026-11-30 -->
<JMdict>
<entry>
<ent_seq>1</ent_seq>
<k_ele>
<keb>捏造</keb>
</k_ele>
<r_ele>
<reb>ねつぞう</reb>
</r_ele>
<sense>
<pos>&n;</pos>
<gloss>fabrication (JMdict)</gloss>
</sense>
</entry>
<entry>
<ent_seq>1533020</ent_seq>
<k_ele>
<keb>滅法</keb>
</k_ele>
<r_ele>
<reb>めっぽう</reb>
</r_ele>
<sense>
<pos>&adv;</pos>
<misc>&uk;</misc>
<gloss>extraordinarily</gloss>
<gloss>extremely</gloss>
</sense>
<sense>
<misc>&arch;</misc>
<gloss>an old sense</gloss>
</sense>
</entry>
<entry>
<ent_seq>3</ent_seq>
<k_ele>
<keb>此れは</keb>
</k_ele>
<r_ele>
<reb>これは</reb>
</r_ele>
<sense>
<pos>&exp;</pos>
<misc>&uk;</misc>
<gloss>this is</gloss>
</sense>
</entry>
<entry>
<ent_seq>4</ent_seq>
<k_ele>
<keb>捏造は</keb>
</k_ele>
<r_ele>
<reb>ねつぞうは</reb>
</r_ele>
<sense>
<pos>&exp;</pos>
<gloss>the fabrication is</gloss>
</sense>
</entry>
<entry>
<ent_seq>5</ent_seq>
<r_ele>
<reb>フッ</reb>
</r_ele>
<sense>
<pos>&int;</pos>
<gloss>hah (derisively)</gloss>
</sense>
</entry>
<entry>
<ent_seq>6</ent_seq>
<k_ele>
<keb>苦蘇</keb>
</k_ele>
<r_ele>
<reb>くっそ</reb>
</r_ele>
<sense>
<pos>&n;</pos>
<gloss>a medicinal plant</gloss>
</sense>
</entry>
<entry>
<ent_seq>7</ent_seq>
<k_ele>
<keb>物がある</keb>
</k_ele>
<r_ele>
<reb>ものがある</reb>
</r_ele>
<sense>
<pos>&exp;</pos>
<pos>&v5r;</pos>
<misc>&uk;</misc>
<gloss>to be the case that</gloss>
</sense>
</entry>
<entry>
<ent_seq>8</ent_seq>
<k_ele>
<keb>鼻</keb>
</k_ele>
<r_ele>
<reb>はな</reb>
</r_ele>
<sense>
<pos>&n;</pos>
<gloss>nose</gloss>
</sense>
</entry>
<entry>
<ent_seq>9</ent_seq>
<k_ele>
<keb>綺麗</keb>
</k_ele>
<r_ele>
<reb>きれい</reb>
</r_ele>
<sense>
<pos>&adj-na;</pos>
<pos>&n;</pos>
<gloss>pretty</gloss>
</sense>
</entry>
<entry>
<ent_seq>1715390</ent_seq>
<k_ele>
<keb>安全</keb>
</k_ele>
<r_ele>
<reb>あんぜん</reb>
</r_ele>
<sense>
<pos>&n;</pos>
<pos>&adj-na;</pos>
<gloss>safety</gloss>
<gloss>security</gloss>
</sense>
</entry>
<entry>
<ent_seq>10</ent_seq>
<k_ele>
<keb>上手</keb>
</k_ele>
<r_ele>
<reb>じょうず</reb>
</r_ele>
<r_ele>
<reb>うわて</reb>
</r_ele>
<sense>
<stagr>じょうず</stagr>
<pos>&adj-na;</pos>
<gloss>skillful</gloss>
</sense>
<sense>
<stagr>うわて</stagr>
<pos>&n;</pos>
<gloss>upper part</gloss>
</sense>
</entry>
<entry>
<ent_seq>11</ent_seq>
<k_ele>
<keb>酢烏賊</keb>
</k_ele>
<k_ele>
<keb>酢イカ</keb>
</k_ele>
<r_ele>
<reb>すいか</reb>
</r_ele>
<sense>
<pos>&n;</pos>
<gloss>vinegared squid</gloss>
</sense>
<sense>
<stagk>酢イカ</stagk>
<pos>&n;</pos>
<gloss>a sweet of dried squid</gloss>
</sense>
</entry>
<entry>
<ent_seq>12</ent_seq>
<k_ele>
<keb>甲字</keb>
</k_ele>
<k_ele>
<keb>乙字</keb>
</k_ele>
<r_ele>
<reb>こうじ</reb>
</r_ele>
<sense>
<pos>&n;</pos>
<gloss>a shared sense</gloss>
</sense>
<sense>
<stagk>甲字</stagk>
<pos>&n;</pos>
<gloss>a sense of the first spelling only</gloss>
</sense>
</entry>
<entry>
<ent_seq>13</ent_seq>
<k_ele>
<keb>丙字</keb>
</k_ele>
<k_ele>
<keb>丁字</keb>
</k_ele>
<r_ele>
<reb>へいじ</reb>
<re_restr>丙字</re_restr>
</r_ele>
<r_ele>
<reb>ていじ</reb>
<re_restr>丁字</re_restr>
</r_ele>
<sense>
<pos>&n;</pos>
<gloss>a sense of both</gloss>
</sense>
<sense>
<stagr>へいじ</stagr>
<pos>&n;</pos>
<gloss>a sense of the reading へいじ</gloss>
</sense>
</entry>
<entry>
<ent_seq>14</ent_seq>
<r_ele>
<reb>はき</reb>
</r_ele>
<sense>
<pos>&adv;</pos>
<gloss>briskly</gloss>
</sense>
</entry>
<entry>
<ent_seq>15</ent_seq>
<k_ele>
<keb>戊字</keb>
</k_ele>
<k_ele>
<keb>己字</keb>
</k_ele>
<r_ele>
<reb>ぼじ</reb>
</r_ele>
<r_ele>
<reb>ぼあ</reb>
<re_restr>戊字</re_restr>
</r_ele>
<r_ele>
<reb>きあ</reb>
<re_restr>己字</re_restr>
</r_ele>
<sense>
<pos>&n;</pos>
<gloss>a sense of every reading</gloss>
</sense>
<sense>
<stagr>ぼあ</stagr>
<stagr>きあ</stagr>
<pos>&n;</pos>
<gloss>a sense of two readings</gloss>
</sense>
</entry>
<entry>
<ent_seq>16</ent_seq>
<k_ele>
<keb>庚獣</keb>
</k_ele>
<r_ele>
<reb>こうじゅう</reb>
</r_ele>
<r_ele>
<reb>ケモノ</reb>
<re_nokanji/>
</r_ele>
<sense>
<pos>&n;</pos>
<gloss>beast</gloss>
</sense>
<sense>
<stagr>ケモノ</stagr>
<pos>&n;</pos>
<gloss>animal with human characteristics</gloss>
</sense>
</entry>
<entry>
<ent_seq>1457320</ent_seq>
<k_ele>
<keb>屯</keb>
<ke_inf>&ateji;</ke_inf>
<ke_inf>&rK;</ke_inf>
</k_ele>
<k_ele>
<keb>噸</keb>
<ke_inf>&ateji;</ke_inf>
<ke_inf>&rK;</ke_inf>
</k_ele>
<r_ele>
<reb>トン</reb>
<re_pri>ichi1</re_pri>
</r_ele>
<sense>
<pos>&n;</pos>
<misc>&uk;</misc>
<gloss>ton</gloss>
</sense>
</entry>
<entry>
<ent_seq>1113160</ent_seq>
<r_ele>
<reb>ブーム</reb>
</r_ele>
<sense>
<pos>&n;</pos>
<pos>&n-suf;</pos>
<gloss>boom</gloss>
<gloss>craze</gloss>
</sense>
<sense>
<pos>&n;</pos>
<gloss>boom (of a boat)</gloss>
</sense>
</entry>
</JMdict>
`;

const imported = Effect.acquireRelease(
  Effect.promise(() => mkdtemp(join(tmpdir(), "dict-ja-"))),
  (dir) => Effect.promise(() => rm(dir, { recursive: true, force: true })),
).pipe(
  Effect.flatMap((dir) =>
    Effect.gen(function* () {
      const input = join(dir, "ja.jsonl");
      const jmdict = join(dir, "JMdict_e");
      const out = join(dir, "ja.sqlite");
      yield* Effect.promise(() => writeFile(input, LINES.join("\n") + "\n"));
      yield* Effect.promise(() => writeFile(jmdict, JMDICT));
      yield* importWiktextract({ lang: "ja", input, jmdict, out, grammar: [] });
      return new Database(out, { readonly: true });
    }),
  ),
);

const entriesOf = (db: Database, form: string) =>
  db
    .query<{ lemma: string; pos: string; reading: string | null }, [string]>(
      `SELECT e.lemma, e.pos, p.value AS reading FROM forms f
       JOIN entries e ON e.id = f.entry_id
       LEFT JOIN pronunciations p ON p.entry_id = e.id AND p.kind = 'reading'
       WHERE f.form = ? ORDER BY e.id`,
    )
    .all(form);

describe("Japanese import", () => {
  it.effect(
    "shows a する-verb with する, found by the bare word and its kana",
    () =>
      Effect.gen(function* () {
        const db = yield* imported;
        const verb = {
          lemma: "捏造する",
          pos: "VERB",
          reading: "ねつぞうする",
        };
        const noun = { lemma: "捏造", pos: "NOUN", reading: "ねつぞう" };
        assert.deepStrictEqual(entriesOf(db, "捏造"), [noun, verb]);
        assert.deepStrictEqual(entriesOf(db, "ねつぞう"), [noun, verb]);
        assert.deepStrictEqual(entriesOf(db, "ねつぞうした"), [verb]);
      }).pipe(Effect.scoped),
  );

  it.effect(
    "makes a page that only names a verb's form a form of the verb (付けた, 上げ)",
    () =>
      Effect.gen(function* () {
        const db = yield* imported;
        assert.deepStrictEqual(entriesOf(db, "付けた"), [
          { lemma: "付ける", pos: "VERB", reading: null },
        ]);
        // 上げる is only a soft redirect to あげる; the noun stays.
        assert.deepStrictEqual(
          entriesOf(db, "上げ").map((entry) => `${entry.lemma} ${entry.pos}`),
          ["あげる VERB", "上げ NOUN"],
        );
        // The spelling's own entry, without the other spellings' senses.
        assert.deepStrictEqual(
          entriesOf(db, "取り").map((entry) => entry.lemma),
          ["取る"],
        );
        const senses = db
          .query<{ glosses: string }, [string]>(
            `SELECT s.glosses FROM forms f JOIN senses s ON s.entry_id = f.entry_id
             WHERE f.form = ?`,
          )
          .all("取り")
          .map((row) => JSON.parse(row.glosses).join(" | "));
        assert.notInclude(senses, "to photograph");
      }).pipe(Effect.scoped),
  );

  it.effect("opens the verb that lists the spelling (持ち帰る)", () =>
    Effect.gen(function* () {
      const db = yield* imported;
      const glosses = (form: string) =>
        db
          .query<{ glosses: string }, [string]>(
            `SELECT DISTINCT s.glosses FROM forms f
             JOIN senses s ON s.entry_id = f.entry_id WHERE f.form = ?`,
          )
          .all(form)
          .map((row) => JSON.parse(row.glosses).join(" | "));
      assert.deepStrictEqual(glosses("持ち帰る"), ["to take home"]);
      assert.deepStrictEqual(glosses("何処"), ["where"]);
    }).pipe(Effect.scoped),
  );

  it.effect("drops table forms that leave out the word (し of カール)", () =>
    Effect.gen(function* () {
      const db = yield* imported;
      assert.deepStrictEqual(entriesOf(db, "し"), []);
      assert.deepStrictEqual(entriesOf(db, "カール"), [
        { lemma: "カールする", pos: "VERB", reading: null },
      ]);
    }).pipe(Effect.scoped),
  );

  it.effect("leaves out kana letters, suffix tables and Classical senses", () =>
    Effect.gen(function* () {
      const db = yield* imported;
      assert.deepStrictEqual(entriesOf(db, "は"), [
        { lemma: "は", pos: "PART", reading: null },
      ]);
      // The Classical past `き` would only stay if `き` had no other entry.
      assert.deepStrictEqual(entriesOf(db, "き"), [
        { lemma: "き", pos: "PART", reading: null },
      ]);
    }).pipe(Effect.scoped),
  );

  it.effect(
    "gives a spelling a kana word's notes name its own senses (採る of とる)",
    () =>
      Effect.gen(function* () {
        const db = yield* imported;
        const sensesOf = (form: string) =>
          db
            .query<{ glosses: string }, [string]>(
              `SELECT s.glosses FROM forms f JOIN senses s ON s.entry_id = f.entry_id
               WHERE f.form = ? ORDER BY f.entry_id, s.idx`,
            )
            .all(form)
            .map((row) => JSON.parse(row.glosses).join(" | "));
        assert.deepStrictEqual(entriesOf(db, "撮る"), [
          { lemma: "撮る", pos: "VERB", reading: "とる" },
        ]);
        assert.deepStrictEqual(sensesOf("撮る"), ["to photograph"]);
        assert.deepStrictEqual(sensesOf("採る"), [
          "to adopt",
          "to get | to get from nature",
        ]);
        assert.deepStrictEqual(sensesOf("取る"), [
          "to take",
          "to adopt",
          "to get | to get hold of",
        ]);
        // The kana word keeps the notes, which tell its spellings apart.
        assert.deepStrictEqual(sensesOf("とる"), [
          "取る: to take",
          "撮る: to photograph",
          "採る, 取る: to adopt",
          "to get | 取る: to get hold of | 採る: to get from nature",
        ]);
        // 方に would take the click from 方; 正に is a word of its own.
        assert.deepStrictEqual(entriesOf(db, "方に"), [
          { lemma: "まさに", pos: "ADV", reading: null },
        ]);
        assert.deepStrictEqual(entriesOf(db, "正に"), [
          { lemma: "正に", pos: "ADV", reading: "まさに" },
        ]);
        assert.deepStrictEqual(
          entriesOf(db, "博").map((entry) => entry.lemma),
          ["ひろし"],
        );
      }).pipe(Effect.scoped),
  );

  it.effect("fills Wiktionary's gaps from JMdict, credited to its page", () =>
    Effect.gen(function* () {
      const db = yield* imported;
      // Wiktionary has the word: JMdict adds nothing to it.
      assert.deepStrictEqual(
        entriesOf(db, "捏造").map((entry) => entry.lemma),
        ["捏造", "捏造する"],
      );
      // A word it lacks, without its out-of-use sense, linked to its page.
      assert.deepStrictEqual(entriesOf(db, "滅法"), [
        { lemma: "滅法", pos: "ADV", reading: "めっぽう" },
      ]);
      const meppou = db
        .query<{ pages: string; glosses: string }, []>(
          `SELECT e.pages, group_concat(s.glosses, ' ') AS glosses
           FROM entries e JOIN senses s ON s.entry_id = e.id
           WHERE e.lemma = '滅法' GROUP BY e.id`,
        )
        .get()!;
      assert.deepStrictEqual(JSON.parse(meppou.pages), [
        "https://www.edrdg.org/jmwsgi/entr.py?svc=jmdict&q=1533020",
      ]);
      assert.strictEqual(meppou.glosses, '["extraordinarily; extremely"]');
      // A kana word of its own, an interjection.
      assert.deepStrictEqual(entriesOf(db, "フッ"), [
        { lemma: "フッ", pos: "INTJ", reading: null },
      ]);
      // A kanji word is not found by its reading.
      assert.deepStrictEqual(entriesOf(db, "苦蘇").length, 1);
      assert.deepStrictEqual(entriesOf(db, "くっそ"), []);
      // Particles strung together, and a word with a particle, are left out.
      assert.deepStrictEqual(entriesOf(db, "此れは"), []);
      assert.deepStrictEqual(entriesOf(db, "捏造は"), []);
      // An expression usually written in kana, whatever else it is.
      assert.deepStrictEqual(entriesOf(db, "物がある"), []);
      // A reading that starts like a particle (`は`) is no particle.
      assert.deepStrictEqual(entriesOf(db, "鼻"), [
        { lemma: "鼻", pos: "NOUN", reading: "はな" },
      ]);
      const sensesOf = (lemma: string) =>
        db
          .query<{ glosses: string }, [string]>(
            `SELECT s.glosses FROM senses s JOIN entries e ON e.id = s.entry_id
             WHERE e.lemma = ? ORDER BY s.idx`,
          )
          .all(lemma)
          .map((row) => JSON.parse(row.glosses)[0]);
      // A katakana word with only rare kanji is its katakana, the kanji
      // its forms.
      assert.deepStrictEqual(entriesOf(db, "トン"), [
        { lemma: "トン", pos: "NOUN", reading: null },
      ]);
      assert.deepStrictEqual(entriesOf(db, "噸"), entriesOf(db, "トン"));
      // `n` with `n-suf` is a noun: a kana word keeps it, and the sense is
      // a suffix's besides (`also_pos`).
      assert.deepStrictEqual(sensesOf("ブーム"), [
        "boom; craze",
        "boom (of a boat)",
      ]);
      assert.deepStrictEqual(
        db
          .query<{ alsoPos: string | null }, []>(
            `SELECT s.also_pos AS alsoPos FROM senses s JOIN entries e ON e.id = s.entry_id
             WHERE e.lemma = 'ブーム' ORDER BY s.idx`,
          )
          .all(),
        [{ alsoPos: '["suffix"]' }, { alsoPos: null }],
      );
      // `adj-na` with `n` is a な-adjective.
      assert.deepStrictEqual(
        db
          .query<{ pos: string; features: string }, []>(
            "SELECT pos, features FROM entries WHERE lemma = '綺麗'",
          )
          .all(),
        [{ pos: "ADJ", features: "AdjClass=Na" }],
      );
      // `n` before `adj-na` is a noun, also a な-adjective.
      assert.deepStrictEqual(
        db
          .query<{ pos: string; features: string | null; alsoPos: string }, []>(
            `SELECT e.pos, e.features, s.also_pos AS alsoPos
             FROM entries e JOIN senses s ON s.entry_id = e.id
             WHERE e.lemma = '安全'`,
          )
          .all(),
        [{ pos: "NOUN", features: null, alsoPos: '["adj"]' }],
      );
      // A sense limited to one reading is an entry of that reading.
      assert.deepStrictEqual(entriesOf(db, "上手"), [
        { lemma: "上手", pos: "ADJ", reading: "じょうず" },
        { lemma: "上手", pos: "NOUN", reading: "うわて" },
      ]);
      // A sense limited to one spelling is that spelling's, beside the
      // senses of every spelling.
      assert.deepStrictEqual(sensesOf("酢烏賊"), ["vinegared squid"]);
      assert.deepStrictEqual(sensesOf("酢イカ"), [
        "vinegared squid",
        "a sweet of dried squid",
      ]);
      // Limited to the headword: another spelling doesn't show it.
      assert.deepStrictEqual(sensesOf("甲字"), [
        "a shared sense",
        "a sense of the first spelling only",
      ]);
      assert.deepStrictEqual(sensesOf("乙字"), ["a shared sense"]);
      // A sense of one reading is no sense of a spelling read otherwise.
      assert.deepStrictEqual(entriesOf(db, "丙字"), [
        { lemma: "丙字", pos: "NOUN", reading: "へいじ" },
      ]);
      assert.deepStrictEqual(sensesOf("丙字"), [
        "a sense of both",
        "a sense of the reading へいじ",
      ]);
      assert.deepStrictEqual(entriesOf(db, "丁字"), [
        { lemma: "丁字", pos: "NOUN", reading: "ていじ" },
      ]);
      assert.deepStrictEqual(sensesOf("丁字"), ["a sense of both"]);
      // A sense of two readings, each of one spelling: each spelling shows
      // its own.
      const readingsOf = (lemma: string) =>
        db
          .query<{ value: string }, [string]>(
            `SELECT DISTINCT p.value FROM pronunciations p
             JOIN entries e ON e.id = p.entry_id WHERE e.lemma = ? ORDER BY 1`,
          )
          .all(lemma)
          .map((row) => row.value);
      assert.deepStrictEqual(readingsOf("戊字"), ["ぼあ", "ぼじ"]);
      assert.deepStrictEqual(readingsOf("己字"), ["きあ", "ぼじ"]);
      // A reading no kanji spelling has, with a sense of its own: a word of
      // its own, the kanji word without that sense.
      assert.deepStrictEqual(sensesOf("庚獣"), ["beast"]);
      assert.deepStrictEqual(sensesOf("ケモノ"), [
        "animal with human characteristics",
      ]);
      // A kana word that starts like a particle (`は` + `き`) is a word.
      assert.deepStrictEqual(entriesOf(db, "はき"), [
        { lemma: "はき", pos: "ADV", reading: null },
      ]);
      assert.deepStrictEqual(
        entriesOf(db, "乙字").map((entry) => entry.lemma),
        ["乙字"],
      );
      // The file's date is kept.
      assert.deepStrictEqual(
        db.query("SELECT value FROM meta WHERE key = 'jmdict'").get(),
        { value: "2026-11-30" },
      );
    }).pipe(Effect.scoped),
  );
});
