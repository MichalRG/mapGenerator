import { MAX_SVG_EXPORT_BYTES, SVG_TOO_LARGE } from './svg-export';
import {
  SvgDocumentWriter,
  escapeXmlAttr,
  escapeXmlText,
  formatSvgNumber,
  isSafeImageHref,
  sanitizeXmlChars,
} from './svg-writer';

/**
 * The pure SVG writer (P1 EXPORT X3, AC11, AC12, AC22 to AC24): XML escaping that always yields a
 * well-formed document, number formatting, the allow-list for image references, the document frame and
 * the 16 MiB cap counted in UTF-8 bytes. Documents are read back with the DOMParser; nothing here needs a
 * canvas. The writer's drawing methods are exercised through the SVG encoder specs, not here.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';
const REPLACEMENT = '�';

function parseXml(text: string): Document {
  return new DOMParser().parseFromString(text, 'image/svg+xml');
}

function hasParserError(doc: Document): boolean {
  return doc.getElementsByTagName('parsererror').length > 0;
}

/** The text of a finished document, whether the writer returns one string or its chunks. */
function textOfFinish(result: unknown): string {
  if (typeof result === 'string') return result;
  if (Array.isArray(result)) return (result as unknown[]).map((part: unknown) => String(part)).join('');
  throw new Error('finish() must return a string or an array of string chunks');
}

function documentOf(width: number, height: number, title: string): string {
  const writer = new SvgDocumentWriter(width, height, title);
  return textOfFinish(writer.finish() as unknown);
}

const utf8Length = (text: string): number => new TextEncoder().encode(text).length;

describe('sanitizeXmlChars', () => {
  it('replaces the characters that XML 1.0 forbids with U+FFFD', () => {
    const forbidden: number[] = [0x0, 0x1, 0x8, 0xb, 0xc, 0xe, 0x1f, 0xfffe, 0xffff];
    for (const code of forbidden) {
      expect(sanitizeXmlChars(`a${String.fromCharCode(code)}b`), `U+${code.toString(16)}`).toBe(`a${REPLACEMENT}b`);
    }
  });

  it('replaces unpaired surrogates but keeps a valid pair', () => {
    expect(sanitizeXmlChars('a\uD800b')).toBe(`a${REPLACEMENT}b`);
    expect(sanitizeXmlChars('a\uDC00b')).toBe(`a${REPLACEMENT}b`);
    expect(sanitizeXmlChars('😀')).toBe('😀');
  });

  it('keeps tab, line feed, carriage return and ordinary text', () => {
    expect(sanitizeXmlChars('a\tb\nc\rd Ünïcode ☃ �')).toBe('a\tb\nc\rd Ünïcode ☃ �');
  });
});

describe('XML escaping', () => {
  const samples: string[] = [
    'plain',
    '<script>alert(1)</script> & "x" onload=\'y\'',
    'a & b < c > d',
    '"quoted" and \'single\'',
    '&amp; &lt; already escaped',
    ']]> and <!-- not a comment -->',
    'Ünïcode ☃ 😀',
  ];

  it('escapeXmlText gives text that parses back as exactly the same text and creates no element', () => {
    for (const sample of samples) {
      const doc = parseXml(`<t xmlns="${SVG_NS}">${escapeXmlText(sample)}</t>`);
      expect(hasParserError(doc), sample).toBe(false);
      expect(doc.documentElement.textContent, sample).toBe(sample);
      expect(doc.documentElement.children.length, sample).toBe(0);
    }
  });

  it('escapeXmlAttr gives a value that parses back unchanged inside double and single quotes', () => {
    for (const sample of samples) {
      const double = parseXml(`<t xmlns="${SVG_NS}" a="${escapeXmlAttr(sample)}"/>`);
      expect(hasParserError(double), sample).toBe(false);
      expect(double.documentElement.getAttribute('a'), sample).toBe(sample);
      const single = parseXml(`<t xmlns="${SVG_NS}" a='${escapeXmlAttr(sample)}'/>`);
      expect(hasParserError(single), sample).toBe(false);
      expect(single.documentElement.getAttribute('a'), sample).toBe(sample);
    }
  });

  it('replaces forbidden characters before escaping, so the result always parses', () => {
    const dirty = 'a\u0001b\u0000c\uD800d￾e';
    const clean = `a${REPLACEMENT}b${REPLACEMENT}c${REPLACEMENT}d${REPLACEMENT}e`;
    const text = parseXml(`<t xmlns="${SVG_NS}">${escapeXmlText(dirty)}</t>`);
    expect(hasParserError(text)).toBe(false);
    expect(text.documentElement.textContent).toBe(clean);
    const attr = parseXml(`<t xmlns="${SVG_NS}" a="${escapeXmlAttr(dirty)}"/>`);
    expect(hasParserError(attr)).toBe(false);
    expect(attr.documentElement.getAttribute('a')).toBe(clean);
  });
});

