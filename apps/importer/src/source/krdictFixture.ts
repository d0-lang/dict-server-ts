import { deflateRawSync } from "node:zlib";

/**
 * A small KRDict download for tests: LMF-shaped JSON as the site writes it
 * (a `feat` is one `{att, val}` or a list of them; a single sense is no
 * list), zipped as the site zips it.
 */

type Feat = { readonly att: string; readonly val: string };

const feat = (pairs: Readonly<Record<string, string>>) => {
  const list: Array<Feat> = Object.entries(pairs).map(([att, val]) => ({
    att,
    val,
  }));
  return { feat: list.length === 1 ? list[0]! : list };
};

export type FixtureSense = {
  readonly en?: string;
  readonly definition?: string;
};

export type FixtureEntry = {
  readonly id: string;
  readonly written: string;
  readonly variant?: string;
  readonly unit?: string;
  readonly pos?: string;
  readonly category?: string;
  readonly homonym?: string;
  readonly senses: ReadonlyArray<FixtureSense>;
};

const lexicalEntry = (entry: FixtureEntry) => {
  const senses = entry.senses.map((sense, i) => ({
    att: "id",
    val: String(i + 1),
    ...feat({ definition: "한국어 뜻풀이." }),
    Equivalent: [
      feat({ language: "일본어", lemma: "日本語", definition: "説明。" }),
      feat({
        language: "영어",
        ...(sense.en === undefined ? {} : { lemma: sense.en }),
        ...(sense.definition === undefined
          ? {}
          : { definition: sense.definition }),
      }),
    ],
  }));
  return {
    att: "id",
    val: entry.id,
    Lemma:
      entry.variant === undefined
        ? feat({ writtenForm: entry.written })
        : [
            feat({ writtenForm: entry.written }),
            feat({ variant: entry.variant }),
          ],
    ...(senses.length === 0
      ? {}
      : { Sense: senses.length === 1 ? senses[0] : senses }),
    ...feat({
      homonym_number: entry.homonym ?? "0",
      lexicalUnit: entry.unit ?? "단어",
      ...(entry.pos === undefined ? {} : { partOfSpeech: entry.pos }),
      ...(entry.category === undefined
        ? {}
        : { semanticCategory: entry.category }),
    }),
  };
};

/** One of the download's JSON files. */
export const krdictJson = (entries: ReadonlyArray<FixtureEntry>) => ({
  LexicalResource: {
    GlobalInformation: feat({
      label: "한국어기초사전 - 국립국어원 제공",
      creationDate: "2026/11/19 12:39:11",
    }),
    Lexicon: { LexicalEntry: entries.map(lexicalEntry) },
  },
});

const u16 = (n: number) => [n & 0xff, (n >>> 8) & 0xff];
const u32 = (n: number) => [...u16(n & 0xffff), ...u16(n >>> 16)];

/**
 * A zip of the files, deflated, as `zipFiles` reads it. With `zip64`, the
 * directory gives each file's sizes in a zip64 extra field, as for a file
 * of 4 GiB or more (Tēzaurs' word forms). `comment` ends the archive.
 */
export const makeZip = (
  files: ReadonlyArray<{ readonly name: string; readonly text: string }>,
  {
    zip64 = false,
    comment = new Uint8Array(),
  }: { readonly zip64?: boolean; readonly comment?: Uint8Array } = {},
): Uint8Array => {
  const local: Array<number> = [];
  const directory: Array<number> = [];
  for (const file of files) {
    const name = [...new TextEncoder().encode(file.name)];
    const raw = new TextEncoder().encode(file.text);
    const data = [...deflateRawSync(raw)];
    const crc = Bun.hash.crc32(raw);
    const offset = local.length;
    const u64 = (n: number) => [...u32(n), ...u32(0)];
    const extra = zip64
      ? [...u16(1), ...u16(16), ...u64(raw.length), ...u64(data.length)]
      : [];
    const common = [
      ...u16(zip64 ? 45 : 20), // version needed
      ...u16(0x0800), // UTF-8 names
      ...u16(8), // deflated
      ...u32(0), // time and date
      ...u32(crc),
      ...u32(zip64 ? 0xffffffff : data.length),
      ...u32(zip64 ? 0xffffffff : raw.length),
      ...u16(name.length),
    ];
    local.push(
      ...u32(0x04034b50),
      ...common,
      ...u16(extra.length),
      ...name,
      ...extra,
      ...data,
    );
    directory.push(
      ...u32(0x02014b50),
      ...u16(zip64 ? 45 : 20), // made by
      ...common,
      ...u16(extra.length),
      ...u16(0), // comment
      ...u16(0), // disk
      ...u16(0), // internal attributes
      ...u32(0), // external attributes
      ...u32(offset),
      ...name,
      ...extra,
    );
  }
  const end = [
    ...u32(0x06054b50),
    ...u16(0),
    ...u16(0),
    ...u16(files.length),
    ...u16(files.length),
    ...u32(directory.length),
    ...u32(local.length),
    ...u16(comment.length),
  ];
  return new Uint8Array([...local, ...directory, ...end, ...comment]);
};
