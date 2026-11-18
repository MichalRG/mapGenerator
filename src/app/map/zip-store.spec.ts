import { StoreZipWriter, crc32, dosDateTime } from './zip-store';

/**
 * The store-only ZIP writer (P1 EXPORT X2, AC12): the CRC-32, the DOS date and time, and an archive that a
 * spec-side parser reads back byte for byte. The parser checks every field the specification fixes:
 * signatures, version needed 10, flags 0, method 0 (store), CRC, equal sizes, the central directory
 * offsets and the end record with an empty comment. The module is reached through local shapes.
 */

interface EntryShape {
  name: string;
  bytes: Uint8Array;
}

interface WriterShape {
  add(name: string, crc: number, size: number): Uint8Array;
  finish(): Uint8Array;
  projectedSize(): number;
  readonly entryCount: number;
}

type CrcFn = (bytes: Uint8Array, previous?: number) => number;
type DosFn = (date: Date) => { date: number; time: number };

const crc = crc32 as unknown as CrcFn;
const dos = dosDateTime as unknown as DosFn;
const newWriter = (date: Date): WriterShape => new (StoreZipWriter as unknown as new (d: Date) => WriterShape)(date);

const ascii = (text: string): Uint8Array => Uint8Array.from(Array.from(text, (c: string) => c.charCodeAt(0)));

function concat(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum: number, p: Uint8Array) => sum + p.length, 0);
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** Builds an archive the way the exporter does: header, data, ..., then the finish bytes. */
function buildArchive(writer: WriterShape, entries: EntryShape[]): Uint8Array {
  const parts: Uint8Array[] = [];
  for (const entry of entries) {
    parts.push(writer.add(entry.name, crc(entry.bytes), entry.bytes.length));
    parts.push(entry.bytes);
  }
  parts.push(writer.finish());
  return concat(parts);
}

interface ParsedEntry {
  name: string;
  bytes: Uint8Array;
  localOffset: number;
  time: number;
  date: number;
}

interface Parsed {
  entries: ParsedEntry[];
  directoryOffset: number;
  directorySize: number;
}

/** A strict parser: every assertion is part of the archive format the specification fixes. */
function parseArchive(archive: Uint8Array): Parsed {
  const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength);
  const u16 = (at: number): number => view.getUint16(at, true);
  const u32 = (at: number): number => view.getUint32(at, true);

  // The end record is the last 22 bytes (no comment).
  const endAt = archive.length - 22;
  expect(u32(endAt), 'end signature').toBe(0x06054b50);
  expect([u16(endAt + 4), u16(endAt + 6)], 'disk numbers').toEqual([0, 0]);
  const count = u16(endAt + 8);
  expect(u16(endAt + 10), 'total entries').toBe(count);
  const directorySize = u32(endAt + 12);
  const directoryOffset = u32(endAt + 16);
  expect(u16(endAt + 20), 'comment length').toBe(0);
  expect(directoryOffset + directorySize, 'the directory ends where the end record starts').toBe(endAt);

  const entries: ParsedEntry[] = [];
  let cursor = 0;
  for (let i = 0; i < count; i++) {
    expect(u32(cursor), `local signature ${i}`).toBe(0x04034b50);
    expect(u16(cursor + 4), `version needed ${i}`).toBe(10);
    expect(u16(cursor + 6), `flags ${i}`).toBe(0);
    expect(u16(cursor + 8), `method ${i}`).toBe(0);
    const time = u16(cursor + 10);
    const date = u16(cursor + 12);
    const crcValue = u32(cursor + 14);
    const compressed = u32(cursor + 18);
    const size = u32(cursor + 22);
    const nameLength = u16(cursor + 26);
    expect(u16(cursor + 28), `extra length ${i}`).toBe(0);
    expect(compressed, `compressed size equals size ${i}`).toBe(size);
    const nameBytes = archive.subarray(cursor + 30, cursor + 30 + nameLength);
    for (const b of nameBytes) expect(b < 128 && b >= 32, `ASCII name ${i}`).toBe(true);
    const name = String.fromCharCode(...nameBytes);
    const dataAt = cursor + 30 + nameLength;
    const bytes = archive.slice(dataAt, dataAt + size);
    expect(crc(bytes), `crc of ${name}`).toBe(crcValue);
    entries.push({ name, bytes, localOffset: cursor, time, date });
    cursor = dataAt + size;
  }
  expect(cursor, 'the local entries end where the directory starts').toBe(directoryOffset);

  let at = directoryOffset;
  entries.forEach((entry: ParsedEntry, i: number) => {
    expect(u32(at), `central signature ${i}`).toBe(0x02014b50);
    expect(u16(at + 6), `central version needed ${i}`).toBe(10);
    expect(u16(at + 8), `central flags ${i}`).toBe(0);
    expect(u16(at + 10), `central method ${i}`).toBe(0);
    expect([u16(at + 12), u16(at + 14)], `central time and date ${i}`).toEqual([entry.time, entry.date]);
    expect(u32(at + 16), `central crc ${i}`).toBe(crc(entry.bytes));
    expect(u32(at + 20), `central compressed size ${i}`).toBe(entry.bytes.length);
    expect(u32(at + 24), `central size ${i}`).toBe(entry.bytes.length);
    const nameLength = u16(at + 28);
    expect(u16(at + 30), `central extra length ${i}`).toBe(0);
    expect(u16(at + 32), `central comment length ${i}`).toBe(0);
    expect(u32(at + 42), `local header offset ${i}`).toBe(entry.localOffset);
    expect(String.fromCharCode(...archive.subarray(at + 46, at + 46 + nameLength)), `central name ${i}`).toBe(entry.name);
    at += 46 + nameLength;
  });
  expect(at, 'the central records fill the directory').toBe(endAt);
  return { entries, directoryOffset, directorySize };
}

