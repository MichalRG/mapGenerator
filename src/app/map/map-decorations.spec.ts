import {
  compassLayout,
  frameLayout,
  projectBorderFrame,
  projectCompassRose,
  setProjectBorderFrame,
  setProjectCompassRose,
  type CompassLayout,
  type FrameLayout,
} from './map-decorations';
import { createMapProject, type MapProject } from './map-project';
import { setProjectTheme } from './themes';

/**
 * Map decorations (P1 THEME T3): the optional border frame and compass rose settings and their layout
 * numbers. Settings keys exist only while true. Not-yet-typed settings members are read through the
 * local DecorationKeys cast, and invalid sizes or settings go through unknown casts.
 */

interface DecorationKeys {
  borderFrame?: unknown;
  compassRose?: unknown;
}

interface SizeInput {
  width: number;
  height: number;
}

const keysOf = (project: MapProject): DecorationKeys => project.settings as unknown as DecorationKeys;
const withSettings = (settings: unknown): MapProject => ({ settings }) as unknown as MapProject;
const badSize = (value: unknown): SizeInput => value as SizeInput;

function mustFrame(size: SizeInput): FrameLayout {
  const layout = frameLayout(size);
  if (!layout) throw new Error(`expected a frame layout for ${size.width} x ${size.height}`);
  return layout;
}

function mustCompass(size: SizeInput, frameOn: boolean): CompassLayout {
  const layout = compassLayout(size, frameOn);
  if (!layout) throw new Error(`expected a compass layout for ${size.width} x ${size.height}`);
  return layout;
}

const EPS = 1e-9;

describe('map decoration settings', () => {
  it('starts a new project with settings of exactly the name and both decorations off', () => {
    const project = createMapProject({ width: 256, height: 256 });
    expect(Object.keys(project.settings)).toEqual(['name']);
    expect(projectBorderFrame(project)).toBe(false);
    expect(projectCompassRose(project)).toBe(false);
  });

  it('reads false for a settings object without the keys and for a missing settings object', () => {
    expect(projectBorderFrame(withSettings({ name: 'x' }))).toBe(false);
    expect(projectCompassRose(withSettings({ name: 'x' }))).toBe(false);
    expect(projectBorderFrame(withSettings({ name: 'x', theme: 'parchment' }))).toBe(false);
    expect(projectBorderFrame(withSettings(undefined))).toBe(false);
    expect(projectCompassRose(withSettings(null))).toBe(false);
  });

  it('reads false for every value that is not exactly true', () => {
    const values: unknown[] = [false, 'yes', 'true', 1, 0, null, undefined, {}, [], [true], 'on'];
    for (const value of values) {
      const project = withSettings({ name: 'x', borderFrame: value, compassRose: value });
      expect(projectBorderFrame(project), JSON.stringify(value)).toBe(false);
      expect(projectCompassRose(project), JSON.stringify(value)).toBe(false);
    }
  });

  it('reads true only for an own key that holds true, and each key on its own', () => {
    expect(projectBorderFrame(withSettings({ name: 'x', borderFrame: true }))).toBe(true);
    expect(projectCompassRose(withSettings({ name: 'x', borderFrame: true }))).toBe(false);
    expect(projectCompassRose(withSettings({ name: 'x', compassRose: true }))).toBe(true);
    expect(projectBorderFrame(withSettings({ name: 'x', compassRose: true }))).toBe(false);
  });

  it('does not read a key inherited from the prototype', () => {
    const inherited = Object.create({ borderFrame: true, compassRose: true }) as Record<string, unknown>;
    inherited['name'] = 'x';
    expect(projectBorderFrame(withSettings(inherited))).toBe(false);
    expect(projectCompassRose(withSettings(inherited))).toBe(false);
  });

  it('stores true under the key and deletes the key for false, one setting at a time', () => {
    const project = createMapProject({ width: 256, height: 256 });
    setProjectBorderFrame(project, true);
    expect(keysOf(project).borderFrame).toBe(true);
    expect(projectBorderFrame(project)).toBe(true);
    expect(projectCompassRose(project)).toBe(false);
    expect(Object.keys(project.settings)).toEqual(['name', 'borderFrame']);

    setProjectCompassRose(project, true);
    expect(keysOf(project).compassRose).toBe(true);
    expect(projectCompassRose(project)).toBe(true);

    setProjectBorderFrame(project, false);
    expect(Object.keys(project.settings)).toEqual(['name', 'compassRose']);
    expect(projectBorderFrame(project)).toBe(false);
    expect(projectCompassRose(project)).toBe(true);

    setProjectCompassRose(project, false);
    expect(Object.keys(project.settings)).toEqual(['name']);
  });

  it('is idempotent and leaves the name and theme alone', () => {
    const project = createMapProject({ width: 256, height: 256 });
    project.settings.name = 'Keep me';
    setProjectTheme(project, 'monochrome');
    setProjectBorderFrame(project, true);
    setProjectBorderFrame(project, true);
    setProjectCompassRose(project, true);
    expect(project.settings.name).toBe('Keep me');
    expect(project.settings.theme).toBe('monochrome');
    setProjectBorderFrame(project, false);
    setProjectBorderFrame(project, false);
    setProjectCompassRose(project, false);
    expect(project.settings).toEqual({ name: 'Keep me', theme: 'monochrome' });
  });
});

