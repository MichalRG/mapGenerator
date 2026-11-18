import { BiomeCode, TerrainCode } from './catalog';
import { buildCoastline, type CoastlineGeometry } from './coastline';
import { drawCoastline } from './coastline-render';
import { drawFrameMargin } from './map-decorations-render';
import { frameLayout, type FrameLayout } from './map-decorations';
import { createMapProject, type MapProject } from './map-project';
import { buildPaperLook } from './paper-look';
import { setProjectTheme, type MapTheme } from './themes';
import { hasTextureFills, type TextureFill, type TextureFills } from './texture-render';

/**
 * A2 T4 (AC20 to AC27): the shared pure texture drawing. The new arities (drawCoastline's sixth
 * argument and drawFrameMargin's fifth) are reached through casts. A texture fill is a callback that the
 * pure code runs inside the clip it sets up; the specs make each callback log a marker into the same
 * call log as the fake context, so clip, blend and order are read from one list. Every figure that the
 * plan fixes is pinned here: source-over at a globalAlpha of 0.4, even-odd clips over the smoothed
 * land, and a grain only on the area without a texture.
 */

type Call = [string, ...unknown[]];

const drawT = drawCoastline as unknown as (
  ctx: unknown,
  geometry: CoastlineGeometry,
  theme?: MapTheme,
  look?: unknown,
  drawGrain?: () => void,
  textures?: TextureFills | null,
) => void;
const lookOf = buildPaperLook as unknown as (project: MapProject, theme?: unknown) => { grain: unknown } | null;
const marginT = drawFrameMargin as unknown as (
  ctx: unknown,
  layout: FrameLayout | null,
  theme: unknown,
  grain?: unknown,
  landTexture?: TextureFill | null,
) => void;

const OPACITY = 0.4;
const PAPER_THEMES = ['parchment', 'monochrome'] as const;

interface Recording {
  log: Call[];
  context: unknown;
}

function recording(): Recording {
  const log: Call[] = [];
  const context = new Proxy({} as Record<string, unknown>, {
    get(_target, key): unknown {
      const name = String(key);
      return (...args: unknown[]): void => {
        log.push([name, ...args]);
      };
    },
    set(_target, key, value): boolean {
      log.push([`set:${String(key)}`, value]);
      return true;
    },
  });
  return { log, context };
}

/** A forested island with a lake on a 128 x 96 map. */
function coastal(theme: MapTheme): MapProject {
  const project = createMapProject({ width: 128, height: 96 });
  const put = (col: number, row: number, terrain: number, biome: number): void => {
    project.terrain[row * project.columns + col] = terrain;
    project.biome[row * project.columns + col] = biome;
  };
  for (let row = 6; row <= 15; row++) {
    for (let col = 6; col <= 17; col++) put(col, row, TerrainCode.Land, BiomeCode.Forest);
  }
  for (let row = 9; row <= 11; row++) for (let col = 10; col <= 13; col++) put(col, row, TerrainCode.Water, BiomeCode.None);
  setProjectTheme(project, theme);
  return project;
}

function seaMap(theme: MapTheme): MapProject {
  const project = createMapProject({ width: 128, height: 96 });
  setProjectTheme(project, theme);
  return project;
}

interface Want {
  land?: boolean;
  sea?: boolean;
}

interface Drawn {
  log: Call[];
  geometry: CoastlineGeometry;
}

/** drawCoastline with the paper look; `want` null or undefined passes that value as the sixth argument. */
function draw(project: MapProject, theme: MapTheme, want: Want | null | undefined): Drawn {
  const rec = recording();
  const geometry = buildCoastline(project, theme);
  const spy = (name: string): TextureFill => () => {
    rec.log.push([`marker:${name}`]);
  };
  let textures: TextureFills | null | undefined;
  if (want === null) textures = null;
  else if (want !== undefined) {
    textures = { land: want.land ? spy('land') : null, sea: want.sea ? spy('sea') : null };
  }
  drawT(rec.context, geometry, theme, lookOf(project, theme), spy('grain'), textures);
  return { log: rec.log, geometry };
}