describe('crc32', () => {
  it('is the IEEE CRC-32: 0xCBF43926 for the ASCII bytes 123456789', () => {
    expect(crc(ascii('123456789'))).toBe(0xcbf43926);
  });

  it('is 0 for no bytes and a known value for a single byte', () => {
    expect(crc(new Uint8Array(0))).toBe(0);
    // CRC-32 of 'a' is 0xE8B7BE43 (IEEE).
    expect(crc(ascii('a'))).toBe(0xe8b7be43);
  });

  it('continues from a previous value, so chunks give the same CRC as the whole', () => {
    const whole = ascii('The quick brown fox jumps over the lazy dog');
    const expected = 0x414fa339;
    expect(crc(whole)).toBe(expected);
    for (const cut of [0, 1, 10, 20, whole.length]) {
      expect(crc(whole.subarray(cut), crc(whole.subarray(0, cut))), `cut at ${cut}`).toBe(expected);
    }
  });
});

describe('dosDateTime', () => {
  it('packs the local date and time with the seconds halved', () => {
    const packed = dos(new Date(2024, 4, 17, 13, 45, 31));
    expect(packed.date).toBe(((2024 - 1980) << 9) | (5 << 5) | 17);
    expect(packed.time).toBe((13 << 11) | (45 << 5) | 15);
  });

  it('clamps a date before 1980 to 1980-01-01 00:00', () => {
    const packed = dos(new Date(1979, 11, 31, 23, 59, 58));
    expect(packed.date).toBe((0 << 9) | (1 << 5) | 1);
    expect(packed.time).toBe(0);
  });

  it('accepts 1980-01-01 00:00:00 as it is', () => {
    const packed = dos(new Date(1980, 0, 1, 0, 0, 0));
    expect([packed.date, packed.time]).toEqual([33, 0]);
  });
});

