import { withoutBiomeBorders } from './biome-borders';
import { BiomeCode, TerrainCode } from './catalog';
import { buildCoastline, type CoastlineGeometry } from './coastline';
import { drawCoastline, type CoastlineContext } from './coastline-render';
import { distanceToSegment } from './coordinates';
import { CELL_SIZE, createMapProject, type MapProject } from './map-project';
import { MAP_THEMES } from './themes';

function put(project: MapProject, col: number, row: number, code: number): void {
  const i = row * project.columns + col;
  project.terrain[i] = code;
  project.biome[i] = code === TerrainCode.Land ? BiomeCode.Grass : BiomeCode.None;
}

function halfLand(): MapProject {
  const project = createMapProject({ width: 256, height: 192 });
  for (let row = 0; row < project.rows; row++) {
    for (let col = 0; col < project.columns / 2; col++) put(project, col, row, TerrainCode.Land);
  }
  return project;
}

function inside(rings: readonly ArrayLike<number>[], x: number, y: number): boolean {
  let hit = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
      if (ring[i + 1] > y !== ring[j + 1] > y &&
          x < (ring[j] - ring[i]) * (y - ring[i + 1]) / (ring[j + 1] - ring[i + 1]) + ring[i]) hit = !hit;
    }
  }
  return hit;
}

function topology(project: MapProject, geometry: CoastlineGeometry): void {
  expect(geometry.contours.length).toBeGreaterThan(0);
  for (let row = 0; row < project.rows; row++) {
    for (let col = 0; col < project.columns; col++) {
      expect(inside(geometry.fillRings, (col + 0.5) * CELL_SIZE, (row + 0.5) * CELL_SIZE),
        `cell ${col},${row}`).toBe(project.terrain[row * project.columns + col] === TerrainCode.Land);
    }
  }
  for (const contour of geometry.contours) {
    const p = contour.points;
    for (let i = 0; i < p.length; i += 2) {
      expect(p[i]).toBeGreaterThanOrEqual(0);
      expect(p[i]).toBeLessThanOrEqual(project.width);
      expect(p[i + 1]).toBeGreaterThanOrEqual(0);
      expect(p[i + 1]).toBeLessThanOrEqual(project.height);
      const onFill = geometry.fillRings.some((ring) => {
        for (let a = 0, b = ring.length - 2; a < ring.length; b = a, a += 2) {
          if (distanceToSegment({ x: p[i], y: p[i + 1] },
            { x: ring[a], y: ring[a + 1] }, { x: ring[b], y: ring[b + 1] }) < 1e-7) return true;
        }
        return false;
      });
      expect(onFill, 'outline lies on the fill/texture clip boundary').toBe(true);
      const next = i + 2 < p.length ? i + 2 : contour.closed ? 0 : -1;
      if (next < 0) continue;
      const onFrame = (x: number, y: number, a: number, b: number) =>
        x === a && (x === 0 || x === project.width) || y === b && (y === 0 || y === project.height);
      expect(onFrame(p[i], p[i + 1], p[next], p[next + 1]), 'no frame outline').toBe(false);
    }
  }
}

function strokes(geometry: CoastlineGeometry): unknown[] {
  const result: unknown[] = [];
  const saved: Record<string, unknown>[] = [];
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (target, key) => key in target ? target[String(key)] : (...args: unknown[]) => {
      if (key === 'save') saved.push({ ...target });
      if (key === 'restore') {
        for (const name of Object.keys(target)) delete target[name];
        Object.assign(target, saved.pop());
      }
      if (key === 'stroke') result.push({
        width: target['lineWidth'], color: target['strokeStyle'], alpha: target['globalAlpha'] ?? 1,
      });
      void args;
    },
    set: (target, key, value) => { target[String(key)] = value; return true; },
  }) as unknown as CoastlineContext;
  drawCoastline(ctx, geometry, 'coloured');
  return result;
}

