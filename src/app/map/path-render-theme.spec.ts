import { RIVER_COLOR, ROAD_COLOR, SEA_ROUTE_COLOR, drawPaths, seaRouteDash, type PathContext } from './path-render';
import type { PlacedPath } from './paths';
import { INK } from './symbol-art';
import { MAP_THEMES, themeSymbolColor, type MapTheme } from './themes';

/**
 * Path colours per theme (owner Q1): Parchment road in the Parchment ink, river and sea route in
 * distinct muted blue-grey tones; Monochrome greys with luminance road < sea route < river. Dash,
 * widths and river geometry are consistent across themes. The theme argument goes through a local cast.
 */

const drawPathsT = drawPaths as unknown as (ctx: PathContext, paths: readonly PlacedPath[], theme?: MapTheme) => void;

type Call = [string, ...unknown[]];

function recording(): { log: Call[]; context: PathContext } {
  const log: Call[] = [];
  const context = new Proxy({} as Record<string, unknown>, {
    get(_target, key): unknown {
      return (...args: unknown[]): void => {
        log.push([String(key), ...args]);
      };
    },
    set(_target, key, value): boolean {
      log.push([`set:${String(key)}`, value]);
      return true;
    },
  });
  return { log, context: context as unknown as PathContext };
}

const ROAD: PlacedPath = { kind: 'road', width: 3, points: [{ x: 5, y: 40 }, { x: 60, y: 35 }, { x: 90, y: 60 }] };
const RIVER: PlacedPath = { kind: 'river', width: 8, points: [{ x: 10, y: 10 }, { x: 30, y: 25 }, { x: 55, y: 20 }] };
const SEA_ROUTE: PlacedPath = { kind: 'sea-route', width: 5, points: [{ x: 20, y: 70 }, { x: 70, y: 80 }] };

function logOf(path: PlacedPath, theme?: MapTheme): Call[] {
  const rec = recording();
  drawPathsT(rec.context, [path], theme);
  return rec.log;
}

/** The water colour for rivers, or distinct stroke colours for the other paths. */
function strokeColors(path: PlacedPath, theme?: MapTheme): string[] {
  const values = logOf(path, theme)
    .filter((c: Call) => c[0] === 'set:strokeStyle' || (path.kind === 'river' && c[0] === 'set:fillStyle'))
    .map((c: Call) => String(c[1]).toLowerCase());
  if (path.kind === 'river') return values.slice(-1);
  return Array.from(new Set(values));
}

function strokeColor(path: PlacedPath, theme?: MapTheme): string {
  const colors = strokeColors(path, theme);
  expect(colors.length, `${path.kind} in ${theme ?? 'default'} uses one stroke colour`).toBe(1);
  return colors[0];
}

function rgb(color: string): [number, number, number] {
  expect(color).toMatch(/^#[0-9a-f]{6}$/);
  return [parseInt(color.slice(1, 3), 16), parseInt(color.slice(3, 5), 16), parseInt(color.slice(5, 7), 16)];
}

describe('path colours per theme', () => {
  it('draws the same path calls when the theme is omitted, undefined or coloured', () => {
    for (const path of [ROAD, RIVER, SEA_ROUTE]) {
      const omitted = logOf(path);
      expect(logOf(path, 'coloured'), path.kind).toEqual(omitted);
      expect(logOf(path, undefined), path.kind).toEqual(omitted);
    }
  });

  it('keeps the Coloured path colours', () => {
    expect(strokeColor(ROAD, 'coloured')).toBe(ROAD_COLOR);
    expect(strokeColor(RIVER, 'coloured')).toBe(RIVER_COLOR);
    expect(strokeColor(SEA_ROUTE, 'coloured')).toBe(SEA_ROUTE_COLOR);
  });

  it('strokes the Parchment road in the Parchment ink', () => {
    expect(strokeColor(ROAD, 'parchment')).toBe(themeSymbolColor('parchment', INK).toLowerCase());
  });

  it('strokes the Parchment river and sea route in muted blue-grey tones', () => {
    for (const path of [RIVER, SEA_ROUTE]) {
      const [r, g, b] = rgb(strokeColor(path, 'parchment'));
      expect(b >= r && b >= g, `${path.kind} ${r},${g},${b} leans blue`).toBe(true);
    }
  });

  it('gives the Parchment road, river and sea route three distinct colours', () => {
    const colours = [ROAD, RIVER, SEA_ROUTE].map((p) => strokeColor(p, 'parchment'));
    expect(new Set(colours).size).toBe(3);
  });

  it('strokes every Monochrome path in a grey, the road in the Monochrome ink', () => {
    for (const path of [ROAD, RIVER, SEA_ROUTE]) {
      const [r, g, b] = rgb(strokeColor(path, 'monochrome'));
      expect(r === g && g === b, `${path.kind} ${r},${g},${b}`).toBe(true);
    }
    expect(strokeColor(ROAD, 'monochrome')).toBe(themeSymbolColor('monochrome', INK).toLowerCase());
  });

  it('gets lighter from the Monochrome road to the sea route to the river', () => {
    const road = rgb(strokeColor(ROAD, 'monochrome'))[0];
    const sea = rgb(strokeColor(SEA_ROUTE, 'monochrome'))[0];
    const river = rgb(strokeColor(RIVER, 'monochrome'))[0];
    expect(road).toBeLessThan(sea);
    expect(sea).toBeLessThan(river);
  });

  it('keeps the dash, widths, curve calls and order unchanged in every theme', () => {
    const colourWrites = (c: Call): boolean => c[0] !== 'set:strokeStyle' && c[0] !== 'set:fillStyle';
    for (const path of [ROAD, RIVER, SEA_ROUTE]) {
      const base = logOf(path, 'coloured').filter(colourWrites);
      for (const theme of MAP_THEMES) {
        const log = logOf(path, theme);
        expect(log.filter(colourWrites), `${path.kind} ${theme}`).toEqual(base);
        expect(log.filter((c: Call) => c[0] === 'set:strokeStyle').length, `${path.kind} ${theme}`).toBe(
          logOf(path, 'coloured').filter((c: Call) => c[0] === 'set:strokeStyle').length,
        );
      }
    }
  });

  it('dashes the sea route as before in every theme and leaves roads solid', () => {
    for (const theme of MAP_THEMES) {
      const dash = (path: PlacedPath): unknown[][] =>
        logOf(path, theme)
          .filter((c: Call) => c[0] === 'setLineDash')
          .map((c: Call) => c.slice(1) as unknown[]);
      expect(dash(SEA_ROUTE), theme).toEqual([[seaRouteDash(SEA_ROUTE.width)]]);
      expect(dash(ROAD), theme).toEqual([[[]]]);
    }
  });

  it('still throws for an unknown path kind before touching the context, in every theme', () => {
    const bad = { kind: 'canal', width: 3, points: ROAD.points } as unknown as PlacedPath;
    for (const theme of MAP_THEMES) {
      const rec = recording();
      expect(() => drawPathsT(rec.context, [bad], theme), theme).toThrow();
      expect(rec.log, theme).toEqual([]);
    }
  });
});
