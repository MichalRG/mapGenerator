import { BiomeCode, TerrainCode } from './catalog';
import { buildCoastline, type CoastlineGeometry } from './coastline';
import { COASTLINE_WIDTH, coastlineFillStyle, drawCoastline, drawVisibleCoastline } from './coastline-render';
import type { TerrainVisibility } from './layers';
import { createMapProject, type MapProject } from './map-project';
import { RIPPLE_WIDTH, buildPaperLook, type PaperLook } from './paper-look';
import { setProjectTheme, type MapTheme } from './themes';

/**
 * Coastline and paper look drawing with layer visibility (P1 LAYERS L1, AC18, Assumption A2).
 * drawVisibleCoastline(ctx, geometry, visibility, theme?, look?, drawGrain?, textures?) is the shared
 * wrapper. All shown: the call log of drawCoastline. Land hidden: no ink outline, no inner shading, no
 * fill in the colours of the land-side fringe, and no grain or texture on the land; the water-side
 * fills, the sea grain or texture and the ripples remain. Water hidden: the mirror image. Both hidden:
 * no fill or stroke at all. A hidden side's own fringe may be painted in the hidden-area colour, so
 * these specs never forbid that. A recording context tracks the active clip, so "on the land" and "on
 * the sea" are decided by where a callback or a fill is clipped, not by call order.
 */

type Call = [string, ...unknown[]];
type Ring = number[];
type Region = Ring[];

interface DrawEvent {
  name: string;
  lineWidth: number;
  fillStyle: string;
  clips: Region[];
}

interface Recording {
  log: Call[];
  events: DrawEvent[];
  context: unknown;
  callback(name: string): () => void;
}

function recorder(): Recording {
  const log: Call[] = [];
  const events: DrawEvent[] = [];
  let path: Region = [];
  let current: Ring | null = null;
  let clips: Region[] = [];
  let state = { lineWidth: 1, fillStyle: '#000000' };
  const stack: Array<{ clips: Region[]; state: { lineWidth: number; fillStyle: string } }> = [];
  const push = (name: string): void => {
    events.push({ name, lineWidth: state.lineWidth, fillStyle: state.fillStyle, clips: clips.slice() });
  };
  const methods: Record<string, (...args: number[]) => void> = {
    save: () => {
      stack.push({ clips: clips.slice(), state: { ...state } });
    },
    restore: () => {
      const top = stack.pop();
      if (top) {
        clips = top.clips;
        state = top.state;
      }
    },
    beginPath: () => {
      path = [];
      current = null;
    },
    rect: (x, y, w, h) => {
      path.push([x, y, x + w, y, x + w, y + h, x, y + h]);
      current = null;
    },
    moveTo: (x, y) => {
      current = [x, y];
      path.push(current);
    },
    lineTo: (x, y) => {
      if (!current) {
        current = [x, y];
        path.push(current);
      } else {
        current.push(x, y);
      }
    },
    closePath: () => {
      current = null;
    },
    clip: () => {
      clips = [...clips, path.map((ring: Ring) => ring.slice())];
    },
    fill: () => push('fill'),
    stroke: () => push('stroke'),
    fillRect: () => push('fillRect'),
  };
  const context = new Proxy({} as Record<string, unknown>, {
    get(_target, key): unknown {
      const name = String(key);
      return (...args: unknown[]): void => {
        log.push([name, ...args]);
        methods[name]?.(...(args as number[]));
      };
    },
    set(_target, key, value): boolean {
      const name = String(key);
      log.push([`set:${name}`, value]);
      if (name === 'lineWidth') state = { ...state, lineWidth: Number(value) };
      if (name === 'fillStyle') state = { ...state, fillStyle: String(value).toLowerCase() };
      return true;
    },
  });
  return {
    log,
    events,
    context,
    callback: (name: string) => (): void => {
      log.push(['callback', name]);
      push(`callback:${name}`);
    },
  };
}