describe('B2 deterministic shoreline geometry', () => {
  it('B2 varies a long shore deterministically without editing cells and restores disabled geometry', () => {
    const project = halfLand();
    const terrain = project.terrain.slice(), biome = project.biome.slice();
    const baseline = buildCoastline(project);
    Object.assign(project.settings, { softCoast: true });
    const enabled = buildCoastline(project);
    expect(enabled.contours).not.toEqual(baseline.contours);
    expect(buildCoastline(project)).toEqual(enabled);
    for (const theme of MAP_THEMES) expect(buildCoastline(project, theme).contours).toEqual(enabled.contours);
    const xs = enabled.contours.flatMap((c) => Array.from(c.points).filter((_n, i) =>
      i % 2 === 0 && c.points[i + 1] > project.height / 4 && c.points[i + 1] < project.height * 3 / 4));
    expect(Math.max(...xs) - Math.min(...xs), 'a straight run gains visible small variations').toBeGreaterThan(0.01);
    expect(Math.max(...xs) - Math.min(...xs), 'variation stays below one raster cell').toBeLessThan(CELL_SIZE);
    expect(project.terrain).toEqual(terrain);
    expect(project.biome).toEqual(biome);
    Reflect.deleteProperty(project.settings, 'softCoast');
    expect(buildCoastline(project)).toEqual(baseline);
  });

  it('B2 keeps island lake narrow-bridge and frame-shore topology aligned with fill clips', () => {
    const project = halfLand();
    for (let row = 12; row < 20; row++) {
      for (let col = 10; col < 18; col++) put(project, col, row, TerrainCode.Water);
    }
    for (let row = 26; row < 36; row++) {
      for (let col = 42; col < 52; col++) put(project, col, row, TerrainCode.Land);
    }
    for (let col = project.columns / 2; col < 43; col++) put(project, col, 30, TerrainCode.Land);
    for (let row = 5; row < 10; row++) {
      for (let col = 50; col < 56; col++) put(project, col, row, TerrainCode.Land);
    }
    Object.assign(project.settings, { softCoast: true });
    const enabled = buildCoastline(project);
    topology(project, enabled);
    Reflect.deleteProperty(project.settings, 'softCoast');
    expect(enabled.contours).not.toEqual(buildCoastline(project).contours);
  });

  it('B2 treats Sea and painted Water shores alike but not water-only or biome-only boundaries', () => {
    const project = halfLand();
    Object.assign(project.settings, { softCoast: true });
    const seaShore = buildCoastline(project);
    for (let i = 0; i < project.terrain.length; i++) {
      if (project.terrain[i] === TerrainCode.Sea) project.terrain[i] = TerrainCode.Water;
    }
    expect(buildCoastline(project).contours).toEqual(seaShore.contours);
    expect(strokes(seaShore).length, 'enabled shore has both falloffs as well as ink').toBeGreaterThan(1);
    for (const land of [false, true]) {
      const noShore = createMapProject({ width: 64, height: 64 });
      for (let i = 0; i < noShore.terrain.length; i++) {
        noShore.terrain[i] = land ? TerrainCode.Land : i % 2 ? TerrainCode.Sea : TerrainCode.Water;
        noShore.biome[i] = land ? i % 2 ? BiomeCode.Grass : BiomeCode.Forest : BiomeCode.None;
      }
      const off = buildCoastline(noShore);
      Object.assign(noShore.settings, { softCoast: true });
      const on = buildCoastline(noShore);
      expect(on.contours).toEqual([]);
      expect(strokes(on)).toEqual(strokes(off));
    }
  });

  it('B2 keeps coast falloffs when deferred strokes suppress stale biome fills', () => {
    const project = halfLand();
    Object.assign(project.settings, { softCoast: true });
    for (let row = 0; row < project.rows; row++) project.biome[row * project.columns + 3] = BiomeCode.Forest;
    const coast = buildCoastline(project);
    expect(coast.biomes?.regions.length).toBeGreaterThan(0);
    const expected = strokes(coast);
    expect(expected.length).toBeGreaterThan(1);
    expect(strokes(withoutBiomeBorders(coast))).toEqual(expected);
  });
});