describe('formatSvgNumber', () => {
  it('writes whole numbers without a decimal point and keeps their zeros', () => {
    expect(formatSvgNumber(0)).toBe('0');
    expect(formatSvgNumber(1)).toBe('1');
    expect(formatSvgNumber(10)).toBe('10');
    expect(formatSvgNumber(100)).toBe('100');
    expect(formatSvgNumber(2048)).toBe('2048');
    expect(formatSvgNumber(-7)).toBe('-7');
  });

  it('rounds to at most 3 decimals and trims trailing zeros', () => {
    expect(formatSvgNumber(1.5)).toBe('1.5');
    expect(formatSvgNumber(2.5)).toBe('2.5');
    expect(formatSvgNumber(1.23456)).toBe('1.235');
    expect(formatSvgNumber(0.1234)).toBe('0.123');
    expect(formatSvgNumber(3.0001)).toBe('3');
    expect(formatSvgNumber(-1.23456)).toBe('-1.235');
  });

  it('never writes negative zero or an exponent for tiny values', () => {
    expect(formatSvgNumber(-0)).toBe('0');
    expect(formatSvgNumber(-0.0004)).toBe('0');
    expect(formatSvgNumber(0.0004)).toBe('0');
    expect(formatSvgNumber(1e-9)).toBe('0');
  });
});

describe('isSafeImageHref', () => {
  it('accepts base64 PNG and SVG data URLs', () => {
    expect(isSafeImageHref('data:image/png;base64,iVBORw0KGgo=')).toBe(true);
    expect(isSafeImageHref('data:image/svg+xml;base64,PHN2Zy8+')).toBe(true);
  });

  it('rejects every other reference', () => {
    const rejected: string[] = [
      'http://example.com/a.png',
      'https://example.com/a.png',
      '//example.com/a.png',
      'javascript:alert(1)',
      'data:text/html;base64,PGh0bWw+',
      'data:image/gif;base64,R0lGOD',
      'data:image/png,not-base64',
      'data:image/png;base64,abc"onload="x',
      'data:image/png;base64,ab cd',
      'data:image/png;base64,AAAA\n',
      'file:///etc/passwd',
      'a.png',
      '#id',
      '',
    ];
    for (const href of rejected) {
      expect(isSafeImageHref(href), href).toBe(false);
    }
  });

  it('rejects an image reference that is not a string', () => {
    for (const value of [null, undefined, 1, {}, ['data:image/png;base64,AAAA']]) {
      expect(isSafeImageHref(value as unknown as string)).toBe(false);
    }
  });
});

describe('SvgDocumentWriter frame', () => {
  it('starts with the XML declaration and has no doctype or entity declaration', () => {
    const text = documentOf(192, 144, 'Northmere');
    expect(text.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(text).not.toContain('<!DOCTYPE');
    expect(text).not.toContain('<!ENTITY');
  });

  it('parses as exactly one svg root in the SVG namespace with version, size and a viewBox in map units', () => {
    const doc = parseXml(documentOf(192, 144, 'Northmere'));
    expect(hasParserError(doc)).toBe(false);
    const root = doc.documentElement;
    expect(root.localName).toBe('svg');
    expect(root.namespaceURI).toBe(SVG_NS);
    expect(root.getAttribute('xmlns:xlink')).toBe('http://www.w3.org/1999/xlink');
    expect(root.getAttribute('version')).toBe('1.1');
    expect(root.getAttribute('width')).toBe('192');
    expect(root.getAttribute('height')).toBe('144');
    expect(root.getAttribute('viewBox')).toBe('0 0 192 144');
    expect(doc.doctype).toBeNull();
  });

  it('puts the title first, with the title text as the text content', () => {
    const doc = parseXml(documentOf(256, 128, 'Northmere'));
    const first = doc.documentElement.firstElementChild;
    expect(first?.localName).toBe('title');
    expect(first?.textContent).toBe('Northmere');
    expect(doc.documentElement.getAttribute('viewBox')).toBe('0 0 256 128');
  });
});

describe('SvgDocumentWriter size cap', () => {
  /** The finished document, or the error message when the cap stops the build. */
  function outcomeOf(title: string): { text: string } | { error: string } {
    try {
      return { text: documentOf(10, 10, title) };
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) };
    }
  }

  it('allows a document of exactly 16 MiB of UTF-8 and refuses one more byte', () => {
    const base = utf8Length(documentOf(10, 10, 'a'));
    const fill = MAX_SVG_EXPORT_BYTES - base + 1;
    expect(fill).toBeGreaterThan(0);
    const exact = outcomeOf('a'.repeat(fill));
    expect('text' in exact).toBe(true);
    if ('text' in exact) expect(utf8Length(exact.text)).toBe(MAX_SVG_EXPORT_BYTES);

    const over = outcomeOf('a'.repeat(fill + 1));
    expect(over).toEqual({ error: SVG_TOO_LARGE });
  });

  it('counts UTF-8 bytes, not characters', () => {
    // 8 Mi two-byte characters are 16 MiB of text alone, plus the document around it.
    const chars = MAX_SVG_EXPORT_BYTES / 2;
    expect(outcomeOf('é'.repeat(chars))).toEqual({ error: SVG_TOO_LARGE });
    // The same number of one-byte characters, less the frame, fits.
    const base = utf8Length(documentOf(10, 10, 'a'));
    const fits = outcomeOf('a'.repeat(MAX_SVG_EXPORT_BYTES - base));
    expect('text' in fits).toBe(true);
  });
});