/** Even-odd containment of a point in a set of rings. */
function containsPoint(region: Region, x: number, y: number): boolean {
  let hit = false;
  for (const ring of region) {
    for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
      const xi = ring[i];
      const yi = ring[i + 1];
      const xj = ring[j];
      const yj = ring[j + 1];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
    }
  }
  return hit;
}

const covers = (event: DrawEvent, point: [number, number]): boolean =>
  event.clips.every((clip: Region) => containsPoint(clip, point[0], point[1]));

// A forested island with a lake and a bay on a 128 x 96 map; (34, 34) is inland, (110, 80) is open sea.
const LAND_POINT: [number, number] = [34, 34];
const SEA_POINT: [number, number] = [110, 80];

function coastal(theme: MapTheme): MapProject {
  const project = createMapProject({ width: 128, height: 96 });
  const put = (col: number, row: number, terrain: number, biome: number): void => {
    project.terrain[row * project.columns + col] = terrain;
    project.biome[row * project.columns + col] = biome;
  };
  for (let row = 6; row <= 15; row++) {
    for (let col = 6; col <= 17; col++) put(col, row, TerrainCode.Land, col < 12 ? BiomeCode.Forest : BiomeCode.Sand);
  }
  for (let row = 9; row <= 11; row++) for (let col = 10; col <= 13; col++) put(col, row, TerrainCode.Water, BiomeCode.None);
  setProjectTheme(project, theme);
  return project;
}

interface Setup {
  geometry: CoastlineGeometry;
  look: PaperLook | null;
  landColours: Set<string>;
  waterColours: Set<string>;
}

function setup(theme: MapTheme): Setup {
  const project = coastal(theme);
  const geometry = buildCoastline(project, theme);
  const look = buildPaperLook(project, theme);
  // The 'outside' fringe is the water side of the coast, the 'inside' fringe the land side.
  const landColours = new Set(geometry.fringe.filter((c) => c.side === 'inside').map((c) => coastlineFillStyle(c.rgb)));
  const waterColours = new Set(geometry.fringe.filter((c) => c.side === 'outside').map((c) => coastlineFillStyle(c.rgb)));
  return { geometry, look, landColours, waterColours };
}

interface TextureCallbacks {
  land?: () => void;
  sea?: () => void;
}

const drawV = drawVisibleCoastline as unknown as (
  ctx: unknown,
  geometry: CoastlineGeometry,
  visibility: TerrainVisibility,
  theme?: MapTheme,
  look?: PaperLook | null,
  drawGrain?: () => void,
  textures?: TextureCallbacks | null,
) => void;
const drawBase = drawCoastline as unknown as (
  ctx: unknown,
  geometry: CoastlineGeometry,
  theme?: MapTheme,
  look?: PaperLook | null,
  drawGrain?: () => void,
  textures?: TextureCallbacks | null,
) => void;

const SHOWN: TerrainVisibility = { land: true, water: true };
const NO_LAND: TerrainVisibility = { land: false, water: true };
const NO_WATER: TerrainVisibility = { land: true, water: false };
const NONE: TerrainVisibility = { land: false, water: false };

const strokesOf = (rec: Recording): DrawEvent[] => rec.events.filter((e: DrawEvent) => e.name === 'stroke');
const fillsOf = (rec: Recording): DrawEvent[] => rec.events.filter((e: DrawEvent) => e.name === 'fill');
const named = (rec: Recording, name: string): DrawEvent[] => rec.events.filter((e: DrawEvent) => e.name === name);