describe('frameLayout', () => {
  it('gives no layout when the smaller side is under 128 units', () => {
    const sizes: SizeInput[] = [
      { width: 127, height: 127 },
      { width: 127.9, height: 4000 },
      { width: 4000, height: 100 },
      { width: 1, height: 1 },
    ];
    for (const size of sizes) expect(frameLayout(size), JSON.stringify(size)).toBeNull();
  });

  it('gives a layout from 128 units up, on either axis', () => {
    expect(frameLayout({ width: 128, height: 128 })).not.toBeNull();
    expect(frameLayout({ width: 128, height: 5000 })).not.toBeNull();
    expect(frameLayout({ width: 5000, height: 128 })).not.toBeNull();
  });

  it('gives no frame layout for a missing, non-finite or non-positive size and never throws', () => {
    const invalid: unknown[] = [
      null,
      undefined,
      {},
      { width: 500 },
      { height: 500 },
      { width: NaN, height: 500 },
      { width: 500, height: NaN },
      { width: Infinity, height: 500 },
      { width: 500, height: -Infinity },
      { width: 0, height: 500 },
      { width: 500, height: 0 },
      { width: -500, height: 500 },
      { width: 500, height: -500 },
    ];
    for (const value of invalid) {
      expect(() => frameLayout(badSize(value)), JSON.stringify(value)).not.toThrow();
      expect(frameLayout(badSize(value)), JSON.stringify(value)).toBeNull();
    }
  });

  it('uses a margin of exactly 0.03 of the smaller side, not rounded', () => {
    const layout = mustFrame({ width: 2048, height: 2048 });
    expect(layout.margin).toBeCloseTo(61.44, 9);
    expect(layout.outerWidth).toBeCloseTo(4, 9);
    expect(layout.innerWidth).toBeCloseTo(1.5, 9);
    const odd = mustFrame({ width: 1000, height: 777 });
    expect(odd.margin).toBeCloseTo(0.03 * 777, 9);
  });

  it('shrinks the margin and the line widths on the smallest map', () => {
    const layout = mustFrame({ width: 128, height: 128 });
    expect(layout.margin).toBeCloseTo(3.84, 9);
    expect(layout.outerWidth).toBeCloseTo(0.96, 9);
    expect(layout.innerWidth).toBeCloseTo(0.384, 9);
  });

  it('uses the smaller side on a non-square map', () => {
    const layout = mustFrame({ width: 3000, height: 1000 });
    expect(layout.margin).toBeCloseTo(30, 9);
    expect(layout.outerWidth).toBeCloseTo(4, 9);
    expect(layout.innerWidth).toBeCloseTo(1.5, 9);
  });

  it('keeps both lines inside the band with the outer line nearer the edge and a gap between them', () => {
    const sizes: SizeInput[] = [
      { width: 128, height: 128 },
      { width: 130, height: 400 },
      { width: 256, height: 256 },
      { width: 512, height: 512 },
      { width: 2048, height: 2048 },
      { width: 8192, height: 8192 },
      { width: 9000, height: 600 },
    ];
    for (const size of sizes) {
      const layout = mustFrame(size);
      const label = `${size.width} x ${size.height}`;
      const outerFrom = layout.outerInset - layout.outerWidth / 2;
      const outerTo = layout.outerInset + layout.outerWidth / 2;
      const innerFrom = layout.innerInset - layout.innerWidth / 2;
      const innerTo = layout.innerInset + layout.innerWidth / 2;
      expect(layout.outerWidth, label).toBeGreaterThan(0);
      expect(layout.innerWidth, label).toBeGreaterThan(0);
      expect(outerFrom, label).toBeGreaterThanOrEqual(-EPS);
      expect(innerTo, label).toBeLessThanOrEqual(layout.margin + EPS);
      expect(outerTo, label).toBeLessThan(innerFrom);
    }
  });
});

