/// <reference types="node" />
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import * as ts from 'typescript';
import { BiomeCode, TerrainCode } from './catalog';
import { validateGenerationOptions } from './generation-options';
import { generateLandmass } from './landmass';
import { createMapProject } from './map-project';

type ReliefOptions = {
  mountains: 'none' | 'few' | 'normal' | 'many';
  mountainPasses: 'none' | 'some' | 'many';
};
interface ReliefApi {
  WORLD_MOUNTAIN_MIN: number;
  buildWorldRelief(
    seed: number,
    terrain: Uint8Array,
    columns: number,
    rows: number,
    options: ReliefOptions,
  ): Uint16Array;
}
const reliefPath = resolve('src/app/map/world-relief.ts');

// The planned seam does not exist at RED. Load its pure TS module without a broken static import.
function loadRelief(): ReliefApi {
  const cache = new Map<string, { exports: Record<string, unknown> }>();
  function load(file: string): Record<string, unknown> {
    const hit = cache.get(file);
    if (hit) return hit.exports;
    const module = { exports: {} as Record<string, unknown> };
    cache.set(file, module);
    const source = ts.transpileModule(readFileSync(file, 'utf8'), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
      fileName: file,
    }).outputText;
    runInNewContext(
      source,
      {
        module,
        exports: module.exports,
        Uint8Array,
        Uint16Array,
        Uint32Array,
        Int32Array,
        Float64Array,
        require: (name: string) => {
          if (!name.startsWith('.'))
            throw new Error(`Unexpected nonlocal relief dependency: ${name}`);
          return load(
            resolve(dirname(file), name.endsWith('.ts') ? name : name + '.ts'),
          );
        },
      },
      { filename: file },
    );
    return module.exports;
  }
  const exports = load(reliefPath);
  if (
    typeof exports['buildWorldRelief'] !== 'function' ||
    typeof exports['WORLD_MOUNTAIN_MIN'] !== 'number'
  ) {
    throw new Error(
      'The approved relief seam must expose buildWorldRelief and WORLD_MOUNTAIN_MIN',
    );
  }
  return exports as unknown as ReliefApi;
}

function components(mask: Uint8Array, columns: number): number[][] {
  const seen = new Uint8Array(mask.length),
    groups: number[][] = [];
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || seen[start]) continue;
    const cells = [start];
    seen[start] = 1;
    for (let head = 0; head < cells.length; head++) {
      const i = cells[head],
        col = i % columns;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const j = i + dy * columns + dx;
          if (col + dx < 0 || col + dx >= columns || j < 0 || j >= mask.length)
            continue;
          if (mask[j] && !seen[j]) {
            seen[j] = 1;
            cells.push(j);
          }
        }
      }
    }
    groups.push(cells);
  }
  return groups;
}

function ridgeGeometry(cells: number[], heights: Uint16Array, columns: number) {
  const x = cells.map((i) => i % columns),
    y = cells.map((i) => Math.floor(i / columns));
  const mx = x.reduce((a, b) => a + b, 0) / x.length;
  const my = y.reduce((a, b) => a + b, 0) / y.length;
  let xx = 0,
    yy = 0,
    xy = 0;
  for (let n = 0; n < cells.length; n++) {
    xx += (x[n] - mx) ** 2;
    yy += (y[n] - my) ** 2;
    xy += (x[n] - mx) * (y[n] - my);
  }
  const discriminant = Math.sqrt((xx - yy) ** 2 + 4 * xy ** 2);
  const major = (xx + yy + discriminant) / 2;
  const minor = (xx + yy - discriminant) / 2;
  const vx = xy === 0 ? (xx >= yy ? 1 : 0) : xy;
  const vy = xy === 0 ? (xx >= yy ? 0 : 1) : major - xx;
  const norm = Math.hypot(vx, vy),
    ux = vx / norm,
    uy = vy / norm;
  const positions = cells.map((_, n) => (x[n] - mx) * ux + (y[n] - my) * uy);
  const lo = Math.min(...positions),
    hi = Math.max(...positions);
  const profile = new Map<number, number>();
  for (let n = 0; n < cells.length; n++) {
    const bin = Math.floor(positions[n] - lo);
    profile.set(bin, Math.max(profile.get(bin) ?? 0, heights[cells[n]]));
  }
  const crest = [...profile.entries()]
    .sort(([a], [b]) => a - b)
    .map(([, value]) => value);
  let peaks = 0;
  for (let i = 1; i + 1 < crest.length; i++) {
    if (crest[i] > crest[i - 1] && crest[i] > crest[i + 1]) peaks++;
  }
  return {
    ratio: major / Math.max(1, minor),
    span: hi - lo,
    direction: [ux, uy],
    centre: [mx, my],
    peaks,
  };
}

