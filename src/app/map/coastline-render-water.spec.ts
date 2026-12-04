import { BiomeCode, TerrainCode } from './catalog';
import { buildCoastline } from './coastline';
import { drawCoastline, drawVisibleCoastline } from './coastline-render';
import { createMapProject, type MapProject } from './map-project';
import { buildPaperLook } from './paper-look';
import type { WaterTextureFills } from './texture-render';
import { setProjectTheme, type MapTheme } from './themes';
import { emptyCoastline } from './coastline-cap';
import { waterCellRects, waterLakeRects, waterTextureAreas } from './water-textures';

type Call = [string, ...unknown[]];

function recorder(): { log: Call[]; ctx: never } {
  const log: Call[] = [];
  const ctx = new Proxy({} as Record<PropertyKey, unknown>, {
    get: (_t, key) => (...args: unknown[]) => {
      log.push([String(key), ...args]);
    },
    set: (_t, key, value) => {
      log.push([`set:${String(key)}`, value]);
      return true;
    },
  });
  return { log, ctx: ctx as never };
}

/** An island with a lake on a 128 x 128 map. */
function islandWithLake(theme: MapTheme = 'coloured'): MapProject {
  const project = createMapProject({ width: 128, height: 128 });
  const { columns } = project;
  for (let row = 6; row < 26; row++) {
    for (let col = 6; col < 26; col++) {
      project.terrain[row * columns + col] = TerrainCode.Land;
      project.biome[row * columns + col] = BiomeCode.Grass;
    }
  }
  for (let row = 13; row < 18; row++) {
    for (let col = 13; col < 18; col++) {
      project.terrain[row * columns + col] = TerrainCode.Water;
      project.biome[row * columns + col] = BiomeCode.None;
    }
  }
  setProjectTheme(project, theme);
  return project;
}

function waterFills(log: Call[], project: MapProject): WaterTextureFills {
  return {
    ...waterTextureAreas(project),
    sea: () => log.push(['fill:sea']),
    water: () => log.push(['fill:water']),
  };
}

const at = (log: Call[], name: string): number => log.findIndex((c) => c[0] === name);

