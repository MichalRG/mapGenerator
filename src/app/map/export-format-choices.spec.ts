import { EXPORT_DIALOG_FORMATS, isExportDialogFormat } from './export-format-choices';

/**
 * The formats of the Export dialog (P1 EXPORT X3, AC1): PNG, JPEG and SVG, in that order, and a
 * prototype-safe guard that accepts exactly those three lower-case strings. The older EXPORT_FORMATS
 * list of export-options.ts is not touched by this slice and is not asserted here.
 */

interface UnknownCase {
  name: string;
  value: unknown;
}

describe('EXPORT_DIALOG_FORMATS', () => {
  it('lists png, jpeg and svg in that order', () => {
    expect(Array.from(EXPORT_DIALOG_FORMATS as readonly unknown[])).toEqual(['png', 'jpeg', 'svg']);
  });
});

describe('isExportDialogFormat', () => {
  it('accepts exactly png, jpeg and svg', () => {
    expect(isExportDialogFormat('png')).toBe(true);
    expect(isExportDialogFormat('jpeg')).toBe(true);
    expect(isExportDialogFormat('svg')).toBe(true);
  });

  it('rejects look-alike strings, prototype keys and non-strings', () => {
    const rejected: UnknownCase[] = [
      { name: 'upper case', value: 'SVG' },
      { name: 'leading space', value: ' svg' },
      { name: 'svgz', value: 'svgz' },
      { name: 'mime type', value: 'image/svg+xml' },
      { name: 'jpg', value: 'jpg' },
      { name: 'empty', value: '' },
      { name: 'constructor', value: 'constructor' },
      { name: '__proto__', value: '__proto__' },
      { name: 'toString', value: 'toString' },
      { name: 'number', value: 1 },
      { name: 'null', value: null },
      { name: 'undefined', value: undefined },
      { name: 'object', value: {} },
      { name: 'array with svg', value: ['svg'] },
      { name: 'String object', value: Object('svg') },
    ];
    for (const c of rejected) {
      expect(isExportDialogFormat(c.value), c.name).toBe(false);
    }
  });
});
