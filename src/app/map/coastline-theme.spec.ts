import { BiomeCode, TerrainCode } from './catalog';
import {
  buildCoastline,
  type CoastContour,
  type CoastFringeCell,
  type CoastlineGeometry,
} from './coastline';
import { COASTLINE_COLOR, COASTLINE_WIDTH, coastlineFillStyle, drawCoastline, type CoastlineContext } from './coastline-render';
import { createMapProject, type MapProject } from './map-project';
import { cellColor } from './raster-renderer';
import { INK } from './symbol-art';
import { MAP_THEMES, themeSymbolColor, type MapTheme } from './themes';

/**
 * The theme reaches the coastline: buildCoastline(project, theme) keeps the geometry and recolours the
 * fringe fills; drawCoastline(ctx, geometry, theme) strokes the outline in the theme ink. Theme
 * arguments go through local casts so these specs compile before the production signatures widen.
 */

type Rgb = readonly [number, number, number];
const cellColorT = cellColor as unknown as (t: number, b: number, theme?: MapTheme) => Rgb;
const buildT = buildCoastline as unknown as (project: MapProject, theme?: MapTheme) => CoastlineGeometry;
const drawT = drawCoastline as unknown as (ctx: CoastlineContext, geometry: CoastlineGeometry, theme?: MapTheme) => void;

type Call = [string, ...unknown[]];

interface Recording {
  log: Call[];
  gets: string[];
  context: CoastlineContext;
}

function recording(): Recording {
  const log: Call[] = [];
  const gets: string[] = [];
  const context = new Proxy({} as Record<string, unknown>, {
    get(_target, key): unknown {
      gets.push(String(key));
      return (...args: unknown[]): void => {
        log.push([String(key), ...args]);
      };
    },
    set(_target, key, value): boolean {
      log.push([`set:${String(key)}`, value]);
      return true;
    },
  });
  return { log, gets, context: context as unknown as CoastlineContext };
}

/** A forested island with a lake, a bay of Water and Land on the frame, so every fringe colour occurs. */
function coastalProject(): MapProject {
  const project = createMapProject({ width: 64, height: 48 });
  const put = (col: number, row: number, terrain: number, biome: number): void => {
    project.terrain[row * project.columns + col] = terrain;
    project.biome[row * project.columns + col] = biome;
  };
  for (let row = 2; row <= 8; row++) {
    for (let col = 2; col <= 9; col++) put(col, row, TerrainCode.Land, col < 6 ? BiomeCode.Forest : BiomeCode.Sand);
  }
  put(5, 5, TerrainCode.Water, BiomeCode.None);
  put(6, 5, TerrainCode.Water, BiomeCode.None);
  put(0, 9, TerrainCode.Land, BiomeCode.Grass);
  put(0, 10, TerrainCode.Land, BiomeCode.Snow);
  for (let row = 3; row <= 4; row++) for (let col = 11; col <= 13; col++) put(col, row, TerrainCode.Water, BiomeCode.None);
  put(10, 3, TerrainCode.Land, BiomeCode.Hills);
  return project;
}

function sameFloats(a: ArrayLike<number>, b: ArrayLike<number>): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

const hex = (color: string): string => color.toLowerCase();
const inkOf = (theme: MapTheme): string => hex(themeSymbolColor(theme, INK));

/** Maps a Coloured fringe colour to the same cell's colour in another theme, over every terrain/biome pair. */
function recolour(theme: MapTheme): Map<string, Rgb> {
  const table = new Map<string, Rgb>();
  for (const terrain of [TerrainCode.Sea, TerrainCode.Water, TerrainCode.Land]) {
    for (let biome = 0; biome <= 7; biome++) {
      table.set(cellColorT(terrain, biome, 'coloured').join(','), cellColorT(terrain, biome, theme));
    }
  }
  return table;
}