describe('water textures in the coastline drawing', () => {
  it('draws the sea, then the lakes inside their rectangles, after the fills and before the outline', () => {
    const project = islandWithLake();
    const geometry = buildCoastline(project, 'coloured');
    const { log, ctx } = recorder();
    drawCoastline(ctx, geometry, 'coloured', null, undefined, null, null, waterFills(log, project));
    const sea = at(log, 'fill:sea');
    const water = at(log, 'fill:water');
    expect(sea).toBeGreaterThan(-1);
    expect(water).toBeGreaterThan(sea);
    // Clipped to the water area (even-odd), then to the lake rectangles.
    expect(log.slice(0, sea).reverse().find((c) => c[0] === 'clip')).toEqual(['clip', 'evenodd']);
    const between = log.slice(sea, water);
    const lakes = waterLakeRects(project);
    expect(between.filter((c) => c[0] === 'rect').map((c) => c.slice(1))).toEqual(lakes.map((r) => [r.x, r.y, r.width, r.height]));
    expect(between.at(-1)).toEqual(['clip']);
    expect(log.findIndex((c) => c[0] === 'stroke')).toBeGreaterThan(water);
  });

  it('draws only the textured area when one fill is missing, keeping a sea-only texture off the lakes', () => {
    const project = islandWithLake();
    const geometry = buildCoastline(project, 'coloured');
    const cells = waterCellRects(project).map((r) => [r.x, r.y, r.width, r.height]);

    const lakesOnly = recorder();
    drawCoastline(lakesOnly.ctx, geometry, 'coloured', null, undefined, null, null, { ...waterFills(lakesOnly.log, project), sea: null });
    expect(at(lakesOnly.log, 'fill:sea')).toBe(-1);
    expect(at(lakesOnly.log, 'fill:water')).toBeGreaterThan(-1);

    const seaOnly = recorder();
    drawCoastline(seaOnly.ctx, geometry, 'coloured', null, undefined, null, null, { ...waterFills(seaOnly.log, project), water: null });
    const sea = at(seaOnly.log, 'fill:sea');
    expect(sea).toBeGreaterThan(-1);
    expect(at(seaOnly.log, 'fill:water')).toBe(-1);
    // The sea is clipped to the map minus the Water cells (even-odd), not minus the grown lake halo,
    // so open sea beside the lake stays textured.
    const before = seaOnly.log.slice(0, sea);
    const clip = before.map((c) => c[0]).lastIndexOf('clip');
    expect(before[clip]).toEqual(['clip', 'evenodd']);
    const path = before.slice(before.map((c) => c[0]).lastIndexOf('beginPath'), clip);
    const excluded = path.filter((c) => c[0] === 'rect').map((c) => c.slice(1));
    expect(excluded).toEqual([[0, 0, 128, 128], ...cells]);
    expect(excluded.slice(1)).not.toEqual(waterLakeRects(project).map((r) => [r.x, r.y, r.width, r.height]));

    const neither = recorder();
    drawCoastline(neither.ctx, geometry, 'coloured', null, undefined, null, null, { ...waterFills(neither.log, project), sea: null, water: null });
    const plain = recorder();
    drawCoastline(plain.ctx, geometry, 'coloured');
    expect(neither.log).toEqual(plain.log);
  });

  it('skips the lake texture on a map without Water cells and still draws on a map without a coast', () => {
    const project = createMapProject({ width: 64, height: 64 });
    const geometry = buildCoastline(project, 'coloured');
    const { log, ctx } = recorder();
    drawCoastline(ctx, geometry, 'coloured', null, undefined, null, null, waterFills(log, project));
    expect(at(log, 'fill:sea')).toBeGreaterThan(-1);
    expect(at(log, 'fill:water')).toBe(-1);
  });

  it('draws nothing on an all-Land map, or on a capped or empty geometry of a map with land', () => {
    const allLand = createMapProject({ width: 64, height: 64 });
    allLand.terrain.fill(TerrainCode.Land);
    allLand.biome.fill(BiomeCode.Grass);
    const island = islandWithLake();
    for (const [project, geometry] of [
      [allLand, buildCoastline(allLand, 'coloured')],
      [island, emptyCoastline(island.width, island.height)],
    ] as const) {
      const { log, ctx } = recorder();
      drawCoastline(ctx, geometry, 'coloured', null, undefined, null, null, waterFills(log, project));
      expect(at(log, 'fill:sea')).toBe(-1);
      expect(at(log, 'fill:water')).toBe(-1);
      // The blank geometry still touches nothing.
      const plain = recorder();
      drawCoastline(plain.ctx, geometry, 'coloured');
      expect(log).toEqual(plain.log);
      const hidden = recorder();
      drawVisibleCoastline(hidden.ctx, geometry, { land: false, water: true }, 'coloured', null, undefined, null, null, waterFills(hidden.log, project));
      expect(at(hidden.log, 'fill:sea')).toBe(-1);
    }
  });

  it('makes no extra call without water textures', () => {
    const project = islandWithLake();
    const geometry = buildCoastline(project, 'coloured');
    const a = recorder();
    const b = recorder();
    drawCoastline(a.ctx, geometry, 'coloured');
    drawCoastline(b.ctx, geometry, 'coloured', null, undefined, null, null, null);
    expect(b.log).toEqual(a.log);
    const empty = recorder();
    drawCoastline(empty.ctx, buildCoastline(createMapProject({ width: 64, height: 64 }), 'coloured'), 'coloured');
    expect(empty.log).toEqual([]);
  });

  it('draws them before the paper grain with a paper look', () => {
    const project = islandWithLake('parchment');
    const geometry = buildCoastline(project, 'parchment');
    const look = buildPaperLook(project, 'parchment', undefined, geometry);
    const { log, ctx } = recorder();
    drawCoastline(ctx, geometry, 'parchment', look, () => log.push(['grain']), null, null, waterFills(log, project));
    expect(at(log, 'fill:sea')).toBeGreaterThan(-1);
    expect(at(log, 'grain')).toBeGreaterThan(at(log, 'fill:water'));
  });

  it('gives way to an imported sea texture, which covers sea and lakes', () => {
    const project = islandWithLake('parchment');
    const geometry = buildCoastline(project, 'parchment');
    const look = buildPaperLook(project, 'parchment', undefined, geometry);
    for (const visibility of [{ land: true, water: true }, { land: false, water: true }]) {
      const { log, ctx } = recorder();
      drawVisibleCoastline(ctx, geometry, visibility, 'parchment', look, undefined, { sea: () => log.push(['imported']) }, null, waterFills(log, project));
      expect(at(log, 'imported')).toBeGreaterThan(-1);
      expect(at(log, 'fill:sea')).toBe(-1);
      expect(at(log, 'fill:water')).toBe(-1);
    }
  });

  it('follows the Water layer: hidden draws none, Land hidden still draws them', () => {
    const project = islandWithLake();
    const geometry = buildCoastline(project, 'coloured');
    const hidden = recorder();
    drawVisibleCoastline(hidden.ctx, geometry, { land: true, water: false }, 'coloured', null, undefined, null, null, waterFills(hidden.log, project));
    expect(at(hidden.log, 'fill:sea')).toBe(-1);
    expect(at(hidden.log, 'fill:water')).toBe(-1);
    const shown = recorder();
    drawVisibleCoastline(shown.ctx, geometry, { land: false, water: true }, 'coloured', null, undefined, null, null, waterFills(shown.log, project));
    expect(at(shown.log, 'fill:sea')).toBeGreaterThan(-1);
    expect(at(shown.log, 'fill:water')).toBeGreaterThan(-1);
  });
});