describe('StoreZipWriter', () => {
  const when = new Date(2025, 1, 3, 9, 30, 10);

  it('writes an archive that a strict parser reads back: names and bytes in order, store method, correct CRC and offsets', () => {
    const entries: EntryShape[] = [
      { name: 'manifest.json', bytes: ascii('{"format":"x"}\n') },
      { name: 'untitled-map@4x-r1c1.png', bytes: Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 255, 128]) },
      { name: 'untitled-map@4x-r1c2.png', bytes: new Uint8Array(0) },
      { name: 'untitled-map@4x-r2c1.png', bytes: Uint8Array.from({ length: 5000 }, (_, i) => (i * 31) & 255) },
    ];
    const writer = newWriter(when);
    const archive = buildArchive(writer, entries);
    const parsed = parseArchive(archive);
    expect(parsed.entries.map((e: ParsedEntry) => e.name)).toEqual(entries.map((e: EntryShape) => e.name));
    parsed.entries.forEach((p: ParsedEntry, i: number) => {
      expect(Array.from(p.bytes), p.name).toEqual(Array.from(entries[i].bytes));
    });
    expect(writer.entryCount).toBe(4);
  });

  it('writes the CRC and the size it was given into the local header', () => {
    const writer = newWriter(when);
    const header = writer.add('a.bin', 0x12345678, 300);
    const view = new DataView(header.buffer, header.byteOffset, header.byteLength);
    expect(view.getUint32(0, true)).toBe(0x04034b50);
    expect(view.getUint32(14, true)).toBe(0x12345678);
    expect(view.getUint32(18, true)).toBe(300);
    expect(view.getUint32(22, true)).toBe(300);
    expect(header.length).toBe(30 + 'a.bin'.length);
  });

  it('stamps every entry with the DOS date and time of the date it was created with', () => {
    const writer = newWriter(when);
    const archive = buildArchive(writer, [
      { name: 'a.txt', bytes: ascii('a') },
      { name: 'b.txt', bytes: ascii('b') },
    ]);
    const expected = dos(when);
    for (const entry of parseArchive(archive).entries) {
      expect([entry.date, entry.time], entry.name).toEqual([expected.date, expected.time]);
    }
  });

  it('clamps an entry date before 1980 to 1980-01-01 00:00', () => {
    const writer = newWriter(new Date(1975, 0, 1, 12, 0, 0));
    const archive = buildArchive(writer, [{ name: 'a.txt', bytes: ascii('a') }]);
    const [entry] = parseArchive(archive).entries;
    expect([entry.date, entry.time]).toEqual([33, 0]);
  });

  it('projects the final archive size before finish and reports the directory in the end record', () => {
    const writer = newWriter(when);
    const entries: EntryShape[] = [
      { name: 'manifest.json', bytes: ascii('{}') },
      { name: 'tile-1.png', bytes: ascii('tile one') },
    ];
    const parts: Uint8Array[] = [];
    let bytesSoFar = 0;
    for (const entry of entries) {
      const header = writer.add(entry.name, crc(entry.bytes), entry.bytes.length);
      parts.push(header, entry.bytes);
      bytesSoFar += header.length + entry.bytes.length;
    }
    const projected = writer.projectedSize();
    const finish = writer.finish();
    const archive = concat([...parts, finish]);
    expect(projected).toBe(archive.length);
    expect(archive.length).toBe(bytesSoFar + finish.length);
    const parsed = parseArchive(archive);
    expect(parsed.directoryOffset).toBe(bytesSoFar);
    expect(parsed.directorySize).toBe(finish.length - 22);
  });

  it('writes a valid archive with no entries: just the end record', () => {
    const writer = newWriter(when);
    const archive = writer.finish();
    expect(archive.length).toBe(22);
    const parsed = parseArchive(archive);
    expect(parsed.entries.length).toBe(0);
    expect(writer.entryCount).toBe(0);
  });

  it('refuses a name that is empty or not ASCII', () => {
    const writer = newWriter(when);
    expect(() => writer.add('', 0, 0)).toThrow();
    expect(() => writer.add('karte-é.png', 0, 0)).toThrow();
    expect(() => writer.add('карта.png', 0, 0)).toThrow();
    // Anchor: a plain name is accepted by the same writer.
    expect(writer.add('map.png', 0, 0).length).toBeGreaterThan(30);
  });
});