interface Block {
  rects: number[][];
  moveTos: number[][];
  rule: string | null;
  alphas: number[];
  composites: unknown[];
  markers: string[];
  others: string[];
}

/** The top-level save ... restore groups of a list of calls; fails on a property write outside any group. */
function blocksOf(calls: Call[]): Block[] {
  const blocks: Block[] = [];
  let depth = 0;
  let current: Block | null = null;
  for (const call of calls) {
    const name = call[0];
    if (depth === 0) {
      expect(name, 'a top-level call that is not a save').toBe('save');
      current = { rects: [], moveTos: [], rule: null, alphas: [], composites: [], markers: [], others: [] };
      depth = 1;
      continue;
    }
    if (name === 'save') depth++;
    else if (name === 'restore') {
      depth--;
      if (depth === 0 && current) {
        blocks.push(current);
        current = null;
      }
    } else if (current) {
      if (name === 'rect') current.rects.push(call.slice(1) as number[]);
      else if (name === 'moveTo') current.moveTos.push(call.slice(1) as number[]);
      else if (name === 'clip') current.rule = String(call[1]);
      else if (name === 'set:globalAlpha') current.alphas.push(Number(call[1]));
      else if (name === 'set:globalCompositeOperation') current.composites.push(call[1]);
      else if (name.startsWith('marker:')) current.markers.push(name.slice('marker:'.length));
      else if (!['beginPath', 'lineTo', 'closePath'].includes(name)) current.others.push(name);
    }
  }
  expect(depth, 'save and restore are balanced').toBe(0);
  return blocks;
}

const countOf = (log: Call[], name: string): number => log.filter((c: Call) => c[0] === name).length;

/** The calls that a texture drawing added between the base prefix and the base tail; both must be untouched. */
function addedCalls(log: Call[], base: Call[]): Call[] {
  const at = base.findIndex((c: Call) => c[0] === 'marker:grain');
  expect(at, 'the base drawing calls the grain callback').toBeGreaterThan(0);
  const prefix = base.slice(0, at);
  const tail = base.slice(at + 1);
  expect(tail.length, 'the base has shading, ripples and an outline after the grain').toBeGreaterThan(0);
  expect(log.slice(0, prefix.length), 'the fringe fills come first and are unchanged').toEqual(prefix);
  expect(log.slice(log.length - tail.length), 'shading, ripples and outline are unchanged').toEqual(tail);
  return log.slice(prefix.length, log.length - tail.length);
}

const ringStarts = (geometry: CoastlineGeometry): number[][] =>
  geometry.fillRings.filter((ring) => ring.length >= 2).map((ring) => [ring[0], ring[1]]);

describe('hasTextureFills', () => {
  it('is true only when at least one area has a fill', () => {
    const fill: TextureFill = () => undefined;
    expect(hasTextureFills({ land: fill })).toBe(true);
    expect(hasTextureFills({ sea: fill })).toBe(true);
    expect(hasTextureFills({ land: fill, sea: fill })).toBe(true);
    expect(hasTextureFills({})).toBe(false);
    expect(hasTextureFills({ land: null, sea: null })).toBe(false);
    expect(hasTextureFills(null)).toBe(false);
    expect(hasTextureFills(undefined)).toBe(false);
  });
});