describe('buildCoastline with a theme', () => {
  it('keeps the contours, fill rings and fringe positions, sizes and sides in every theme', () => {
    const project = coastalProject();
    const base = buildT(project, 'coloured');
    expect(base.contours.length).toBeGreaterThan(0);
    expect(base.fringe.length).toBeGreaterThan(0);
    for (const theme of MAP_THEMES) {
      const g = buildT(project, theme);
      expect(g.width, theme).toBe(base.width);
      expect(g.height, theme).toBe(base.height);
      expect(g.contours.length, theme).toBe(base.contours.length);
      g.contours.forEach((c: CoastContour, i: number) => {
        expect(c.closed, `${theme} contour ${i}`).toBe(base.contours[i].closed);
        expect(sameFloats(c.points, base.contours[i].points), `${theme} contour ${i}`).toBe(true);
      });
      expect(g.fillRings.length, theme).toBe(base.fillRings.length);
      g.fillRings.forEach((ring: Float64Array, i: number) => {
        expect(sameFloats(ring, base.fillRings[i]), `${theme} ring ${i}`).toBe(true);
      });
      expect(g.fringe.length, theme).toBe(base.fringe.length);
      g.fringe.forEach((cell: CoastFringeCell, i: number) => {
        const b = base.fringe[i];
        expect([cell.col, cell.row, cell.x, cell.y, cell.width, cell.height, cell.side], `${theme} cell ${i}`).toEqual([
          b.col,
          b.row,
          b.x,
          b.y,
          b.width,
          b.height,
          b.side,
        ]);
      });
    }
  });

  it('gives every fringe cell the colour of its chosen neighbour in the theme', () => {
    const project = coastalProject();
    const base = buildT(project, 'coloured');
    for (const theme of ['parchment', 'monochrome'] as const) {
      const table = recolour(theme);
      const g = buildT(project, theme);
      g.fringe.forEach((cell: CoastFringeCell, i: number) => {
        const expected = table.get(base.fringe[i].rgb.join(','));
        expect(expected, `${theme} cell ${i} has a Coloured colour`).toBeDefined();
        expect(Array.from(cell.rgb), `${theme} cell ${i}`).toEqual(Array.from(expected as Rgb));
      });
      // The map really changed colour, so a theme that is ignored cannot pass.
      expect(g.fringe.some((cell: CoastFringeCell, i: number) => cell.rgb.join(',') !== base.fringe[i].rgb.join(','))).toBe(true);
    }
  });

  it('builds the Coloured fringe when the theme is omitted or coloured', () => {
    const project = coastalProject();
    const omitted = buildT(project);
    const explicit = buildT(project, 'coloured');
    expect(omitted.fringe.map((c: CoastFringeCell) => Array.from(c.rgb))).toEqual(
      explicit.fringe.map((c: CoastFringeCell) => Array.from(c.rgb)),
    );
  });
});

describe('drawCoastline with a theme', () => {
  function logFor(project: MapProject, theme?: MapTheme): Recording {
    const rec = recording();
    drawT(rec.context, buildT(project, theme), theme);
    return rec;
  }

  it('strokes the outline once, in the theme ink, in every theme', () => {
    const project = coastalProject();
    for (const theme of MAP_THEMES) {
      const strokes = logFor(project, theme).log.filter((c: Call) => c[0] === 'set:strokeStyle');
      expect(strokes.length, theme).toBe(1);
      expect(hex(String(strokes[0][1])), theme).toBe(inkOf(theme));
    }
  });

  it('strokes the Coloured outline in INK, the same as COASTLINE_COLOR, when the theme is omitted', () => {
    const rec = logFor(coastalProject());
    const strokes = rec.log.filter((c: Call) => c[0] === 'set:strokeStyle');
    expect(strokes.map((c: Call) => c[1])).toEqual([COASTLINE_COLOR]);
    expect(COASTLINE_COLOR).toBe(INK);
  });

  it('keeps the outline width, joins, caps and clip in every theme', () => {
    const project = coastalProject();
    const base = logFor(project, 'coloured');
    for (const theme of MAP_THEMES) {
      const rec = logFor(project, theme);
      const width = rec.log.filter((c: Call) => c[0] === 'set:lineWidth');
      expect(width.map((c: Call) => c[1]), theme).toEqual([COASTLINE_WIDTH]);
      // Everything except the colour values has the same shape and order as in Coloured.
      expect(rec.log.map((c: Call) => c[0]), theme).toEqual(base.log.map((c: Call) => c[0]));
      const flat = (log: Call[]): Call[] => log.filter((c: Call) => c[0] !== 'set:strokeStyle' && c[0] !== 'set:fillStyle');
      expect(flat(rec.log), theme).toEqual(flat(base.log));
    }
  });

  it('fills the fringe in the colours of the theme', () => {
    const project = coastalProject();
    for (const theme of ['parchment', 'monochrome'] as const) {
      const g = buildT(project, theme);
      const rec = recording();
      drawT(rec.context, g, theme);
      const fills = new Set(rec.log.filter((c: Call) => c[0] === 'set:fillStyle').map((c: Call) => hex(String(c[1]))));
      const expected = new Set(g.fringe.map((cell: CoastFringeCell) => coastlineFillStyle(cell.rgb)));
      expect(fills, theme).toEqual(expected);
    }
  });

  it('touches no context member for a map without a coastline, in every theme', () => {
    const sea = createMapProject({ width: 64, height: 48 });
    for (const theme of MAP_THEMES) {
      const rec = logFor(sea, theme);
      expect(rec.log, theme).toEqual([]);
      expect(rec.gets, theme).toEqual([]);
    }
  });
});