describe('GN1 World relief geometry', () => {
  it('GN1 World relief has seeded noisy elongated coastal ridges eligible biomes and increasing low pass crossings', (context) => {
    if (
      !existsSync(reliefPath) &&
      !validateGenerationOptions({ seed: 1, generator: 'world' }).ok
    ) {
      context.skip();
      return;
    }
    const api = loadRelief();
    const dimensions = { width: 1025, height: 769 };
    const grid = createMapProject(dimensions);
    let coastalHighest = false,
      crossingsSome = 0,
      crossingsMany = 0;
    let fewArea = 0,
      manyArea = 0,
      fewSpan = 0,
      manySpan = 0;
    const signatures: string[] = [];
    for (const seed of [1, 42, 137, 20261116]) {
      const checked = validateGenerationOptions({
        seed,
        generator: 'world',
        style: 'pangaea',
        landAmount: 0.6,
        decorate: false,
        mountains: 'few',
        mountainPasses: 'none',
      });
      expect(checked.ok).toBe(true);
      if (!checked.ok) throw new Error(checked.reason);
      const map = generateLandmass(checked.options, dimensions);
      const terrainBefore = map.terrain.slice();
      const build = (
        mountains: ReliefOptions['mountains'],
        mountainPasses: ReliefOptions['mountainPasses'],
      ) =>
        api.buildWorldRelief(seed, map.terrain, grid.columns, grid.rows, {
          mountains,
          mountainPasses,
        });
      const gentle = build('none', 'none');
      expect(gentle.length).toBe(grid.terrain.length);
      expect(build('none', 'some')).toEqual(gentle);
      expect(build('none', 'many')).toEqual(gentle);
      const landHeights = gentle.filter(
        (_, i) => map.terrain[i] === TerrainCode.Land,
      );
      expect(Math.max(...landHeights)).toBeLessThan(api.WORLD_MOUNTAIN_MIN);
      expect(new Set(landHeights).size).toBeGreaterThan(1);
      let neighbourDifference = 0,
        distantDifference = 0,
        neighbours = 0,
        distant = 0;
      const offset = Math.max(2, Math.floor(grid.columns / 8));
      for (let i = 0; i < gentle.length; i++) {
        if (map.terrain[i] !== TerrainCode.Land) continue;
        const col = i % grid.columns;
        if (col + 1 < grid.columns && map.terrain[i + 1] === TerrainCode.Land) {
          neighbourDifference += Math.abs(gentle[i] - gentle[i + 1]);
          neighbours++;
        }
        if (
          col + offset < grid.columns &&
          map.terrain[i + offset] === TerrainCode.Land
        ) {
          distantDifference += Math.abs(gentle[i] - gentle[i + offset]);
          distant++;
        }
      }
      expect(neighbours).toBeGreaterThan(0);
      expect(distant).toBeGreaterThan(0);
      expect(neighbourDifference / neighbours).toBeLessThan(
        distantDifference / distant,
      );
      const few = build('few', 'none'),
        many = build('many', 'none');
      expect(build('few', 'none')).toEqual(few);
      const eligible = (field: Uint16Array) =>
        Uint8Array.from(field, (h, i) =>
          Number(
            map.terrain[i] === TerrainCode.Land && h >= api.WORLD_MOUNTAIN_MIN,
          ),
        );
      const fewMask = eligible(few),
        manyMask = eligible(many);
      fewArea += fewMask.reduce((a, b) => a + b, 0);
      manyArea += manyMask.reduce((a, b) => a + b, 0);
      const fewRidges = components(fewMask, grid.columns)
        .filter((cells) => cells.length >= grid.columns / 4)
        .map((cells) => ridgeGeometry(cells, few, grid.columns));
      const manyRidges = components(manyMask, grid.columns)
        .filter((cells) => cells.length >= grid.columns / 4)
        .map((cells) => ridgeGeometry(cells, many, grid.columns));
      expect(
        fewRidges.some((ridge) => ridge.ratio > 2 && ridge.peaks >= 2),
      ).toBe(true);
      fewSpan += fewRidges.reduce((sum, ridge) => sum + ridge.span, 0);
      manySpan += manyRidges.reduce((sum, ridge) => sum + ridge.span, 0);
      signatures.push(
        JSON.stringify(
          fewRidges.map((ridge) => ({
            centre: ridge.centre,
            direction: ridge.direction,
            span: ridge.span,
          })),
        ),
      );
      let cx = 0,
        cy = 0,
        land = 0,
        highest = -1;
      for (let i = 0; i < map.terrain.length; i++) {
        if (map.terrain[i] !== TerrainCode.Land) continue;
        cx += i % grid.columns;
        cy += Math.floor(i / grid.columns);
        land++;
        if (highest < 0 || few[i] > few[highest]) highest = i;
        if (
          map.biome[i] === BiomeCode.Snow ||
          map.biome[i] === BiomeCode.Rocks
        ) {
          expect(few[i]).toBeGreaterThanOrEqual(api.WORLD_MOUNTAIN_MIN);
        }
      }
      const hx = highest % grid.columns,
        hy = Math.floor(highest / grid.columns);
      const centroidDistance = Math.hypot(hx - cx / land, hy - cy / land);
      let seaDistance = Infinity;
      for (let i = 0; i < map.terrain.length; i++) {
        if (map.terrain[i] === TerrainCode.Sea) {
          seaDistance = Math.min(
            seaDistance,
            Math.hypot(
              hx - (i % grid.columns),
              hy - Math.floor(i / grid.columns),
            ),
          );
        }
      }
      coastalHighest ||= seaDistance < centroidDistance;
      for (const passes of ['some', 'many'] as const) {
        const field = build('many', passes);
        const cuts = Uint8Array.from(field, (h, i) =>
          Number(manyMask[i] && h < api.WORLD_MOUNTAIN_MIN),
        );
        let crossings = 0;
        for (const cut of components(cuts, grid.columns)) {
          const hasRaisedFlanks = cut.some((i) => {
            const x = i % grid.columns,
              y = Math.floor(i / grid.columns);
            for (const [dx, dy] of [
              [1, 0],
              [0, 1],
              [1, 1],
              [1, -1],
            ]) {
              let left = false,
                right = false;
              for (
                let distance = 1;
                distance <= Math.ceil(grid.columns / 20);
                distance++
              ) {
                for (const sign of [-1, 1]) {
                  const c = x + sign * dx * distance,
                    r = y + sign * dy * distance;
                  if (c < 0 || c >= grid.columns || r < 0 || r >= grid.rows)
                    continue;
                  const j = r * grid.columns + c;
                  if (
                    map.terrain[j] === TerrainCode.Land &&
                    field[j] >= api.WORLD_MOUNTAIN_MIN
                  ) {
                    if (sign < 0) left = true;
                    else right = true;
                  }
                }
              }
              if (!left || !right) continue;
              const reachesGentleLand = (sign: number): boolean => {
                for (
                  let distance = 1;
                  distance <= Math.ceil(grid.columns / 20);
                  distance++
                ) {
                  const c = x - sign * dy * distance;
                  const r = y + sign * dx * distance;
                  if (c < 0 || c >= grid.columns || r < 0 || r >= grid.rows)
                    return false;
                  const j = r * grid.columns + c;
                  if (
                    map.terrain[j] !== TerrainCode.Land ||
                    field[j] >= api.WORLD_MOUNTAIN_MIN
                  )
                    return false;
                  if (many[j] < api.WORLD_MOUNTAIN_MIN) return true;
                }
                return false;
              };
              if (reachesGentleLand(-1) && reachesGentleLand(1)) return true;
            }
            return false;
          });
          if (hasRaisedFlanks) crossings++;
        }
        if (passes === 'some') crossingsSome += crossings;
        else crossingsMany += crossings;
      }
      expect(map.terrain).toEqual(terrainBefore);
    }
    expect(new Set(signatures).size).toBe(signatures.length);
    expect(coastalHighest).toBe(true);
    expect(fewArea).toBeGreaterThan(0);
    expect(manyArea).toBeGreaterThan(fewArea);
    expect(manySpan).toBeGreaterThan(fewSpan);
    expect(crossingsSome).toBeGreaterThan(0);
    expect(crossingsMany).toBeGreaterThan(crossingsSome);
  }, 120000);
});
