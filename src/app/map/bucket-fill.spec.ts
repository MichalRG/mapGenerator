import type { Brush } from './brush';
import { BiomeCode as B, TerrainCode as T } from './catalog';
import { applyPatch, type EditPatch } from './history';
import type { TerrainLocks } from './layer-locks';
import { CELL_SIZE, createMapProject, type MapProject } from './map-project';

interface FillModule {
  prepareBucketFill(
    project: MapProject,
    seedIndex: number,
    brush: Brush,
    locks: TerrainLocks,
  ): EditPatch | null;
}

async function prepare(
  project: MapProject,
  seed: number,
  brush: Brush,
  locks = { land: false, water: false },
) {
  // A bounded dynamic import lets the base report a named contract failure, not a broken test bundle.
  const suffix = 'fill';
  let loaded: FillModule;
  try {
    loaded = await import('./bucket-' + suffix + '.ts');
  } catch (error) {
    expect.fail(`F1 read-only Bucket patch API is required: ${String(error)}`);
  }
  expect(typeof loaded.prepareBucketFill).toBe('function');
  return loaded.prepareBucketFill(project, seed, brush, locks);
}

function grid(rows: readonly string[]): MapProject {
  const p = createMapProject({
    width: rows[0].length * CELL_SIZE,
    height: rows.length * CELL_SIZE,
  });
  const terrain: Record<string, number> = { S: T.Sea, W: T.Water, L: T.Land };
  rows
    .join('')
    .split('')
    .forEach((code, i) => {
      p.terrain[i] = terrain[code];
      p.biome[i] = code === 'L' ? B.Forest : B.None;
    });
  return p;
}

function bytes(p: MapProject) {
  return { terrain: Array.from(p.terrain), biome: Array.from(p.biome) };
}

function assertPatch(
  p: MapProject,
  patch: EditPatch | null,
  indices: number[],
  targetTerrain: number,
  targetBiome: number,
): void {
  expect(patch, 'a changed region produces a reversible patch').not.toBeNull();
  if (!patch) throw new Error('missing fill patch');
  const original = bytes(p);
  expect(new Set(patch.indices).size).toBe(indices.length);
  expect([...patch.indices].sort((a, b) => a - b)).toEqual(
    [...indices].sort((a, b) => a - b),
  );
  for (const array of [
    patch.terrainBefore,
    patch.terrainAfter,
    patch.biomeBefore,
    patch.biomeAfter,
  ]) {
    expect(array.length).toBe(indices.length);
  }
  const cols = indices.map((i) => i % p.columns),
    rows = indices.map((i) => Math.floor(i / p.columns));
  expect(patch.bounds).toEqual({
    minCol: Math.min(...cols),
    maxCol: Math.max(...cols),
    minRow: Math.min(...rows),
    maxRow: Math.max(...rows),
  });
  patch.indices.forEach((index, i) => {
    expect([patch.terrainBefore[i], patch.biomeBefore[i]]).toEqual([
      p.terrain[index],
      p.biome[index],
    ]);
    expect([patch.terrainAfter[i], patch.biomeAfter[i]]).toEqual([
      targetTerrain,
      targetBiome,
    ]);
  });
  applyPatch(p, patch, 'redo');
  const changed = new Set(indices);
  expect(bytes(p)).toEqual({
    terrain: original.terrain.map((t, i) =>
      changed.has(i) ? targetTerrain : t,
    ),
    biome: original.biome.map((b, i) => (changed.has(i) ? targetBiome : b)),
  });
  applyPatch(p, patch, 'undo');
  expect(bytes(p)).toEqual(original);
}

