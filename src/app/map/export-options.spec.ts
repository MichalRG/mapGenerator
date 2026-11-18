import {
  EXPORT_FORMATS,
  EXPORT_SCALES,
  exportFileName,
  exportSize,
  formatExportSize,
  isExportFormat,
  isExportScale,
  normalizeExportQuality,
} from './export-options';
import { projectFileName } from './project-file';

/**
 * The pure export rules (P1 EXPORT X1, AC10, AC12, AC21): the allowed formats and scales, the quality
 * normaliser, the size rule with its two caps (16384 px on a side, 100000000 pixels) and the file
 * names. Every function is reached through a local signature that takes unknown input, so invalid
 * values can be passed without a type error, and results are read through local result types.
 */

type SizeOutcome = { ok: true; width: number; height: number } | { ok: false; reason: string };

const sizeOf = exportSize as unknown as (width: unknown, height: unknown, scale: unknown) => SizeOutcome;
const qualityOf = normalizeExportQuality as unknown as (input: unknown, previous: number) => number;
const nameOf = exportFileName as unknown as (name: string, format: unknown, scale: unknown) => string;
const sizeText = formatExportSize as unknown as (width: number, height: number) => string;
const isFormat = isExportFormat as unknown as (value: unknown) => boolean;
const isScale = isExportScale as unknown as (value: unknown) => boolean;
const projectName = projectFileName as unknown as (name: string, extension: string) => string;

function allowed(width: number, height: number, scale: number): { width: number; height: number } {
  const result = sizeOf(width, height, scale);
  if (!result.ok) throw new Error(`expected ${width}x${height} at ${scale}x to be allowed, got: ${result.reason}`);
  return { width: result.width, height: result.height };
}

function refused(width: unknown, height: unknown, scale: unknown): string {
  const result = sizeOf(width, height, scale);
  if (result.ok) throw new Error(`expected ${String(width)}x${String(height)} at ${String(scale)} to be refused`);
  expect(typeof result.reason).toBe('string');
  expect(result.reason.trim()).not.toBe('');
  return result.reason;
}

describe('export formats and scales', () => {
  it('offers the formats png and jpeg and the scales 1, 2 and 4, in that order', () => {
    expect(Array.from(EXPORT_FORMATS as readonly unknown[])).toEqual(['png', 'jpeg']);
    expect(Array.from(EXPORT_SCALES as readonly unknown[])).toEqual([1, 2, 4]);
  });

  it('accepts exactly the known formats, also against prototype keys', () => {
    expect(isFormat('png')).toBe(true);
    expect(isFormat('jpeg')).toBe(true);
    for (const bad of ['gif', 'jpg', '', 'constructor', '__proto__', 'toString', 1, null, undefined, {}, ['png']]) {
      expect(isFormat(bad), String(bad)).toBe(false);
    }
  });

  it('accepts exactly the scales 1, 2 and 4', () => {
    for (const good of [1, 2, 4]) expect(isScale(good), String(good)).toBe(true);
    for (const bad of [0, 3, 8, -1, 1.5, NaN, Infinity, '2', '4x', null, undefined, {}]) {
      expect(isScale(bad), String(bad)).toBe(false);
    }
  });
});

describe('normalizeExportQuality', () => {
  it('keeps the previous quality for blank, non-numeric and non-finite input', () => {
    for (const bad of ['', '   ', 'abc', '0.8x', NaN, Infinity, -Infinity, null, undefined, {}, []]) {
      expect(qualityOf(bad, 0.8), String(bad)).toBe(0.8);
    }
  });

  it('snaps to steps of 0.05, also for text input', () => {
    const cases: Array<[unknown, number]> = [
      [0.87, 0.85],
      [0.88, 0.9],
      [0.93, 0.95],
      ['0.72', 0.7],
      [' 0.64 ', 0.65],
      [0.9, 0.9],
      [0.5, 0.5],
      [1, 1],
    ];
    for (const [input, expected] of cases) expect(qualityOf(input, 0.9), String(input)).toBeCloseTo(expected, 8);
  });

  it('clamps into 0.5 to 1', () => {
    const cases: Array<[unknown, number]> = [
      [0, 0.5],
      [0.2, 0.5],
      [-3, 0.5],
      [1.2, 1],
      [5, 1],
      ['100', 1],
    ];
    for (const [input, expected] of cases) expect(qualityOf(input, 0.9), String(input)).toBeCloseTo(expected, 8);
  });
});

