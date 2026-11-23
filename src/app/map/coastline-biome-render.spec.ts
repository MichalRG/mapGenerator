import { resolveCell, rasterizeSegment } from './brush';
import { BiomeCode, DEFAULT_LAND_BIOME, TerrainCode } from './catalog';
import { buildCoastline, type CoastlineGeometry } from './coastline';
import { coastlineFillStyle, drawCoastline, drawVisibleCoastline, type CoastlineContext, type PaperLookContext } from './coastline-render';
import type { TerrainVisibility } from './layers';
import { CELL_SIZE, createMapProject, type MapProject } from './map-project';
import { buildPaperLook } from './paper-look';
import { cellColor } from './raster-renderer';
import type { TextureFills } from './texture-render';
import type { MapTheme } from './themes';

// P1 DEBT D5: what the shared coastline drawing shows. A replaying recorder follows paths, clips and
// fills; the colour at a point is the last fill that covers it under every active clip, else the raster
// underlay (the colour of the cell). The drawing is judged by the colours it shows, not by call counts.

const SLOW = 60000;
const THEMES: readonly MapTheme[] = ['coloured', 'parchment', 'monochrome'];
const LAND = TerrainCode.Land;
const SEA = TerrainCode.Sea;
const WATER = TerrainCode.Water;
const G = BiomeCode.Grass;
const F = BiomeCode.Forest;
const S = BiomeCode.Sand;

type RuleName = 'evenodd' | 'nonzero';
type ReplayPath = { readonly polys: number[][]; readonly rule: RuleName };
type ReplayFill = ReplayPath & { readonly style: string; readonly clips: readonly ReplayPath[]; readonly ringBuilt: boolean };
type ReplayEvent =
  | { readonly kind: 'fill'; readonly fill: ReplayFill }
  | { readonly kind: 'stroke' }
  | { readonly kind: 'marker'; readonly name: string };
type SamplePt = { readonly x: number; readonly y: number };

interface Replay {
  ctx: PaperLookContext;
  readonly events: ReplayEvent[];
  calls: number;
  saves: number;
  restores: number;
  mark(name: string): void;
}

function replayer(throwOnRingFill = false): Replay {
  const events: ReplayEvent[] = [];
  let polys: number[][] = [];
  let ringBuilt = false;
  let style = '';
  const clips: ReplayPath[] = [];
  const stack: number[] = [];
  const state: Replay = {
    ctx: null as unknown as PaperLookContext,
    events,
    calls: 0,
    saves: 0,
    restores: 0,
    mark: (name: string): void => {
      events.push({ kind: 'marker', name });
    },
  };
  const rule = (arg: unknown): RuleName => (arg === 'evenodd' ? 'evenodd' : 'nonzero');
  const methods: Record<string, (...args: unknown[]) => void> = {
    save: () => {
      state.saves++;
      stack.push(clips.length);
    },
    restore: () => {
      state.restores++;
      clips.length = stack.pop() ?? 0;
    },
    beginPath: () => {
      polys = [];
      ringBuilt = false;
    },
    rect: (x, y, w, h) => {
      const [a, b, c, d] = [x as number, y as number, w as number, h as number];
      polys.push([a, b, a + c, b, a + c, b + d, a, b + d]);
    },
    moveTo: (x, y) => {
      polys.push([x as number, y as number]);
      ringBuilt = true;
    },
    lineTo: (x, y) => {
      polys[polys.length - 1]?.push(x as number, y as number);
    },
    clip: (r) => {
      clips.push({ polys: polys.map((p) => p.slice()), rule: rule(r) });
    },
    fill: (r) => {
      if (throwOnRingFill && ringBuilt) throw new Error('fill failed');
      events.push({
        kind: 'fill',
        fill: { polys: polys.map((p) => p.slice()), rule: rule(r), style, clips: clips.slice(), ringBuilt },
      });
    },
    stroke: () => {
      events.push({ kind: 'stroke' });
    },
  };
  const target: Record<string, unknown> = {};
  state.ctx = new Proxy(target, {
    get(_t, key): unknown {
      const name = String(key);
      return (...args: unknown[]): void => {
        state.calls++;
        methods[name]?.(...args);
      };
    },
    set(_t, key, value): boolean {
      if (key === 'fillStyle') style = String(value);
      return true;
    },
  }) as unknown as PaperLookContext;
  return state;
}