describe('drawVisibleCoastline with every layer shown', () => {
  it('makes exactly the calls of drawCoastline without a look, in every theme', () => {
    for (const theme of ['coloured', 'parchment', 'monochrome'] as const) {
      const { geometry } = setup(theme);
      const base = recorder();
      const shown = recorder();
      drawBase(base.context, geometry, theme);
      drawV(shown.context, geometry, SHOWN, theme);
      expect(base.log.length, theme).toBeGreaterThan(0);
      expect(shown.log, theme).toEqual(base.log);
      // Anchor: hiding Land does change what is drawn.
      const hidden = recorder();
      drawV(hidden.context, geometry, NO_LAND, theme);
      expect(hidden.log, `${theme} hidden differs`).not.toEqual(base.log);
    }
  });

  it('makes exactly the calls of drawCoastline with a paper look and a grain callback', () => {
    for (const theme of ['parchment', 'monochrome'] as const) {
      const { geometry, look } = setup(theme);
      expect(look, theme).not.toBeNull();
      const base = recorder();
      const shown = recorder();
      drawBase(base.context, geometry, theme, look, base.callback('grain'));
      drawV(shown.context, geometry, SHOWN, theme, look, shown.callback('grain'));
      expect(named(base, 'callback:grain').length, theme).toBe(1);
      expect(shown.log, theme).toEqual(base.log);
      const hidden = recorder();
      drawV(hidden.context, geometry, NO_WATER, theme, look, hidden.callback('grain'));
      expect(hidden.log, `${theme} hidden differs`).not.toEqual(base.log);
    }
  });

  it('makes exactly the calls of drawCoastline with textures, whichever areas have one', () => {
    const { geometry, look } = setup('parchment');
    const variants: Array<[string, (rec: Recording) => TextureCallbacks]> = [
      ['both', (rec) => ({ land: rec.callback('land-texture'), sea: rec.callback('sea-texture') })],
      ['land only', (rec) => ({ land: rec.callback('land-texture') })],
      ['sea only', (rec) => ({ sea: rec.callback('sea-texture') })],
    ];
    for (const [name, make] of variants) {
      const base = recorder();
      const shown = recorder();
      drawBase(base.context, geometry, 'parchment', look, base.callback('grain'), make(base));
      drawV(shown.context, geometry, SHOWN, 'parchment', look, shown.callback('grain'), make(shown));
      expect(base.events.some((e: DrawEvent) => e.name.startsWith('callback:')), name).toBe(true);
      expect(shown.log, name).toEqual(base.log);
      const hidden = recorder();
      drawV(hidden.context, geometry, NO_LAND, 'parchment', look, hidden.callback('grain'), make(hidden));
      expect(hidden.log, `${name} hidden differs`).not.toEqual(base.log);
    }
  });
});

