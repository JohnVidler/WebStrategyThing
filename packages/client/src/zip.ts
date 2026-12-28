/*
 * Just enough of the zip format for the player's backup file (backup.ts): text files, stored or deflated with the
 * browser's own streams; no zip64 and no encryption. A file being read is untrusted: its size, the number of files and
 * what they unpack to are all capped.
 */

export const MAX_ZIP_BYTES = 8_000_000;
export const MAX_ZIP_FILES = 200;

export class ZipError extends Error {}

const LOCAL = 0x04034b50;
const CENTRAL = 0x02014b50;
const END = 0x06054b50;
/** Flag bit 11: names are UTF-8. */
const UTF8 = 0x0800;

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Runs bytes through a (de)compression stream, stopping as soon as the output passes `limit`. */
async function pipe(data: Uint8Array, stream: CompressionStream | DecompressionStream, limit: number): Promise<Uint8Array> {
  const reader = new Blob([data as BlobPart]).stream().pipeThrough(stream).getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      await reader.cancel();
      throw new ZipError('it unpacks to more than a backup can hold');
    }
    chunks.push(value);
  }
  return join(chunks, size);
}

function join(parts: readonly Uint8Array[], size = parts.reduce((n, p) => n + p.length, 0)): Uint8Array {
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** A header of little-endian fields: 4 for a long, 2 for a short. */
function record(fields: readonly (readonly [2 | 4, number])[]): Uint8Array {
  const out = new Uint8Array(fields.reduce((n, f) => n + f[0], 0));
  const view = new DataView(out.buffer);
  let at = 0;
  for (const [size, value] of fields) {
    if (size === 4) view.setUint32(at, value, true);
    else view.setUint16(at, value, true);
    at += size;
  }
  return out;
}

export async function writeZip(files: ReadonlyMap<string, string>, when = new Date()): Promise<Uint8Array> {
  const encoder = new TextEncoder();
  const time = (when.getHours() << 11) | (when.getMinutes() << 5) | (when.getSeconds() >> 1);
  const date = ((when.getFullYear() - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate();
  const body: Uint8Array[] = [];
  const directory: Uint8Array[] = [];
  let offset = 0;
  for (const [path, text] of files) {
    const name = encoder.encode(path);
    const data = encoder.encode(text);
    const packed = await pipe(data, new CompressionStream('deflate-raw'), Number.MAX_SAFE_INTEGER);
    const deflate = packed.length < data.length;
    const stored = deflate ? packed : data;
    // Version needed, flags, method, time, date, CRC, both sizes, name length, extra length: the same in both headers.
    const common = [[2, 20], [2, UTF8], [2, deflate ? 8 : 0], [2, time], [2, date], [4, crc32(data)], [4, stored.length], [4, data.length], [2, name.length], [2, 0]] as const;
    const local = [record([[4, LOCAL], ...common]), name, stored];
    // Made by, then (after the common part) comment length, disk, both attributes and where the local header is.
    directory.push(record([[4, CENTRAL], [2, 20], ...common, [2, 0], [2, 0], [2, 0], [4, 0], [4, offset]]), name);
    body.push(...local);
    offset += local.reduce((n, p) => n + p.length, 0);
  }
  const size = directory.reduce((n, p) => n + p.length, 0);
  return join([...body, ...directory, record([[4, END], [2, 0], [2, 0], [2, files.size], [2, files.size], [4, size], [4, offset], [2, 0]])]);
}

/** Every file in a zip, as text. Folders are skipped. Throws `ZipError` with words a player can read. */
export async function readZip(bytes: Uint8Array): Promise<Map<string, string>> {
  if (bytes.length > MAX_ZIP_BYTES) throw new ZipError('it is too big to be a backup');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // The end record is last, but for a comment of up to 65535 bytes.
  let end = -1;
  for (let i = bytes.length - 22; i >= 0 && i >= bytes.length - 22 - 0xffff; i--) {
    if (view.getUint32(i, true) === END) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new ZipError('it is not a zip file');
  const count = view.getUint16(end + 10, true);
  if (count > MAX_ZIP_FILES) throw new ZipError('it holds too many files to be a backup');
  const out = new Map<string, string>();
  const decoder = new TextDecoder();
  let at = view.getUint32(end + 16, true);
  let left = MAX_ZIP_BYTES;
  try {
    for (let n = 0; n < count; n++) {
      if (view.getUint32(at, true) !== CENTRAL) throw new ZipError('it is damaged');
      const flags = view.getUint16(at + 8, true);
      const method = view.getUint16(at + 10, true);
      const crc = view.getUint32(at + 16, true);
      const packed = view.getUint32(at + 20, true);
      const nameLength = view.getUint16(at + 28, true);
      const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength));
      const local = view.getUint32(at + 42, true);
      at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
      if (name.endsWith('/')) continue;
      if (flags & 1) throw new ZipError('it is password protected');
      if (method !== 0 && method !== 8) throw new ZipError('it was packed in a way this game cannot read');
      if (view.getUint32(local, true) !== LOCAL) throw new ZipError('it is damaged');
      const from = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      if (from + packed > bytes.length) throw new ZipError('it is cut short');
      const raw = bytes.subarray(from, from + packed);
      const data = method === 8 ? await pipe(raw, new DecompressionStream('deflate-raw'), left) : raw;
      left -= data.length;
      if (left < 0) throw new ZipError('it unpacks to more than a backup can hold');
      if (crc32(data) !== crc) throw new ZipError('it is damaged');
      out.set(name, decoder.decode(data));
    }
  } catch (err) {
    // Offsets outside the file, or bytes that are not deflate.
    throw err instanceof ZipError ? err : new ZipError('it is damaged');
  }
  return out;
}