function winding(poly: readonly number[], x: number, y: number): number {
  let w = 0;
  const n = poly.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const [xi, yi, xj, yj] = [poly[2 * i], poly[2 * i + 1], poly[2 * j], poly[2 * j + 1]];
    if (yj <= y) {
      if (yi > y && (xi - xj) * (y - yj) - (x - xj) * (yi - yj) > 0) w++;
    } else if (yi <= y && (xi - xj) * (y - yj) - (x - xj) * (yi - yj) < 0) w--;
  }
  return w;
}

function covers(path: ReplayPath, x: number, y: number): boolean {
  if (path.rule === 'evenodd') {
    let inside = false;
    for (const poly of path.polys) {
      const n = poly.length / 2;
      for (let i = 0, j = n - 1; i < n; j = i++) {
        const [xi, yi, xj, yj] = [poly[2 * i], poly[2 * i + 1], poly[2 * j], poly[2 * j + 1]];
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
      }
    }
    return inside;
  }
  let total = 0;
  for (const poly of path.polys) total += winding(poly, x, y);
  return total !== 0;
}

function colourAt(replay: Replay, p: MapProject, theme: MapTheme, x: number, y: number): string {
  const col = Math.min(p.columns - 1, Math.floor(x / CELL_SIZE));
  const row = Math.min(p.rows - 1, Math.floor(y / CELL_SIZE));
  const i = row * p.columns + col;
  let style = coastlineFillStyle(cellColor(p.terrain[i], p.biome[i], theme));
  for (const e of replay.events) {
    if (e.kind !== 'fill') continue;
    const f = e.fill;
    if (f.clips.every((c) => covers(c, x, y)) && covers(f, x, y)) style = f.style;
  }
  return style;
}

const landStyle = (biome: number, theme: MapTheme): string => coastlineFillStyle(cellColor(LAND, biome, theme));

type CellSpec = (col: number, row: number) => readonly [number, number];

function gridProject(columns: number, rows: number, spec: CellSpec): MapProject {
  const p = createMapProject({ width: columns * CELL_SIZE, height: rows * CELL_SIZE });
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < columns; col++) {
      const [terrain, biome] = spec(col, row);
      p.terrain[row * columns + col] = terrain;
      p.biome[row * columns + col] = biome;
    }
  }
  return p;
}
const allLand = (c: number, r: number, biomeOf: (col: number, row: number) => number): MapProject =>
  gridProject(c, r, (col, row) => [LAND, biomeOf(col, row)]);

const FIXTURES: readonly (readonly [string, () => MapProject])[] = [
  ['diagonal border', () => allLand(24, 24, (c, r) => (c + r < 24 ? F : G))],
  ['curved blob', () => allLand(40, 40, (c, r) => ((c - 19.5) ** 2 + (r - 19.5) ** 2 <= 100 ? F : G))],
  ['single-cell patch', () => allLand(16, 16, (c, r) => (c === 8 && r === 8 ? F : G))],
  ['straight strip', () => allLand(16, 16, (c) => (c === 8 ? F : G))],
  ['diagonal strip', () => allLand(16, 16, (c, r) => (c === r ? F : G))],
  ['three-way junction', () => allLand(16, 16, (c, r) => (c < 8 ? G : r < 8 ? F : S))],
  ['saddle', () => allLand(16, 16, (c, r) => ((c === 7 && r === 7) || (c === 8 && r === 8) ? F : G))],
  ['checkerboard', () => allLand(16, 16, (c, r) => ((c + r) % 2 === 0 ? F : G))],
  [
    'coast',
    () => gridProject(16, 16, (c, r) => (c >= 3 && c <= 12 && r >= 3 && r <= 12 ? [LAND, c < 8 ? F : G] : [SEA, 0])),
  ],
];

const twoBiomeIsland = (): MapProject => FIXTURES[8][1]();

function drawPlain(p: MapProject, theme: MapTheme, replay = replayer()): Replay {
  drawCoastline(replay.ctx as CoastlineContext, buildCoastline(p, theme), theme);
  return replay;
}

function drawLook(p: MapProject, theme: MapTheme, replay = replayer(), textures?: TextureFills): Replay {
  const geometry = buildCoastline(p, theme);
  const look = buildPaperLook(p, theme, undefined, geometry);
  const grain = (): void => replay.mark('grain');
  if (textures) drawCoastline(replay.ctx, geometry, theme, look, grain, textures);
  else drawCoastline(replay.ctx, geometry, theme, look, grain);
  return replay;
}