describe('compassLayout', () => {
  it('gives no layout when the smaller side is under 128 units, with the frame on or off', () => {
    for (const frameOn of [true, false]) {
      expect(compassLayout({ width: 127, height: 127 }, frameOn)).toBeNull();
      expect(compassLayout({ width: 4000, height: 100 }, frameOn)).toBeNull();
      expect(compassLayout({ width: 128, height: 128 }, frameOn)).not.toBeNull();
    }
  });

  it('gives no compass layout for a missing, non-finite or non-positive size and never throws', () => {
    const invalid: unknown[] = [null, undefined, {}, { width: 500 }, { width: NaN, height: 500 }, { width: Infinity, height: 500 }, { width: 0, height: 500 }, { width: 500, height: -1 }];
    for (const value of invalid) {
      expect(() => compassLayout(badSize(value), true), JSON.stringify(value)).not.toThrow();
      expect(compassLayout(badSize(value), true), JSON.stringify(value)).toBeNull();
      expect(compassLayout(badSize(value), false), JSON.stringify(value)).toBeNull();
    }
  });

  it('sits in the bottom-right corner inside the frame line when the frame is on', () => {
    const layout = mustCompass({ width: 2048, height: 2048 }, true);
    expect(layout.size).toBeCloseTo(245.76, 9);
    expect(layout.centerX).toBeCloseTo(1822.72, 9);
    expect(layout.centerY).toBeCloseTo(1822.72, 9);
  });

  it('sits in the bottom-right corner at the padding from the map edge when the frame is off', () => {
    const layout = mustCompass({ width: 2048, height: 2048 }, false);
    expect(layout.size).toBeCloseTo(245.76, 9);
    expect(layout.centerX).toBeCloseTo(1884.16, 9);
    expect(layout.centerY).toBeCloseTo(1884.16, 9);
  });

  it('caps the diameter at 320 units on a large map', () => {
    const layout = mustCompass({ width: 4096, height: 4096 }, false);
    expect(layout.size).toBeCloseTo(320, 9);
    // The padding still grows with the map: 0.02 x 4096 from the edge.
    expect(layout.left + layout.size).toBeCloseTo(4096 - 81.92, 9);
    expect(layout.top + layout.size).toBeCloseTo(4096 - 81.92, 9);
  });

  it('keeps to the bottom-right corner of the real width and height on a non-square map', () => {
    const off = mustCompass({ width: 3000, height: 1000 }, false);
    expect(off.size).toBeCloseTo(120, 9);
    expect(off.centerX).toBeCloseTo(2920, 9);
    expect(off.centerY).toBeCloseTo(920, 9);
    const on = mustCompass({ width: 3000, height: 1000 }, true);
    expect(on.centerX).toBeCloseTo(2890, 9);
    expect(on.centerY).toBeCloseTo(890, 9);
  });

  it('moves the box inward by exactly the margin when the frame is turned on', () => {
    for (const size of [{ width: 128, height: 128 }, { width: 640, height: 480 }, { width: 2048, height: 2048 }]) {
      const frame = mustFrame(size);
      const off = mustCompass(size, false);
      const on = mustCompass(size, true);
      expect(off.centerX - on.centerX, `${size.width}`).toBeCloseTo(frame.margin, 9);
      expect(off.centerY - on.centerY, `${size.width}`).toBeCloseTo(frame.margin, 9);
      expect(on.size, `${size.width}`).toBeCloseTo(off.size, 9);
    }
  });

  it('keeps the whole box inside the map on every size, with the frame on or off', () => {
    const sizes: SizeInput[] = [
      { width: 128, height: 128 },
      { width: 128, height: 9000 },
      { width: 9000, height: 128 },
      { width: 512, height: 300 },
      { width: 2048, height: 2048 },
      { width: 8192, height: 8192 },
    ];
    for (const size of sizes) {
      for (const frameOn of [true, false]) {
        const layout = mustCompass(size, frameOn);
        const label = `${size.width} x ${size.height} frame ${frameOn}`;
        expect(layout.left, label).toBeGreaterThanOrEqual(0);
        expect(layout.top, label).toBeGreaterThanOrEqual(0);
        expect(layout.left + layout.size, label).toBeLessThanOrEqual(size.width + EPS);
        expect(layout.top + layout.size, label).toBeLessThanOrEqual(size.height + EPS);
        expect(layout.centerX, label).toBeCloseTo(layout.left + layout.size / 2, 9);
        expect(layout.centerY, label).toBeCloseTo(layout.top + layout.size / 2, 9);
      }
    }
  });
});
