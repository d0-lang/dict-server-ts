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
