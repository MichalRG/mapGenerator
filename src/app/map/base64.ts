/**
 * Canonical RFC 4648 base64 with padding. Pure TypeScript: no DOM, Angular or Konva.
 * Shared by the project file rasters and the icon data URLs (A1).
 */

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const PAD = 61; // '='
const ENCODE = new Uint8Array(64);
const DECODE = new Int16Array(128).fill(-1);
for (let i = 0; i < 64; i++) {
  const code = ALPHABET.charCodeAt(i);
  ENCODE[i] = code;
  DECODE[code] = i;
}
// String.fromCharCode is applied to bounded chunks only, never to the whole output.
const CHUNK = 0x8000;

/** The padded encoded length of `byteLength` bytes. */
export function base64Length(byteLength: number): number {
  return 4 * Math.ceil(byteLength / 3);
}

/**
 * The byte length that a canonical base64 text of this length and padding encodes, or null when the
 * length is not a multiple of four or the padding is not 0, 1 or 2 trailing '='. Characters are not checked.
 */
export function decodedBase64Length(text: string): number | null {
  if (text.length % 4 !== 0) return null;
  if (text.length === 0) return 0;
  let padding = 0;
  while (padding < text.length && text.charCodeAt(text.length - 1 - padding) === PAD) padding++;
  if (padding > 2) return null;
  return (text.length / 4) * 3 - padding;
}

export function encodeBase64(bytes: Uint8Array): string {
  const out = new Uint8Array(base64Length(bytes.length));
  let o = 0;
  let i = 0;
  const full = bytes.length - (bytes.length % 3);
  for (; i < full; i += 3) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    out[o++] = ENCODE[(n >> 18) & 63];
    out[o++] = ENCODE[(n >> 12) & 63];
    out[o++] = ENCODE[(n >> 6) & 63];
    out[o++] = ENCODE[n & 63];
  }
  const rest = bytes.length - full;
  if (rest > 0) {
    const n = (bytes[i] << 16) | (rest === 2 ? bytes[i + 1] << 8 : 0);
    out[o++] = ENCODE[(n >> 18) & 63];
    out[o++] = ENCODE[(n >> 12) & 63];
    out[o++] = rest === 2 ? ENCODE[(n >> 6) & 63] : PAD;
    out[o++] = PAD;
  }
  const parts: string[] = [];
  for (let start = 0; start < out.length; start += CHUNK) {
    parts.push(String.fromCharCode.apply(null, out.subarray(start, start + CHUNK) as unknown as number[]));
  }
  return parts.join('');
}

function sextet(text: string, index: number): number {
  const code = text.charCodeAt(index);
  return code < 128 ? DECODE[code] : -1;
}

/**
 * Decodes canonical RFC 4648 base64 of exactly `byteLength` bytes, or returns null.
 * The length is checked before anything else, so huge bad inputs are rejected cheaply.
 */
export function decodeBase64(text: string, byteLength: number): Uint8Array | null {
  if (text.length !== base64Length(byteLength)) return null;
  const rest = byteLength % 3;
  const padding = rest === 0 ? 0 : 3 - rest;
  for (let k = text.length - padding; k < text.length; k++) {
    if (text.charCodeAt(k) !== PAD) return null;
  }
  const out = new Uint8Array(byteLength);
  const full = byteLength - rest;
  let i = 0;
  let o = 0;
  for (; o < full; i += 4) {
    const a = sextet(text, i);
    const b = sextet(text, i + 1);
    const c = sextet(text, i + 2);
    const d = sextet(text, i + 3);
    if ((a | b | c | d) < 0) return null;
    const n = (a << 18) | (b << 12) | (c << 6) | d;
    out[o++] = (n >> 16) & 255;
    out[o++] = (n >> 8) & 255;
    out[o++] = n & 255;
  }
  if (rest > 0) {
    const a = sextet(text, i);
    const b = sextet(text, i + 1);
    const c = rest === 2 ? sextet(text, i + 2) : 0;
    if ((a | b | c) < 0) return null;
    const n = (a << 18) | (b << 12) | (c << 6);
    // Canonical encodings have zero bits after the last byte.
    if ((rest === 1 ? n & 0xffff : n & 0xff) !== 0) return null;
    out[o++] = (n >> 16) & 255;
    if (rest === 2) out[o++] = (n >> 8) & 255;
  }
  return out;
}