describe('drawCoastline with textures', () => {
  it('draws the land texture clipped to the smoothed land, then the grain on the sea only, in both paper themes', () => {
    for (const theme of PAPER_THEMES) {
      const project = coastal(theme);
      const base = draw(project, theme, undefined);
      const { log, geometry } = draw(project, theme, { land: true });
      expect(geometry.fillRings.length, 'the fixture has smoothed land').toBeGreaterThan(0);
      const blocks = blocksOf(addedCalls(log, base.log));
      expect(blocks.map((b) => b.markers), theme).toEqual([['land'], ['grain']]);
      const [land, grain] = blocks;
      // Even-odd over the land rings alone: Land minus lakes.
      expect(land.rule, theme).toBe('evenodd');
      expect(land.rects, theme).toEqual([]);
      expect(land.moveTos, theme).toEqual(ringStarts(geometry));
      // The fixed blend: source-over at a globalAlpha of 0.4, set before the texture is drawn.
      expect(land.alphas, theme).toEqual([OPACITY]);
      for (const op of land.composites) expect(op, theme).toBe('source-over');
      // The grain is clipped to the complement: the map rectangle plus the land rings, even-odd.
      expect(grain.rule, theme).toBe('evenodd');
      expect(grain.rects, theme).toEqual([[0, 0, geometry.width, geometry.height]]);
      expect(grain.moveTos, theme).toEqual(ringStarts(geometry));
    }
  });

  it('draws the sea texture clipped to the map minus the smoothed land, and the grain on the land only', () => {
    for (const theme of PAPER_THEMES) {
      const project = coastal(theme);
      const base = draw(project, theme, undefined);
      const { log, geometry } = draw(project, theme, { sea: true });
      const blocks = blocksOf(addedCalls(log, base.log));
      expect(blocks.map((b) => b.markers.join()).sort(), theme).toEqual(['grain', 'sea']);
      const sea = blocks.find((b) => b.markers[0] === 'sea');
      const grain = blocks.find((b) => b.markers[0] === 'grain');
      expect(sea?.rule, theme).toBe('evenodd');
      expect(sea?.rects, theme).toEqual([[0, 0, geometry.width, geometry.height]]);
      expect(sea?.moveTos, theme).toEqual(ringStarts(geometry));
      expect(sea?.alphas, theme).toEqual([OPACITY]);
      for (const op of sea?.composites ?? []) expect(op, theme).toBe('source-over');
      expect(grain?.rule, theme).toBe('evenodd');
      expect(grain?.rects, theme).toEqual([]);
      expect(grain?.moveTos, theme).toEqual(ringStarts(geometry));
    }
  });

  it('draws no grain over the map when both areas have a texture', () => {
    for (const theme of PAPER_THEMES) {
      const project = coastal(theme);
      const base = draw(project, theme, undefined);
      const { log, geometry } = draw(project, theme, { land: true, sea: true });
      const added = addedCalls(log, base.log);
      const blocks = blocksOf(added);
      expect(blocks.map((b) => b.markers.join()).sort(), theme).toEqual(['land', 'sea']);
      expect(added.filter((c: Call) => c[0] === 'marker:grain').length, theme).toBe(0);
      const land = blocks.find((b) => b.markers[0] === 'land');
      const sea = blocks.find((b) => b.markers[0] === 'sea');
      expect(land?.rects, theme).toEqual([]);
      expect(land?.moveTos, theme).toEqual(ringStarts(geometry));
      expect(sea?.rects, theme).toEqual([[0, 0, geometry.width, geometry.height]]);
      expect(sea?.moveTos, theme).toEqual(ringStarts(geometry));
      expect(land?.alphas, theme).toEqual([OPACITY]);
      expect(sea?.alphas, theme).toEqual([OPACITY]);
    }
  });

  it('covers the whole map with the sea texture when there is no Land, and draws no land area', () => {
    for (const theme of PAPER_THEMES) {
      const project = seaMap(theme);
      const base = draw(project, theme, undefined);
      const { log, geometry } = draw(project, theme, { land: true, sea: true });
      expect(geometry.fillRings.length, 'no smoothed land').toBe(0);
      const added = addedCalls(log, base.log);
      expect(added.filter((c: Call) => c[0] === 'marker:land').length, theme).toBe(0);
      expect(added.filter((c: Call) => c[0] === 'marker:grain').length, theme).toBe(0);
      expect(added.filter((c: Call) => c[0] === 'marker:sea').length, theme).toBe(1);
      const sea = blocksOf(added).find((b) => b.markers.includes('sea'));
      expect(sea?.rects, theme).toEqual([[0, 0, geometry.width, geometry.height]]);
      expect(sea?.moveTos, theme).toEqual([]);
    }
  });

  it('keeps the grain on the sea and skips the land texture when there is no Land', () => {
    const project = seaMap('parchment');
    const base = draw(project, 'parchment', undefined);
    const { log } = draw(project, 'parchment', { land: true });
    const added = addedCalls(log, base.log);
    expect(added.filter((c: Call) => c[0] === 'marker:land').length).toBe(0);
    expect(added.filter((c: Call) => c[0] === 'marker:grain').length).toBe(1);
  });

  it('restores every property it changes, so shading, ripples and outline see base state', () => {
    for (const theme of PAPER_THEMES) {
      const project = coastal(theme);
      const base = draw(project, theme, undefined);
      const { log } = draw(project, theme, { land: true, sea: true });
      // addedCalls checks the unchanged tail; blocksOf fails on any property write outside a save/restore pair.
      blocksOf(addedCalls(log, base.log));
      expect(countOf(log, 'save'), theme).toBe(countOf(log, 'restore'));
    }
  });

  it('makes exactly the base calls when no area has a texture', () => {
    for (const theme of PAPER_THEMES) {
      for (const project of [coastal(theme), seaMap(theme)]) {
        const base = draw(project, theme, undefined).log;
        for (const want of [null, {}, { land: false, sea: false }] as Array<Want | null>) {
          expect(draw(project, theme, want).log, `${theme} ${JSON.stringify(want)}`).toEqual(base);
        }
      }
    }
  });

  it('ignores textures in Coloured and without a paper look', () => {
    const project = coastal('coloured');
    const geometry = buildCoastline(project, 'coloured');
    const base = recording();
    drawT(base.context, geometry, 'coloured');
    const withFills = recording();
    const fill: TextureFill = () => {
      withFills.log.push(['marker:land']);
    };
    drawT(withFills.context, geometry, 'coloured', null, undefined, { land: fill, sea: fill });
    expect(withFills.log).toEqual(base.log);
    expect(withFills.log.some((c: Call) => c[0] === 'marker:land')).toBe(false);
  });
});