describe('drawVisibleCoastline with Land hidden', () => {
  it('fixture: the two fringe sides use different colours, so a fill can be told apart', () => {
    for (const theme of ['coloured', 'parchment', 'monochrome'] as const) {
      const { landColours, waterColours } = setup(theme);
      expect(landColours.size, theme).toBeGreaterThan(0);
      expect(waterColours.size, theme).toBeGreaterThan(0);
      for (const colour of landColours) expect(waterColours.has(colour), `${theme} ${colour}`).toBe(false);
    }
  });

  it('draws no ink outline and no inner shading, but keeps the ripples (Parchment and Monochrome)', () => {
    for (const theme of ['parchment', 'monochrome'] as const) {
      const { geometry, look } = setup(theme);
      const rec = recorder();
      drawV(rec.context, geometry, NO_LAND, theme, look, rec.callback('grain'));
      const strokes = strokesOf(rec);
      expect(strokes.length, `${theme} ripples are still drawn`).toBeGreaterThan(0);
      for (const stroke of strokes) {
        expect(stroke.lineWidth, `${theme} only ripple strokes remain`).toBe(RIPPLE_WIDTH);
        expect(stroke.lineWidth, theme).not.toBe(COASTLINE_WIDTH);
      }
    }
  });

  it('fills the water-side fringe in its colours and no fringe cell in a land-side colour', () => {
    for (const theme of ['coloured', 'parchment', 'monochrome'] as const) {
      const { geometry, look, landColours, waterColours } = setup(theme);
      const rec = recorder();
      if (look) drawV(rec.context, geometry, NO_LAND, theme, look, rec.callback('grain'));
      else drawV(rec.context, geometry, NO_LAND, theme);
      const styles = new Set(fillsOf(rec).map((e: DrawEvent) => e.fillStyle));
      for (const colour of waterColours) expect(styles.has(colour), `${theme} water ${colour}`).toBe(true);
      for (const colour of landColours) expect(styles.has(colour), `${theme} land ${colour}`).toBe(false);
    }
  });

  it('draws the ink outline of nothing and strokes nothing at all without a paper look', () => {
    const { geometry } = setup('coloured');
    const rec = recorder();
    drawV(rec.context, geometry, NO_LAND, 'coloured');
    expect(fillsOf(rec).length).toBeGreaterThan(0);
    expect(strokesOf(rec)).toEqual([]);
  });

  it('draws the grain on the sea only', () => {
    for (const theme of ['parchment', 'monochrome'] as const) {
      const { geometry, look } = setup(theme);
      const rec = recorder();
      drawV(rec.context, geometry, NO_LAND, theme, look, rec.callback('grain'));
      const grain = named(rec, 'callback:grain');
      expect(grain.length, theme).toBeGreaterThan(0);
      for (const event of grain) {
        expect(covers(event, SEA_POINT), `${theme} grain covers the sea`).toBe(true);
        expect(covers(event, LAND_POINT), `${theme} grain stays off the land`).toBe(false);
      }
    }
  });

  it('draws the sea texture on the sea and never the land texture', () => {
    const { geometry, look } = setup('parchment');
    const rec = recorder();
    drawV(rec.context, geometry, NO_LAND, 'parchment', look, rec.callback('grain'), {
      land: rec.callback('land-texture'),
      sea: rec.callback('sea-texture'),
    });
    expect(named(rec, 'callback:land-texture')).toEqual([]);
    const sea = named(rec, 'callback:sea-texture');
    expect(sea.length).toBeGreaterThan(0);
    for (const event of sea) {
      expect(covers(event, SEA_POINT)).toBe(true);
      expect(covers(event, LAND_POINT)).toBe(false);
    }
  });

  it('draws no land grain either when only the sea has a texture', () => {
    const { geometry, look } = setup('parchment');
    const rec = recorder();
    drawV(rec.context, geometry, NO_LAND, 'parchment', look, rec.callback('grain'), { sea: rec.callback('sea-texture') });
    expect(named(rec, 'callback:sea-texture').length).toBeGreaterThan(0);
    expect(named(rec, 'callback:grain')).toEqual([]);
  });
});

