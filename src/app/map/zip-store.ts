/**
 * A store-only (uncompressed) ZIP writer (P1 EXPORT X2), following PKWARE APPNOTE: method 0, no ZIP64, no
 * encryption, no data descriptors, ASCII names, flags 0. Pure TypeScript on Uint8Array: the writer never
 * holds entry data; it returns the header bytes, and the caller places each entry's bytes after its header
 * (for example as Blob parts), so no archive-sized buffer is ever built.
 */

export const ZIP_LOCAL_HEADER_SIZE = 30;
export const ZIP_CENTRAL_HEADER_SIZE = 46;
export const ZIP_END_SIZE = 22;

const MAX_UINT32 = 0xffffffff;
const MAX_UINT16 = 0xffff;

let crcTable: Uint32Array | null = null;

function table(): Uint32Array {
  if (crcTable) return crcTable;
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  crcTable = t;
  return t;
}

/** The IEEE CRC-32 of the bytes, continuing from `previous` (the CRC of the bytes before them). */
export function crc32(bytes: Uint8Array, previous = 0): number {
  const t = table();
  let c = (previous ^ MAX_UINT32) >>> 0;
  for (let i = 0; i < bytes.length; i++) c = t[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ MAX_UINT32) >>> 0;
}

/** The DOS date and time of a local date: seconds halved; dates before 1980 become 1980-01-01 00:00. */
export function dosDateTime(when: Date): { date: number; time: number } {
  const year = when.getFullYear();
  if (!(year >= 1980)) return { date: (1 << 5) | 1, time: 0 };
  const date = (((Math.min(year, 2107) - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate()) & MAX_UINT16;
  const time = ((when.getHours() << 11) | (when.getMinutes() << 5) | Math.floor(when.getSeconds() / 2)) & MAX_UINT16;
  return { date, time };
}

interface ZipEntryRecord {
  readonly name: Uint8Array;
  readonly crc: number;
  readonly size: number;
  readonly offset: number;
}

function asciiName(name: string): Uint8Array<ArrayBuffer> {
  if (typeof name !== 'string' || name.length === 0) throw new RangeError('a ZIP entry name must not be empty');
  if (name.length > MAX_UINT16) throw new RangeError('a ZIP entry name is too long');
  const bytes = new Uint8Array(name.length);
  for (let i = 0; i < name.length; i++) {
    const code = name.charCodeAt(i);
    if (code < 32 || code > 126) throw new RangeError('a ZIP entry name must be ASCII');
    bytes[i] = code;
  }
  return bytes;
}

/** Writes the headers of a store-only archive whose entries all carry the DOS time of `date`. */
export class StoreZipWriter {
  private readonly stamp: { date: number; time: number };
  private readonly entries: ZipEntryRecord[] = [];
  private offset = 0;
  private centralSize = 0;

  constructor(date: Date) {
    this.stamp = dosDateTime(date);
  }

  get entryCount(): number {
    return this.entries.length;
  }

  /** The local header of the next entry; the caller writes its `size` raw bytes directly after it. */
  add(name: string, crc: number, size: number): Uint8Array<ArrayBuffer> {
    const nameBytes = asciiName(name);
    if (!Number.isInteger(size) || size < 0 || size > MAX_UINT32) throw new RangeError('a ZIP entry is too large');
    if (this.entries.length >= MAX_UINT16) throw new RangeError('a ZIP archive holds too many entries');
    const offset = this.offset;
    const headerSize = ZIP_LOCAL_HEADER_SIZE + nameBytes.length;
    if (offset > MAX_UINT32 || offset + headerSize + size > MAX_UINT32) throw new RangeError('the ZIP archive is too large');
    const header = new Uint8Array(headerSize);
    const view = new DataView(header.buffer);
    view.setUint32(0, 0x04034b50, true);
    view.setUint16(4, 10, true); // version needed
    view.setUint16(6, 0, true); // flags
    view.setUint16(8, 0, true); // method: store
    view.setUint16(10, this.stamp.time, true);
    view.setUint16(12, this.stamp.date, true);
    view.setUint32(14, crc >>> 0, true);
    view.setUint32(18, size, true);
    view.setUint32(22, size, true);
    view.setUint16(26, nameBytes.length, true);
    view.setUint16(28, 0, true); // extra length
    header.set(nameBytes, ZIP_LOCAL_HEADER_SIZE);
    this.entries.push({ name: nameBytes, crc: crc >>> 0, size, offset });
    this.offset = offset + headerSize + size;
    this.centralSize += ZIP_CENTRAL_HEADER_SIZE + nameBytes.length;
    return header;
  }

  /** The archive size if finish() were called now. */
  projectedSize(): number {
    return this.offset + this.centralSize + ZIP_END_SIZE;
  }

  /** The central directory and the end record. */
  finish(): Uint8Array<ArrayBuffer> {
    const directoryOffset = this.offset;
    if (directoryOffset > MAX_UINT32 || this.centralSize > MAX_UINT32) throw new RangeError('the ZIP archive is too large');
    const out = new Uint8Array(this.centralSize + ZIP_END_SIZE);
    const view = new DataView(out.buffer);
    let at = 0;
    for (const entry of this.entries) {
      view.setUint32(at, 0x02014b50, true);
      view.setUint16(at + 4, 20, true); // version made by
      view.setUint16(at + 6, 10, true); // version needed
      view.setUint16(at + 8, 0, true); // flags
      view.setUint16(at + 10, 0, true); // method
      view.setUint16(at + 12, this.stamp.time, true);
      view.setUint16(at + 14, this.stamp.date, true);
      view.setUint32(at + 16, entry.crc, true);
      view.setUint32(at + 20, entry.size, true);
      view.setUint32(at + 24, entry.size, true);
      view.setUint16(at + 28, entry.name.length, true);
      view.setUint16(at + 30, 0, true); // extra
      view.setUint16(at + 32, 0, true); // comment
      view.setUint16(at + 34, 0, true); // disk
      view.setUint16(at + 36, 0, true); // internal attributes
      view.setUint32(at + 38, 0, true); // external attributes
      view.setUint32(at + 42, entry.offset, true);
      out.set(entry.name, at + ZIP_CENTRAL_HEADER_SIZE);
      at += ZIP_CENTRAL_HEADER_SIZE + entry.name.length;
    }
    view.setUint32(at, 0x06054b50, true);
    view.setUint16(at + 4, 0, true);
    view.setUint16(at + 6, 0, true);
    view.setUint16(at + 8, this.entries.length, true);
    view.setUint16(at + 10, this.entries.length, true);
    view.setUint32(at + 12, this.centralSize, true);
    view.setUint32(at + 16, directoryOffset, true);
    view.setUint16(at + 20, 0, true);
    return out;
  }
}