describe('F1 four-connected Bucket patch contracts', () => {
  it('F1 terrain fill isolates an enclosed sea and distinguishes Water from Sea without mutating preparation', async () => {
    for (const target of [T.Land, T.Water]) {
      const p = grid([
        'SSSSSSS',
        'SLLLLLS',
        'SLSWSLS',
        'SLSSSLS',
        'SLLLLLS',
        'SSSSSSS',
      ]);
      const before = bytes(p);
      const seed = 2 * p.columns + 2;
      const members = [
        seed,
        seed + p.columns,
        seed + p.columns + 1,
        seed + p.columns + 2,
        seed + 2,
      ];
      const patch = await prepare(p, seed, {
        kind: 'terrain',
        terrain: target,
      });
      expect(bytes(p)).toEqual(before);
      assertPatch(
        p,
        patch,
        members,
        target,
        target === T.Land ? B.Grass : B.None,
      );
    }
    const p = grid(['SWSS', 'SWWW', 'SSSS']);
    const seed = 1;
    const patch = await prepare(p, seed, { kind: 'terrain', terrain: T.Sea });
    assertPatch(p, patch, [1, 5, 6, 7], T.Sea, B.None);
  });

  it('F1 terrain membership ignores biomes but never joins diagonal or row-wrapped cells', async () => {
    for (const target of [T.Sea, T.Water]) {
      const p = grid(['LLSL', 'SSLS', 'LSSL']);
      p.biome[0] = B.None;
      p.biome[1] = B.Snow;
      const before = bytes(p);
      const patch = await prepare(p, 0, { kind: 'terrain', terrain: target });
      expect(bytes(p)).toEqual(before);
      assertPatch(p, patch, [0, 1], target, B.None);
      const diagonal = await prepare(p, 6, {
        kind: 'terrain',
        terrain: target,
      });
      assertPatch(p, diagonal, [6], target, B.None);
      const rowEnd = await prepare(p, 3, { kind: 'terrain', terrain: target });
      assertPatch(p, rowEnd, [3], target, B.None);
      const rowStart = await prepare(p, 8, {
        kind: 'terrain',
        terrain: target,
      });
      assertPatch(p, rowStart, [8], target, B.None);
    }
    const p = grid(['SSSL', 'LSSS']);
    assertPatch(
      p,
      await prepare(p, 3, { kind: 'terrain', terrain: T.Sea }),
      [3],
      T.Sea,
      B.None,
    );
  });

  it('F1 selecting existing terrain preserves all bytes including Land with biome None', async () => {
    const p = grid(['LLSW']);
    p.biome[0] = B.None;
    const before = bytes(p);
    for (const [seed, terrain] of [
      [0, T.Land],
      [1, T.Land],
      [2, T.Sea],
      [3, T.Water],
    ] as const) {
      expect(await prepare(p, seed, { kind: 'terrain', terrain })).toBeNull();
    }
    expect(bytes(p)).toEqual(before);
  });

  it('F1 biome fill follows only matching connected Land including None and rejects non-Land seeds', async () => {
    for (const source of [B.Forest, B.None]) {
      const p = grid(['LLSLL', 'LLWLL', 'SLLLL']);
      p.biome.fill(B.None);
      p.terrain.forEach((t, i) => {
        if (t === T.Land) p.biome[i] = source;
      });
      p.biome[8] = B.Sand;
      p.biome[13] = B.Sand;
      const before = bytes(p);
      const patch = await prepare(p, 0, { kind: 'biome', biome: B.Snow });
      expect(bytes(p)).toEqual(before);
      assertPatch(p, patch, [0, 1, 5, 6, 11, 12], T.Land, B.Snow);
      for (const seed of [2, 7]) {
        expect(
          await prepare(p, seed, { kind: 'biome', biome: B.Snow }),
        ).toBeNull();
      }
      expect(await prepare(p, 0, { kind: 'biome', biome: source })).toBeNull();
    }
  });

  it('F1 patch preparation rejects invalid seeds and source or destination locks without changing bytes', async () => {
    const p = grid(['SLW']);
    const before = bytes(p);
    for (const seed of [-1, p.terrain.length, 0.5, NaN, Infinity, -Infinity]) {
      expect(
        await prepare(p, seed, { kind: 'terrain', terrain: T.Land }),
      ).toBeNull();
    }
    for (const locks of [
      { land: true, water: false },
      { land: false, water: true },
      { land: true, water: true },
    ]) {
      expect(
        await prepare(p, 0, { kind: 'terrain', terrain: T.Land }, locks),
      ).toBeNull();
      expect(
        await prepare(p, 1, { kind: 'terrain', terrain: T.Sea }, locks),
      ).toBeNull();
    }
    expect(bytes(p)).toEqual(before);
  });
});
