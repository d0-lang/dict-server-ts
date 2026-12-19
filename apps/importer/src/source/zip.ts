import { inflateRawSync } from "node:zlib";

/**
 * The files of a zip archive, stored or deflated (KRDict's download): enough
 * of the format for one archive of plain files, no zip64, no encryption.
 */

export type ZipFile = {
  readonly name: string;
  /** The file's bytes, inflated when read. */
  readonly bytes: () => Uint8Array;
};

const END_OF_DIRECTORY = 0x06054b50;
const DIRECTORY_ENTRY = 0x02014b50;
const LOCAL_HEADER = 0x04034b50;

const STORED = 0;
const DEFLATED = 8;

/** The archive's files in its directory's order; throws on anything else than a plain zip. */
export const zipFiles = (zip: Uint8Array): ReadonlyArray<ZipFile> => {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  // The end record is the last thing in the file, before a comment of at most 64 KiB.
  let end = -1;
  for (
    let at = zip.length - 22;
    at >= Math.max(0, zip.length - 22 - 0xffff);
    at--
  ) {
    if (view.getUint32(at, true) === END_OF_DIRECTORY) {
      end = at;
      break;
    }
  }
  if (end < 0) throw new Error("no zip archive (no end of central directory)");
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const files: Array<ZipFile> = [];
  const text = new TextDecoder();
  for (let i = 0; i < count; i++) {
    if (view.getUint32(at, true) !== DIRECTORY_ENTRY) {
      throw new Error(`zip directory entry ${i} is damaged`);
    }
    const method = view.getUint16(at + 10, true);
    const size = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const extraLength = view.getUint16(at + 30, true);
    const commentLength = view.getUint16(at + 32, true);
    const local = view.getUint32(at + 42, true);
    const name = text.decode(zip.subarray(at + 46, at + 46 + nameLength));
    at += 46 + nameLength + extraLength + commentLength;
    if (view.getUint32(local, true) !== LOCAL_HEADER) {
      throw new Error(`zip file ${name} is damaged`);
    }
    const start =
      local +
      30 +
      view.getUint16(local + 26, true) +
      view.getUint16(local + 28, true);
    const data = zip.subarray(start, start + size);
    if (method !== STORED && method !== DEFLATED) {
      throw new Error(`zip file ${name} uses compression method ${method}`);
    }
    files.push({
      name,
      bytes: () => (method === STORED ? data : inflateRawSync(data)),
    });
  }
  return files;
};

const ZIP64_END_LOCATOR = 0x07064b50;
const ZIP64_END = 0x06064b50;
const ZIP64_EXTRA = 0x0001;
const MAX32 = 0xffffffff;

/** Up to `length` bytes of the file at `path` from `start`. */
const readRange = async (
  path: string,
  start: number,
  length: number,
): Promise<DataView> => {
  const bytes = new Uint8Array(
    await Bun.file(path)
      .slice(start, start + length)
      .arrayBuffer(),
  );
  return new DataView(bytes.buffer);
};