describe('drawFrameMargin with a land texture', () => {
  const layoutFor = (): FrameLayout => {
    const layout = frameLayout({ width: 256, height: 256 });
    if (!layout) throw new Error('a frame layout for 256 x 256');
    return layout;
  };

  function margin(theme: MapTheme, landTexture: 'texture' | null | undefined): Call[] {
    const rec = recording();
    const project = createMapProject({ width: 256, height: 256 });
    setProjectTheme(project, theme);
    const look = lookOf(project, theme);
    const grain = look
      ? {
          grain: look.grain,
          drawGrain: (): void => {
            rec.log.push(['marker:grain']);
          },
        }
      : null;
    const fill: TextureFill = () => {
      rec.log.push(['marker:land']);
    };
    marginT(rec.context, layoutFor(), theme, grain, landTexture === 'texture' ? fill : landTexture);
    return rec.log;
  }

  it('paints the band as before, then the land texture in place of the grain, in both paper themes', () => {
    for (const theme of PAPER_THEMES) {
      const base = margin(theme, undefined);
      const clipAt = base.findIndex((c: Call) => c[0] === 'clip');
      expect(clipAt, `${theme} the band is clipped for the grain`).toBeGreaterThan(0);
      expect(base.some((c: Call) => c[0] === 'marker:grain'), `${theme} base uses the grain`).toBe(true);
      const log = margin(theme, 'texture');
      expect(log, theme).toEqual([...base.slice(0, clipAt + 1), ['set:globalAlpha', OPACITY], ['marker:land'], ['restore']]);
      expect(log[clipAt], theme).toEqual(['clip', 'evenodd']);
      expect(log.some((c: Call) => c[0] === 'marker:grain'), theme).toBe(false);
    }
  });

  it('makes exactly the base calls without a land texture', () => {
    for (const theme of PAPER_THEMES) {
      const base = margin(theme, undefined);
      expect(margin(theme, null), theme).toEqual(base);
    }
  });

  it('ignores the land texture in Coloured', () => {
    const base = margin('coloured', undefined);
    const withTexture = margin('coloured', 'texture');
    expect(withTexture).toEqual(base);
    expect(withTexture.some((c: Call) => c[0] === 'marker:land')).toBe(false);
  });
});