describe('drawVisibleCoastline with Water hidden', () => {
  it('keeps the ink outline and the inner shading and draws no ripples (Parchment and Monochrome)', () => {
    for (const theme of ['parchment', 'monochrome'] as const) {
      const { geometry, look } = setup(theme);
      const rec = recorder();
      drawV(rec.context, geometry, NO_WATER, theme, look, rec.callback('grain'));
      const widths = strokesOf(rec).map((e: DrawEvent) => e.lineWidth);
      expect(widths, `${theme} outline`).toContain(COASTLINE_WIDTH);
      expect(widths.length, `${theme} outline and shading`).toBeGreaterThan(1);
      expect(widths, `${theme} no ripples`).not.toContain(RIPPLE_WIDTH);
    }
  });

  it('fills the land-side fringe in its colours and no fringe cell in a water-side colour', () => {
    for (const theme of ['coloured', 'parchment', 'monochrome'] as const) {
      const { geometry, look, landColours, waterColours } = setup(theme);
      const rec = recorder();
      if (look) drawV(rec.context, geometry, NO_WATER, theme, look, rec.callback('grain'));
      else drawV(rec.context, geometry, NO_WATER, theme);
      const styles = new Set(fillsOf(rec).map((e: DrawEvent) => e.fillStyle));
      for (const colour of landColours) expect(styles.has(colour), `${theme} land ${colour}`).toBe(true);
      for (const colour of waterColours) expect(styles.has(colour), `${theme} water ${colour}`).toBe(false);
    }
  });

  it('strokes only the ink outline without a paper look', () => {
    const { geometry, waterColours } = setup('coloured');
    const rec = recorder();
    drawV(rec.context, geometry, NO_WATER, 'coloured');
    const strokes = strokesOf(rec);
    expect(strokes.length).toBeGreaterThan(0);
    for (const stroke of strokes) expect(stroke.lineWidth).toBe(COASTLINE_WIDTH);
    // Anchor: the water-side fills are gone.
    const styles = new Set(fillsOf(rec).map((e: DrawEvent) => e.fillStyle));
    for (const colour of waterColours) expect(styles.has(colour), colour).toBe(false);
  });

  it('draws the grain on the land only', () => {
    for (const theme of ['parchment', 'monochrome'] as const) {
      const { geometry, look } = setup(theme);
      const rec = recorder();
      drawV(rec.context, geometry, NO_WATER, theme, look, rec.callback('grain'));
      const grain = named(rec, 'callback:grain');
      expect(grain.length, theme).toBeGreaterThan(0);
      for (const event of grain) {
        expect(covers(event, LAND_POINT), `${theme} grain covers the land`).toBe(true);
        expect(covers(event, SEA_POINT), `${theme} grain stays off the sea`).toBe(false);
      }
    }
  });

  it('draws the land texture on the land and never the sea texture', () => {
    const { geometry, look } = setup('parchment');
    const rec = recorder();
    drawV(rec.context, geometry, NO_WATER, 'parchment', look, rec.callback('grain'), {
      land: rec.callback('land-texture'),
      sea: rec.callback('sea-texture'),
    });
    expect(named(rec, 'callback:sea-texture')).toEqual([]);
    const land = named(rec, 'callback:land-texture');
    expect(land.length).toBeGreaterThan(0);
    for (const event of land) {
      expect(covers(event, LAND_POINT)).toBe(true);
      expect(covers(event, SEA_POINT)).toBe(false);
    }
  });

  it('draws no sea grain either when only the land has a texture', () => {
    const { geometry, look } = setup('parchment');
    const rec = recorder();
    drawV(rec.context, geometry, NO_WATER, 'parchment', look, rec.callback('grain'), { land: rec.callback('land-texture') });
    expect(named(rec, 'callback:land-texture').length).toBeGreaterThan(0);
    expect(named(rec, 'callback:grain')).toEqual([]);
  });
});

describe('drawVisibleCoastline with both layers hidden', () => {
  it('makes no fill, stroke or callback call, with or without a look and textures', () => {
    for (const theme of ['coloured', 'parchment', 'monochrome'] as const) {
      const { geometry, look } = setup(theme);
      const plain = recorder();
      drawV(plain.context, geometry, NONE, theme);
      expect(plain.events, `${theme} plain`).toEqual([]);

      const paper = recorder();
      drawV(paper.context, geometry, NONE, theme, look, paper.callback('grain'), {
        land: paper.callback('land-texture'),
        sea: paper.callback('sea-texture'),
      });
      expect(paper.events, `${theme} paper`).toEqual([]);
    }
  });
});

describe('drawVisibleCoastline on a map without a coast', () => {
  it('does not throw for any visibility on an all-sea or all-land map', () => {
    for (const fill of [TerrainCode.Sea, TerrainCode.Land]) {
      const project = createMapProject({ width: 64, height: 48 });
      project.terrain.fill(fill);
      setProjectTheme(project, 'parchment');
      const geometry = buildCoastline(project, 'parchment');
      const look = buildPaperLook(project, 'parchment');
      for (const visibility of [SHOWN, NO_LAND, NO_WATER, NONE]) {
        const rec = recorder();
        expect(() => drawV(rec.context, geometry, visibility, 'parchment', look, rec.callback('grain'))).not.toThrow();
      }
    }
  });
});