/** Where an archive's central directory starts and how many entries it has, zip64 included. */
const centralDirectory = async (
  path: string,
  size: number,
): Promise<{ readonly at: number; readonly count: number }> => {
  const tailStart = Math.max(0, size - 22 - 0xffff - 20);
  const tail = await readRange(path, tailStart, size - tailStart);
  // The end record whose comment runs to the end of the file, and whose
  // directory ends where it starts (or at the zip64 records before it): the
  // signature may be in a comment too, even one ending in a whole record.
  const fits = (at: number) => {
    if (at + 22 + tail.getUint16(at + 20, true) !== tail.byteLength) {
      return false;
    }
    const offset = tail.getUint32(at + 16, true);
    if (offset === MAX32) return true;
    const directoryEnd = offset + tail.getUint32(at + 12, true);
    return (
      directoryEnd === tailStart + at ||
      (at >= 20 &&
        tail.getUint32(at - 20, true) === ZIP64_END_LOCATOR &&
        directoryEnd <= tailStart + at - 20)
    );
  };
  let end = -1;
  for (let at = tail.byteLength - 22; at >= 0; at--) {
    if (tail.getUint32(at, true) === END_OF_DIRECTORY && fits(at)) {
      end = at;
      break;
    }
  }
  if (end < 0) throw new Error("no zip archive (no end of central directory)");
  const count = tail.getUint16(end + 10, true);
  const at = tail.getUint32(end + 16, true);
  if (at !== MAX32 && count !== 0xffff) return { at, count };
  // A zip64 archive: the locator before the end record points at the zip64 end record.
  if (end < 20 || tail.getUint32(end - 20, true) !== ZIP64_END_LOCATOR) {
    throw new Error("zip64 archive without its end record locator");
  }
  const record = await readRange(
    path,
    Number(tail.getBigUint64(end - 12, true)),
    56,
  );
  if (record.getUint32(0, true) !== ZIP64_END) {
    throw new Error("zip64 end record is damaged");
  }
  return {
    count: Number(record.getBigUint64(32, true)),
    at: Number(record.getBigUint64(48, true)),
  };
};

/**
 * The text of the first file of the zip archive at `path` whose name ends in
 * `suffix`, inflated as it streams: for an archive too big to read whole
 * (Tēzaurs' word forms, 13 GB unzipped), zip64 included. Throws when the
 * archive is damaged or has no such file.
 */
export const zipTextStream = async (
  path: string,
  suffix = "",
): Promise<ReadableStream<string>> => {
  const size = Bun.file(path).size;
  const directory = await centralDirectory(path, size);
  const entries = await readRange(path, directory.at, size - directory.at);
  const text = new TextDecoder();
  let at = 0;
  for (let i = 0; i < directory.count; i++) {
    if (entries.getUint32(at, true) !== DIRECTORY_ENTRY) {
      throw new Error(`zip directory entry ${i} is damaged`);
    }
    const method = entries.getUint16(at + 10, true);
    let compressed = entries.getUint32(at + 20, true);
    const uncompressed = entries.getUint32(at + 24, true);
    const nameLength = entries.getUint16(at + 28, true);
    const extraLength = entries.getUint16(at + 30, true);
    const commentLength = entries.getUint16(at + 32, true);
    let local = entries.getUint32(at + 42, true);
    const name = text.decode(
      new Uint8Array(entries.buffer, at + 46, nameLength),
    );
    // The zip64 extra field holds, in this order, each size or offset the
    // entry itself marks as too big.
    let extra = at + 46 + nameLength;
    const extraEnd = extra + extraLength;
    while (extra + 4 <= extraEnd) {
      const id = entries.getUint16(extra, true);
      const length = entries.getUint16(extra + 2, true);
      if (id === ZIP64_EXTRA) {
        let field = extra + 4;
        const next = () => {
          const value = Number(entries.getBigUint64(field, true));
          field += 8;
          return value;
        };
        if (uncompressed === MAX32) next();
        if (compressed === MAX32) compressed = next();
        if (local === MAX32) local = next();
      }
      extra += 4 + length;
    }
    at = extraEnd + commentLength;
    if (!name.endsWith(suffix)) continue;
    if (method !== STORED && method !== DEFLATED) {
      throw new Error(`zip file ${name} uses compression method ${method}`);
    }
    const header = await readRange(path, local, 30);
    if (header.getUint32(0, true) !== LOCAL_HEADER) {
      throw new Error(`zip file ${name} is damaged`);
    }
    const start =
      local + 30 + header.getUint16(26, true) + header.getUint16(28, true);
    const data = Bun.file(path)
      .slice(start, start + compressed)
      .stream();
    return (
      method === STORED
        ? data
        : data.pipeThrough(new DecompressionStream("deflate-raw"))
    ).pipeThrough(new TextDecoderStream());
  }
  throw new Error(`${path} has no file ending in "${suffix}"`);
};
