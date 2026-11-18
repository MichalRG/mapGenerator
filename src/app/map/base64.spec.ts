import { base64Length, decodeBase64, decodedBase64Length, encodeBase64 } from './base64';

/**
 * The shared pure base64 codec (A1 T1): canonical RFC 4648 with padding, used by the project file
 * for its rasters and by the icon data URLs.
 */

function bytes(length: number): Uint8Array {
  const out = new Uint8Array(length);
  for (let i = 0; i < length; i++) out[i] = (i * 37 + 11) & 0xff;
  return out;
}

function sameBytes(a: Uint8Array | null, b: Uint8Array): boolean {
  if (!a || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

describe('encodeBase64', () => {
  it('encodes the RFC 4648 examples with padding', () => {
    const enc = (text: string): string => encodeBase64(new Uint8Array([...text].map((c) => c.charCodeAt(0))));
    expect(encodeBase64(new Uint8Array(0))).toBe('');
    expect(enc('M')).toBe('TQ==');
    expect(enc('Ma')).toBe('TWE=');
    expect(enc('Man')).toBe('TWFu');
    expect(enc('Many hands')).toBe('TWFueSBoYW5kcw==');
  });

  it('encodes all byte values like btoa does', () => {
    const all = new Uint8Array(256).map((_, i) => i);
    let binary = '';
    for (const b of all) binary += String.fromCharCode(b);
    expect(encodeBase64(all)).toBe(btoa(binary));
  });
});

describe('decodeBase64', () => {
  it('round-trips lengths 0 to 7 and 300', () => {
    for (const length of [0, 1, 2, 3, 4, 5, 6, 7, 300]) {
      const original = bytes(length);
      const text = encodeBase64(original);
      expect(text.length, `encoded length for ${length} bytes`).toBe(base64Length(length));
      expect(sameBytes(decodeBase64(text, length), original), `round trip of ${length} bytes`).toBe(true);
    }
  });

  it('rejects a text that decodes to another number of bytes than expected', () => {
    expect(decodeBase64('TWFu', 2)).toBeNull();
    expect(decodeBase64('TWFu', 4)).toBeNull();
    expect(decodeBase64('TWE=', 3)).toBeNull();
    expect(decodeBase64('', 1)).toBeNull();
  });

  it('rejects non-canonical trailing bits', () => {
    expect(decodeBase64('TWF=', 2)).toBeNull();
    expect(decodeBase64('TR==', 1)).toBeNull();
    expect(decodeBase64('TWE=', 2)).not.toBeNull();
    expect(decodeBase64('TQ==', 1)).not.toBeNull();
  });

  it('rejects characters outside the base64 alphabet', () => {
    expect(decodeBase64('TW!u', 3)).toBeNull();
    expect(decodeBase64('TW u', 3)).toBeNull();
    expect(decodeBase64('TWFu\n', 3)).toBeNull();
    expect(decodeBase64('TW-_', 3)).toBeNull();
  });

  it('rejects wrong padding and lengths that are not a multiple of four', () => {
    expect(decodeBase64('TWE', 2)).toBeNull();
    expect(decodeBase64('TQ=', 1)).toBeNull();
    expect(decodeBase64('TQ', 1)).toBeNull();
    expect(decodeBase64('T===', 1)).toBeNull();
    expect(decodeBase64('TWFuTQ', 4)).toBeNull();
  });
});

describe('base64Length', () => {
  it('is the padded encoded length', () => {
    expect(base64Length(0)).toBe(0);
    expect(base64Length(1)).toBe(4);
    expect(base64Length(2)).toBe(4);
    expect(base64Length(3)).toBe(4);
    expect(base64Length(4)).toBe(8);
    expect(base64Length(300)).toBe(400);
  });
});

describe('decodedBase64Length', () => {
  it('returns the byte length that a canonical text of that shape encodes', () => {
    expect(decodedBase64Length('')).toBe(0);
    expect(decodedBase64Length('TWFu')).toBe(3);
    expect(decodedBase64Length('TWE=')).toBe(2);
    expect(decodedBase64Length('TQ==')).toBe(1);
    expect(decodedBase64Length('TWFuTWE=')).toBe(5);
  });

  it('returns null for a length that is not a multiple of four or for bad padding', () => {
    expect(decodedBase64Length('TWF')).toBeNull();
    expect(decodedBase64Length('TQ=')).toBeNull();
    expect(decodedBase64Length('T===')).toBeNull();
    expect(decodedBase64Length('====')).toBeNull();
    expect(decodedBase64Length('TWFuT')).toBeNull();
  });
});
