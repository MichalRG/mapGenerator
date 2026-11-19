import { TerrainCode } from '../map/catalog';
import { buildCoastline } from '../map/coastline';
import { buildCoastlineLayers, countCoastalCells } from '../map/coastline-cap';
import { createMapProject, type MapProject } from '../map/map-project';
import { buildPaperLook } from '../map/paper-look';
import { drawInnerShading } from '../map/paper-look-render';
import { buildShadingLines, type PaperShadingLines } from '../map/shading-lines';
import type { MapTheme } from '../map/themes';
import { buildMapLayers } from './png-export';

// P1 DEBT D4: every producer of the paper look (canvas build, exports) carries the same shading
// lines, and the shading strokes follow those lines instead of the outline contours.

const SLOW = 60000;
const THEMES: readonly MapTheme[] = ['parchment', 'monochrome'];

type ParityCall = [string, ...unknown[]];

function island(): MapProject {
  const p = createMapProject({ width: 256, height: 256 });
  for (let row = 0; row < p.rows; row++) {
    for (let col = 0; col < p.columns; col++) {
      if (col * 2 < row + 32) p.terrain[row * p.columns + col] = TerrainCode.Land;
    }
  }
  return p;
}

const canon = (value: unknown): string =>
  JSON.stringify(value, (_key: string, v: unknown) => (ArrayBuffer.isView(v) ? Array.from(v as unknown as number[]) : v));

const linesOf = (look: unknown): unknown => (look as PaperShadingLines).shadingLines;

describe('shading lines in the paper look', () => {
  it('gives the canvas build and the export build the same look as buildPaperLook', () => {
    for (const theme of THEMES) {
      const p = island();
      const expected = canon(buildPaperLook(p, theme));
      const lines = canon(buildShadingLines(buildCoastline(p, theme).contours));
      const canvas = buildCoastlineLayers(p, theme).look;
      const exported = buildMapLayers(p, theme).look;
      expect(canon(canvas), theme).toBe(expected);
      expect(canon(exported), theme).toBe(expected);
      expect(canon(linesOf(canvas)), theme).toBe(lines);
      expect(canon(linesOf(exported)), theme).toBe(lines);
    }
  }, SLOW);

  it('gives the same look whether or not the built coastline is passed in', () => {
    const build = buildPaperLook as unknown as (p: MapProject, t: MapTheme, g?: unknown, c?: unknown) => unknown;
    for (const theme of THEMES) {
      const p = island();
      expect(canon(build(p, theme, undefined, buildCoastline(p, theme)))).toBe(canon(build(p, theme)));
    }
  }, SLOW);

  it('strokes the shading lines of the look, not the outline contours, in every step', () => {
    for (const theme of THEMES) {
      const p = island();
      const geometry = buildCoastline(p, theme);
      const look = buildPaperLook(p, theme);
      const lines = (linesOf(look) as Array<{ points: Float64Array }>).filter((l) => l.points.length >= 4);
      const log: ParityCall[] = [];
      const ctx = new Proxy({} as Record<string, unknown>, {
        get: (_t, key) => (...args: unknown[]): void => {
          log.push([String(key), ...args]);
        },
        set: (_t, key, value) => {
          log.push([`set:${String(key)}`, value]);
          return true;
        },
      });
      drawInnerShading(ctx as never, geometry, look);
      const expected: number[] = [];
      for (const l of lines) expected.push(l.points[0], l.points[1], ...Array.from(l.points.subarray(2)));
      let strokes = 0;
      let current: number[] = [];
      let inClip = true;
      for (const call of log) {
        if (call[0] === 'clip') inClip = false;
        if (inClip) continue;
        if (call[0] === 'beginPath') current = [];
        if (call[0] === 'moveTo' || call[0] === 'lineTo') current.push(Number(call[1]), Number(call[2]));
        if (call[0] === 'stroke') {
          strokes++;
          expect(current.length, theme).toBe(expected.length);
          for (let i = 0; i < expected.length; i++) if (current[i] !== expected[i]) throw new Error(`${theme}: stroke ${strokes} differs at ${i}`);
        }
      }
      expect(strokes, theme).toBe(look!.shading.length);
    }
  }, SLOW);

  it('still gives no look for Coloured, an omitted theme and an unknown theme', () => {
    const p = island();
    const build = buildPaperLook as unknown as (p: MapProject, t?: unknown) => unknown;
    expect(build(p, 'coloured')).toBeNull();
    expect(build(p)).toBeNull();
    expect(build(p, 'sepia')).toBeNull();
    expect(buildCoastlineLayers(p, 'coloured').look).toBeNull();
    expect(buildMapLayers(p, 'coloured').look).toBeNull();
  });

  it('still gives empty geometry, no look and capped above the cap', () => {
    const p = island();
    const limit = countCoastalCells(p) - 1;
    for (const theme of THEMES) {
      const layers = buildCoastlineLayers(p, theme, null, limit);
      expect(layers.capped, theme).toBe(true);
      expect(layers.look, theme).toBeNull();
      expect(layers.geometry.contours.length, theme).toBe(0);
      expect(layers.geometry.fringe.length, theme).toBe(0);
    }
  });
});