const ringFills = (r: Replay): number[] => r.events.flatMap((e, i) => (e.kind === 'fill' && e.fill.ringBuilt ? [i] : []));
const rectFills = (r: Replay): number[] => r.events.flatMap((e, i) => (e.kind === 'fill' && !e.fill.ringBuilt ? [i] : []));
const indexOfMarker = (r: Replay, name: string): number => r.events.findIndex((e) => e.kind === 'marker' && e.name === name);

function landCentres(p: MapProject): { x: number; y: number; biome: number }[] {
  const out: { x: number; y: number; biome: number }[] = [];
  for (let row = 0; row < p.rows; row++) {
    for (let col = 0; col < p.columns; col++) {
      const i = row * p.columns + col;
      if (p.terrain[i] === LAND) out.push({ x: col * CELL_SIZE + 2.3, y: row * CELL_SIZE + 2.2, biome: p.biome[i] });
    }
  }
  return out;
}

describe('every Land cell keeps its own colour', () => {
  for (const [name, make] of FIXTURES) {
    for (const theme of THEMES) {
      it(`shows cellColor at the cell centres: ${name}, ${theme}`, () => {
        const p = make();
        const replay = drawPlain(p, theme);
        const centres = landCentres(p);
        expect(centres.length).toBeGreaterThan(0);
        for (const c of centres) expect(colourAt(replay, p, theme, c.x, c.y)).toBe(landStyle(c.biome, theme));
      }, SLOW);
    }
  }

  for (const theme of ['parchment', 'monochrome'] as const) {
    it(`also shows cellColor at the cell centres with the paper look: three-way junction, ${theme}`, () => {
      const p = FIXTURES[5][1]();
      const replay = drawLook(p, theme);
      for (const c of landCentres(p)) expect(colourAt(replay, p, theme, c.x, c.y)).toBe(landStyle(c.biome, theme));
    }, SLOW);
  }
});

describe('the land side of the coast', () => {
  // A Sea cell at (6,6) inside Land. Its up neighbour is Forest; every other Land neighbour is Sand.
  const notch = (): MapProject =>
    gridProject(12, 12, (c, r) => (c === 6 && r === 6 ? [SEA, 0] : [LAND, c === 6 && r === 5 ? F : S]));

  function expectSandNotch(theme: MapTheme): void {
    const p = notch();
    const replay = drawPlain(p, theme);
    // The cell is x 24..28, y 24..28; these points are about 0.8 from its sides and outside the hole.
    for (const [x, y] of [[24.8, 24.8], [27.2, 24.8], [24.8, 27.2], [27.2, 27.2]]) {
      expect(colourAt(replay, p, theme, x, y)).toBe(landStyle(S, theme));
    }
    expect(colourAt(replay, p, theme, 26.3, 22.2)).toBe(landStyle(F, theme));
    expect(colourAt(replay, p, theme, 22.3, 26.2)).toBe(landStyle(S, theme));
  }

  it('shows the surrounding Sand on the land part of a notch cell in Coloured', () => {
    expectSandNotch('coloured');
  });

  it('shows the surrounding Sand on the land part of a notch cell in Parchment', () => {
    expectSandNotch('parchment');
  });

  it('shows the surrounding Sand on the land part of a notch cell in Monochrome', () => {
    expectSandNotch('monochrome');
  });
});

