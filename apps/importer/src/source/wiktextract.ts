import { Exit, Schema } from "effect";
import { withoutLeakedTags } from "./leakedTags.ts";

/**
 * The subset of a raw wiktextract JSONL line the importer reads. Unknown keys
 * are ignored and almost everything is optional, because the raw English
 * Wiktionary dump is very uneven (see https://kaikki.org/dictionary/rawdata.html
 * and the wiktextract README for the full shape).
 */

const Tags = Schema.optionalKey(Schema.Array(Schema.String));

/** Wiktionary category names; only read to check a tag (`leakedTags.ts`). */
const Categories = Schema.optionalKey(Schema.Array(Schema.Unknown));

const WordLink = Schema.Struct({
  word: Schema.String,
});

export const WiktextractSense = Schema.Struct({
  /** The path from the top parent gloss down to this sense. */
  glosses: Schema.optionalKey(Schema.Array(Schema.String)),
  /** Same path with its labels, like "(obsolete) ...", when any level has one. */
  raw_glosses: Schema.optionalKey(Schema.Array(Schema.String)),
  tags: Tags,
  categories: Categories,
  /** `[text, target]` pairs for the whole path; targets look like `dom#Polish`. */
  links: Schema.optionalKey(Schema.Array(Schema.Array(Schema.String))),
  /** `form-of` senses point at their lemma here ("domu" -> "dom"). */
  form_of: Schema.optionalKey(Schema.Array(WordLink)),
  /** `alt-of` senses point at the main spelling here. */
  alt_of: Schema.optionalKey(Schema.Array(WordLink)),
  /**
   * Words the sense sends the reader to, written by our own readers
   * (Tēzaurs' "Uzacis"); wiktextract has no such key.
   */
  see: Schema.optionalKey(Schema.Array(Schema.String)),
  /** The templates of its notes; `+obj` names the preposition it takes (`prepositionNotes.ts`). */
  info_templates: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        name: Schema.optionalKey(Schema.String),
        args: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)),
      }),
    ),
  ),
  /** Sentences that show the sense in use; read only where the pair keeps them (`Pair.examples`). */
  examples: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        text: Schema.optionalKey(Schema.String),
        translation: Schema.optionalKey(Schema.String),
        /** `quotation` from a book, or an `example` written for the entry. */
        type: Schema.optionalKey(Schema.String),
        /** The work a quotation is from. */
        ref: Schema.optionalKey(Schema.String),
      }),
    ),
  ),
});
export type WiktextractSense = typeof WiktextractSense.Type;

export const WiktextractForm = Schema.Struct({
  form: Schema.String,
  tags: Tags,
  source: Schema.optionalKey(Schema.String),
  /** Readings over the form's kanji, as `[base, kana]` pairs (Japanese `[["食", "た"]]` for `食べる`). */
  ruby: Schema.optionalKey(Schema.Array(Schema.Array(Schema.String))),
});
export type WiktextractForm = typeof WiktextractForm.Type;

export const WiktextractSound = Schema.Struct({
  ipa: Schema.optionalKey(Schema.String),
  ogg_url: Schema.optionalKey(Schema.String),
  mp3_url: Schema.optionalKey(Schema.String),
  tags: Tags,
  /** Regional variant label, e.g. "Central Greater Poland". */
  note: Schema.optionalKey(Schema.String),
  /** What the sound before it spells, in kana (Japanese `そと` after `[so̞to̞]`). */
  other: Schema.optionalKey(Schema.String),
  /** A Chinese romanization or IPA (`shuō (shuo¹)`), the kind in `tags` (`Pinyin`). */
  zh_pron: Schema.optionalKey(Schema.String),
});
export type WiktextractSound = typeof WiktextractSound.Type;

export const WiktextractEntry = Schema.Struct({
  word: Schema.String,
  pos: Schema.String,
  lang_code: Schema.String,
  /** Tags of the whole word; most languages put its gender on the senses instead. */
  tags: Tags,
  etymology_number: Schema.optionalKey(
    Schema.Union([Schema.Number, Schema.String]),
  ),
  senses: Schema.optionalKey(Schema.Array(WiktextractSense)),
  categories: Categories,
  forms: Schema.optionalKey(Schema.Array(WiktextractForm)),
  /** A soft redirect's targets: the page only points at these words (Japanese kana -> kanji). */
  redirects: Schema.optionalKey(Schema.Array(Schema.String)),
  sounds: Schema.optionalKey(Schema.Array(WiktextractSound)),
  /** The etymology's templates (`compound`, `af`: `Recht` + `-s-` + `Form`). */
  etymology_templates: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        name: Schema.String,
        args: Schema.optionalKey(Schema.Unknown),
      }),
    ),
  ),
  /** The headword line's templates (`ja-verb-suru` for a Japanese する-verb). */
  head_templates: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        name: Schema.String,
        args: Schema.optionalKey(Schema.Unknown),
        /** The line as readers see it (`fin m or (archaic) f (plural fines)`). */
        expansion: Schema.optionalKey(Schema.String),
      }),
    ),
  ),
  /**
   * Not wiktextract's: the page of another dictionary the line comes from
   * (Tēzaurs' `https://tezaurs.lv/runāt:1`), stored whole as the entry's page.
   */
  page_url: Schema.optionalKey(Schema.String),
});
export type WiktextractEntry = typeof WiktextractEntry.Type;

const decodeEntry = Schema.decodeUnknownExit(WiktextractEntry);

/**
 * Cheap pre-filter on the raw line before `JSON.parse`. The full dump is
 * ~25 GB of JSON for every language; parsing only lines that mention the
 * language code is what makes streaming it practical. A match is only a
 * candidate: nested translation lists also contain `lang_code`, so the
 * top-level field is checked again after parsing.
 */
const lineMayBeLanguage = (line: string, langCode: string): boolean =>
  line.includes(`"lang_code": "${langCode}"`) ||
  line.includes(`"lang_code":"${langCode}"`);

const parseJson = (line: string): { readonly ok: boolean; value?: unknown } => {
  try {
    return { ok: true, value: JSON.parse(line) };
  } catch {
    return { ok: false };
  }
};

/**
 * One raw line: its entry when it belongs to `langCode`, `"other-language"`
 * when it doesn't, or `"invalid"` when it can't be parsed or decoded.
 */
export const parseLine = (
  line: string,
  langCode: string,
): WiktextractEntry | "other-language" | "invalid" => {
  if (!lineMayBeLanguage(line, langCode)) return "other-language";
  const json = parseJson(line);
  if (!json.ok) return "invalid";
  const value = json.value;
  if (
    typeof value !== "object" ||
    value === null ||
    (value as { lang_code?: unknown }).lang_code !== langCode
  ) {
    return "other-language"; // the code only appeared nested (e.g. in translations)
  }
  const decoded = decodeEntry(value);
  return Exit.isSuccess(decoded) ? withoutLeakedTags(decoded.value) : "invalid";
};

/** The names of a line's or sense's categories (wiktextract gives strings or `{ name }`). */
export const categoryNames = (raw: {
  readonly categories?: ReadonlyArray<unknown> | undefined;
}): ReadonlyArray<string> =>
  (raw.categories ?? []).flatMap((category) =>
    typeof category === "string"
      ? [category]
      : typeof category === "object" &&
          category !== null &&
          "name" in category &&
          typeof category.name === "string"
        ? [category.name]
        : [],
  );