describe('exportSize', () => {
  it('multiplies both sides by the scale', () => {
    expect(allowed(2048, 2048, 1)).toEqual({ width: 2048, height: 2048 });
    expect(allowed(2048, 2048, 2)).toEqual({ width: 4096, height: 4096 });
    expect(allowed(2048, 2048, 4)).toEqual({ width: 8192, height: 8192 });
    expect(allowed(300, 120, 4)).toEqual({ width: 1200, height: 480 });
  });

  it('allows 1x for every valid map, up to 8192 x 8192 and down to 1 x 1', () => {
    expect(allowed(8192, 8192, 1)).toEqual({ width: 8192, height: 8192 });
    expect(allowed(8192, 1, 1)).toEqual({ width: 8192, height: 1 });
    expect(allowed(1, 8192, 1)).toEqual({ width: 1, height: 8192 });
    expect(allowed(1, 1, 1)).toEqual({ width: 1, height: 1 });
  });

  it('allows exactly 16384 px on a side when the pixel count fits', () => {
    expect(allowed(8192, 1, 2)).toEqual({ width: 16384, height: 2 });
    expect(allowed(1, 4096, 4)).toEqual({ width: 4, height: 16384 });
    expect(allowed(8192, 2, 2)).toEqual({ width: 16384, height: 4 });
  });

  it('refuses a side over 16384 px with the side cap, the scale and the size in the reason', () => {
    const wide = refused(8192, 1, 4);
    expect(wide).toMatch(/\b4x\b/);
    expect(wide).toContain('32768 × 4 px');
    expect(wide).toContain('16384');
    expect(wide).not.toContain('100000000');

    const high = refused(1, 8192, 4);
    expect(high).toContain('4 × 32768 px');
    expect(high).toContain('16384');
    expect(high).not.toContain('100000000');

    const justOver = refused(8193, 1, 2);
    expect(justOver).toContain('16386 × 2 px');
    expect(justOver).not.toContain('100000000');
  });

  it('checks the side cap before the pixel cap when both are broken', () => {
    const reason = refused(8192, 8192, 4);
    expect(reason).toContain('32768 × 32768 px');
    expect(reason).toContain('16384');
    expect(reason).not.toContain('100000000');
  });

  it('refuses over 100000000 pixels with the pixel cap, the scale and the size in the reason', () => {
    const four = refused(4096, 4096, 4);
    expect(four).toMatch(/\b4x\b/);
    expect(four).toContain('16384 × 16384 px');
    expect(four).toContain('100000000');

    const two = refused(8192, 8192, 2);
    expect(two).toMatch(/\b2x\b/);
    expect(two).toContain('16384 × 16384 px');
    expect(two).toContain('100000000');
  });

  it('allows exactly 100000000 pixels and refuses one row more', () => {
    expect(allowed(5000, 5000, 2)).toEqual({ width: 10000, height: 10000 });
    const reason = refused(5000, 5001, 2);
    expect(reason).toContain('10000 × 10002 px');
    expect(reason).toContain('100000000');
  });

  it('allows a 4096 x 4096 map at 2x and a 2048 x 2048 map at 4x', () => {
    expect(allowed(4096, 4096, 2)).toEqual({ width: 8192, height: 8192 });
    expect(allowed(2048, 2048, 4)).toEqual({ width: 8192, height: 8192 });
  });

  it('refuses an invalid scale or an invalid size and never throws', () => {
    for (const scale of [0, 3, 8, -1, 1.5, NaN, Infinity, '2', null, undefined, {}]) {
      expect(() => refused(100, 100, scale), `scale ${String(scale)}`).not.toThrow();
    }
    for (const size of [0, -1, 1.5, NaN, Infinity, '100', null, undefined, {}]) {
      expect(() => refused(size, 100, 2), `width ${String(size)}`).not.toThrow();
      expect(() => refused(100, size, 2), `height ${String(size)}`).not.toThrow();
    }
  });
});

describe('formatExportSize', () => {
  it('writes width, the multiplication sign U+00D7, height and px', () => {
    expect(sizeText(4096, 4096)).toBe('4096 × 4096 px');
    expect(sizeText(300, 120)).toBe('300 × 120 px');
    expect(sizeText(300, 120)).toContain('×');
  });
});

describe('exportFileName', () => {
  it('gives the project-based name unchanged for PNG at 1x', () => {
    for (const name of ['', 'My Kingdom!', '  Big Map  ', 'a/b\\c', 'x'.repeat(300)]) {
      expect(nameOf(name, 'png', 1), JSON.stringify(name)).toBe(projectFileName(name, 'png'));
    }
    expect(nameOf('', 'png', 1)).toBe('untitled-map.png');
  });

  it('uses .jpg for JPEG and puts @2x or @4x before the extension', () => {
    expect(nameOf('untitled-map', 'jpeg', 1)).toBe('untitled-map.jpg');
    expect(nameOf('untitled-map', 'png', 2)).toBe('untitled-map@2x.png');
    expect(nameOf('My Kingdom', 'jpeg', 4)).toBe('my-kingdom@4x.jpg');
    expect(nameOf('', 'jpeg', 2)).toBe('untitled-map@2x.jpg');
    expect(nameOf('Northmere', 'png', 4)).toBe('northmere@4x.png');
  });
});

describe('projectFileName with the jpg extension', () => {
  it('sanitises the name the same way and ends with .jpg', () => {
    expect(projectName('My Kingdom!', 'jpg')).toBe('my-kingdom.jpg');
    expect(projectName('', 'jpg')).toBe('untitled-map.jpg');
    expect(projectName('My Kingdom!', 'png')).toBe('my-kingdom.png');
    expect(projectName('My Kingdom!', 'json')).toBe('my-kingdom.json');
  });
});