describe('the water side of the coast', () => {
  function outsidePoints(p: MapProject, geometry: CoastlineGeometry): { x: number; y: number; col: number; row: number }[] {
    const out: { x: number; y: number; col: number; row: number }[] = [];
    for (const cell of geometry.fringe) {
      if (cell.side !== 'outside') continue;
      for (let dx = 0.23; dx < CELL_SIZE; dx += 0.5) {
        for (let dy = 0.37; dy < CELL_SIZE; dy += 0.5) {
          const x = cell.x + dx;
          const y = cell.y + dy;
          let inside = false;
          for (const ring of geometry.fillRings) {
            const n = ring.length / 2;
            for (let i = 0, j = n - 1; i < n; j = i++) {
              const [xi, yi, xj, yj] = [ring[2 * i], ring[2 * i + 1], ring[2 * j], ring[2 * j + 1]];
              if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
            }
          }
          if (!inside) out.push({ x, y, col: cell.col, row: cell.row });
        }
      }
    }
    expect(p.columns).toBeGreaterThan(0);
    return out;
  }

  for (const theme of THEMES) {
    it(`shows exactly the Sea colour beside a coast with only Sea, ${theme}`, () => {
      const p = twoBiomeIsland();
      const geometry = buildCoastline(p, theme);
      const replay = drawPlain(p, theme);
      const points = outsidePoints(p, geometry);
      expect(points.length).toBeGreaterThan(0);
      for (const pt of points) expect(colourAt(replay, p, theme, pt.x, pt.y)).toBe(coastlineFillStyle(cellColor(SEA, 0, theme)));
    });
  }

  it('shows the colour of a non-Land cell of the 3 x 3 neighbourhood beside Sea and Water', () => {
    const p = gridProject(16, 16, (c, r) => {
      if (c >= 3 && c <= 12 && r >= 3 && r <= 12) return [LAND, G];
      return c === 13 && r === 8 ? [WATER, 0] : [SEA, 0];
    });
    const geometry = buildCoastline(p, 'coloured');
    const replay = drawPlain(p, 'coloured');
    const points = outsidePoints(p, geometry);
    expect(points.length).toBeGreaterThan(0);
    for (const pt of points) {
      const allowed = new Set<string>();
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const c = pt.col + dx;
          const r = pt.row + dy;
          if (c < 0 || r < 0 || c >= p.columns || r >= p.rows) continue;
          const i = r * p.columns + c;
          if (p.terrain[i] !== LAND) allowed.add(coastlineFillStyle(cellColor(p.terrain[i], p.biome[i], 'coloured')));
        }
      }
      expect(allowed.has(colourAt(replay, p, 'coloured', pt.x, pt.y))).toBe(true);
    }
  });
});

describe('the drawing order of the biome fills', () => {
  it('fills the biomes after the fringe, inside the map clip, and before grain, strokes and the outline', () => {
    const p = twoBiomeIsland();
    const theme: MapTheme = 'parchment';
    const replay = drawLook(p, theme);
    const rings = ringFills(replay);
    const rects = rectFills(replay);
    expect(rings.length).toBeGreaterThanOrEqual(2);
    expect(rects.length).toBeGreaterThan(0);
    expect(Math.max(...rects)).toBeLessThan(Math.min(...rings));
    const grain = indexOfMarker(replay, 'grain');
    expect(grain).toBeGreaterThan(Math.max(...rings));
    const firstStroke = replay.events.findIndex((e) => e.kind === 'stroke');
    expect(firstStroke).toBeGreaterThan(grain);
    const styles = new Set(rings.map((i) => (replay.events[i] as { fill: ReplayFill }).fill.style));
    expect(styles).toEqual(new Set([landStyle(F, theme), landStyle(G, theme)]));
    for (const i of rings) {
      const fill = (replay.events[i] as { fill: ReplayFill }).fill;
      expect(fill.clips.length).toBeGreaterThan(0);
      expect(fill.clips[0].polys).toEqual([[0, 0, p.width, 0, p.width, p.height, 0, p.height]]);
    }
  });

  it('keeps the biome colours off the water side of the smoothed edge', () => {
    const p = twoBiomeIsland();
    const replay = drawPlain(p, 'coloured');
    expect(ringFills(replay).length).toBeGreaterThanOrEqual(2);
    // The outer corner of the island's corner Land cell (12..16) lies outside the smoothed land.
    const sea = coastlineFillStyle(cellColor(SEA, 0, 'coloured'));
    expect(colourAt(replay, p, 'coloured', 12.15, 12.15)).toBe(sea);
  });

  it('draws an imported land texture after the biome fills', () => {
    const p = twoBiomeIsland();
    const holder = replayer();
    const replay = drawLook(p, 'parchment', holder, { land: () => holder.mark('texture') });
    const rings = ringFills(replay);
    expect(rings.length).toBeGreaterThanOrEqual(2);
    expect(indexOfMarker(replay, 'texture')).toBeGreaterThan(Math.max(...rings));
  });

  it('draws the borders of a map without a coast inside the map clip alone', () => {
    const p = FIXTURES[0][1]();
    const replay = drawPlain(p, 'coloured');
    const rings = ringFills(replay);
    expect(rings.length).toBeGreaterThanOrEqual(2);
    const fills = rings.map((i) => (replay.events[i] as { fill: ReplayFill }).fill);
    const painted = (x: number, y: number, style?: string): boolean =>
      fills.some((fill) => (style === undefined || fill.style === style) &&
        covers(fill, x, y) && fill.clips.every((clip) => covers(clip, x, y)));
    for (const biome of [F, G]) {
      expect(landCentres(p).some((c) => c.biome === biome && painted(c.x, c.y, landStyle(biome, 'coloured')))).toBe(true);
    }
    for (let x = CELL_SIZE / 2; x < p.width; x += CELL_SIZE) {
      expect(painted(x, -1)).toBe(false);
      expect(painted(x, p.height + 1)).toBe(false);
    }
    for (let y = CELL_SIZE / 2; y < p.height; y += CELL_SIZE) {
      expect(painted(-1, y)).toBe(false);
      expect(painted(p.width + 1, y)).toBe(false);
    }
  });

  it('draws no biome fill when only one Land class exists, and touches nothing on an all-Sea map', () => {
    expect(ringFills(drawPlain(twoBiomeIsland(), 'coloured')).length).toBeGreaterThan(0);
    const oneClass = gridProject(16, 16, (c, r) => (c >= 3 && c <= 12 && r >= 3 && r <= 12 ? [LAND, G] : [SEA, 0]));
    const replay = drawPlain(oneClass, 'coloured');
    expect(rectFills(replay).length).toBeGreaterThan(0);
    expect(ringFills(replay)).toEqual([]);
    expect(drawPlain(createMapProject({ width: 64, height: 64 }), 'coloured').calls).toBe(0);
  });
});

describe('hidden terrain layers', () => {
  const draw = (visibility: TerrainVisibility): Replay => {
    const p = twoBiomeIsland();
    const replay = replayer();
    drawVisibleCoastline(replay.ctx, buildCoastline(p, 'coloured'), visibility, 'coloured');
    return replay;
  };

  it('draws no biome colour with Land hidden, while it draws them with Land shown', () => {
    expect(ringFills(draw({ land: true, water: true })).length).toBeGreaterThan(0);
    expect(ringFills(draw({ land: false, water: true }))).toEqual([]);
  });

  it('still draws the biome fills with Water hidden', () => {
    expect(ringFills(draw({ land: true, water: false })).length).toBeGreaterThan(0);
  });

  it('draws nothing with both hidden, while something is drawn with both shown', () => {
    expect(draw({ land: true, water: true }).calls).toBeGreaterThan(0);
    expect(draw({ land: false, water: false }).calls).toBe(0);
  });
});

describe('a failing biome fill', () => {
  it('propagates and restores every save', () => {
    const p = twoBiomeIsland();
    // Anchor: without the failure the biome fills exist.
    expect(ringFills(drawPlain(p, 'coloured')).length).toBeGreaterThan(0);
    const replay = replayer(true);
    expect(() => drawPlain(p, 'coloured', replay)).toThrow('fill failed');
    expect(replay.saves).toBeGreaterThan(0);
    expect(replay.restores).toBe(replay.saves);
  });
});

describe('a Land stroke into the sea beside a multi-biome coast', () => {
  it('shows only Grass in the new land and keeps the old biomes beside it', () => {
    const p = gridProject(24, 24, (c) => (c < 8 ? [LAND, c < 4 ? F : S] : [SEA, 0]));
    const before = Uint8Array.from(p.terrain);
    const indices = rasterizeSegment(p, { x: 44, y: 48 }, { x: 84, y: 48 }, 16);
    for (const i of indices) {
      const next = resolveCell({ kind: 'terrain', terrain: LAND }, p.terrain[i], p.biome[i]);
      p.terrain[i] = next.terrain;
      p.biome[i] = next.biome;
    }
    expect(indices.length).toBeGreaterThan(20);
    const replay = drawPlain(p, 'coloured');
    const at = (col: number, row: number): number => p.terrain[row * p.columns + col];
    let core = 0;
    for (let row = 1; row < p.rows - 1; row++) {
      for (let col = 11; col < p.columns - 1; col++) {
        if (before[row * p.columns + col] === LAND || at(col, row) !== LAND) continue;
        let interior = true;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (at(col + dx, row + dy) !== LAND) interior = false;
        if (!interior) continue;
        core++;
        for (const [dx, dy] of [[0.4, 0.4], [2, 2], [3.5, 3.1], [1.3, 3.2]]) {
          expect(colourAt(replay, p, 'coloured', col * CELL_SIZE + dx, row * CELL_SIZE + dy)).toBe(landStyle(DEFAULT_LAND_BIOME, 'coloured'));
        }
      }
    }
    expect(core).toBeGreaterThan(5);
    expect(colourAt(replay, p, 'coloured', 2 * CELL_SIZE + 2.3, 3 * CELL_SIZE + 2.2)).toBe(landStyle(F, 'coloured'));
    expect(colourAt(replay, p, 'coloured', 6 * CELL_SIZE + 2.3, 20 * CELL_SIZE + 2.2)).toBe(landStyle(S, 'coloured'));
  });
});
