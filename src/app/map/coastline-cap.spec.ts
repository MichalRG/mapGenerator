import { BiomeCode, TerrainCode } from './catalog';
import { buildCoastline, type CoastlineGeometry } from './coastline';
import {
  MAX_COASTAL_CELLS,
  buildCoastlineLayers,
  countCoastalCells,
  emptyCoastline,
  exceedsCoastlineCap,
} from './coastline-cap';
import { setProjectLayerHidden } from './layers';
import { createMapProject, type MapProject } from './map-project';
import { buildPaperLook } from './paper-look';
import type { MapTheme } from './themes';

// P1 DEBT D3b: the cap on coastal (fringe) cells. Small fixtures use an injected limit; the real
// constant is checked with counter-only fixtures. No timing is asserted.

const SLOW = 60000;
const THEMES: readonly MapTheme[] = ['coloured', 'parchment', 'monochrome'];

type CellPos = readonly [number, number];

function project(width: number, height: number, land: readonly CellPos[] = []): MapProject {
  const p = createMapProject({ width, height });
  for (const [col, row] of land) {
    p.terrain[row * p.columns + col] = TerrainCode.Land;
    p.biome[row * p.columns + col] = BiomeCode.Grass;
  }
  return p;
}

function checkerboard(width: number, height: number): MapProject {
  const p = createMapProject({ width, height });
  for (let row = 0; row < p.rows; row++) {
    for (let col = 0; col < p.columns; col++) {
      if ((col + row) % 2 === 0) p.terrain[row * p.columns + col] = TerrainCode.Land;
    }
  }
  return p;
}

const fringeLength = (p: MapProject): number => buildCoastline(p).fringe.length;

/** A canonical text of geometry and look, typed arrays as plain arrays. Only for small fixtures. */
function canon(value: unknown): string {
  return JSON.stringify(value, (_key: string, v: unknown) => (ArrayBuffer.isView(v) ? Array.from(v as unknown as number[]) : v));
}

function sameBytes(a: ArrayLike<number>, b: ArrayLike<number>): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function isEmpty(geometry: CoastlineGeometry): boolean {
  return geometry.contours.length === 0 && geometry.fillRings.length === 0 && geometry.fringe.length === 0;
}

const island = (): MapProject => {
  const cells: CellPos[] = [];
  for (let row = 3; row <= 7; row++) for (let col = 4; col <= 10; col++) cells.push([col, row]);
  return project(64, 48, cells);
};

describe('countCoastalCells', () => {
  const fixtures: { name: string; build: () => MapProject }[] = [
    { name: 'all Sea', build: () => project(64, 48) },
    {
      name: 'all Land',
      build: () => {
        const p = project(64, 48);
        p.terrain.fill(TerrainCode.Land);
        return p;
      },
    },
    { name: 'one Land cell in the middle', build: () => project(64, 48, [[8, 6]]) },
    { name: 'Land touching the left edge', build: () => project(64, 48, [[0, 5], [0, 6]]) },
    { name: 'Land touching the top edge', build: () => project(64, 48, [[5, 0], [6, 0]]) },
    { name: 'Land touching the right edge', build: () => project(64, 48, [[15, 5], [15, 6]]) },
    { name: 'Land touching the bottom edge', build: () => project(64, 48, [[5, 11], [6, 11]]) },
    { name: 'Land in each corner', build: () => project(64, 48, [[0, 0], [15, 0], [0, 11], [15, 11]]) },
    { name: 'a diagonal strip', build: () => project(64, 48, [[2, 2], [3, 3], [4, 4], [5, 5], [6, 6], [7, 7]]) },
    { name: 'a 16 x 12 checkerboard', build: () => checkerboard(64, 48) },
    { name: 'a map whose size is not a multiple of 4', build: () => project(70, 50, [[3, 3], [4, 3], [4, 4], [17, 12]]) },
    { name: 'an island with Water inside', build: () => {
      const p = island();
      p.terrain[5 * p.columns + 7] = TerrainCode.Water;
      return p;
    } },
  ];

  for (const fixture of fixtures) {
    it(`equals the fringe length of buildCoastline for ${fixture.name}`, () => {
      const p = fixture.build();
      expect(countCoastalCells(p)).toBe(fringeLength(p));
    });
  }

  it('counts 0 for an all-Sea map and 9 for one Land cell in the middle', () => {
    expect(countCoastalCells(project(64, 48))).toBe(0);
    expect(countCoastalCells(project(64, 48, [[8, 6]]))).toBe(9);
  });

  it('reports a value above stopAbove when the pattern has more coastal cells', () => {
    const p = checkerboard(64, 48);
    const n = fringeLength(p);
    expect(n).toBeGreaterThan(2);
    expect(countCoastalCells(p, n - 2)).toBeGreaterThan(n - 2);
  });

  it('reports the exact count when the pattern has no more than stopAbove coastal cells', () => {
    const p = checkerboard(64, 48);
    const n = fringeLength(p);
    expect(countCoastalCells(p, n)).toBe(n);
    expect(countCoastalCells(p, n * 5)).toBe(n);
  });

  it('returns 0 when the terrain does not match the grid, like buildCoastline', () => {
    const p = project(64, 48, [[8, 6]]);
    const broken = { ...p, terrain: new Uint8Array(5) } as MapProject;
    expect(fringeLength(broken)).toBe(0);
    expect(countCoastalCells(broken)).toBe(0);
  });

  it('never changes the terrain or the biome', () => {
    const p = checkerboard(64, 48);
    const terrain = p.terrain.slice();
    const biome = p.biome.slice();
    countCoastalCells(p);
    countCoastalCells(p, 5);
    expect(sameBytes(p.terrain, terrain)).toBe(true);
    expect(sameBytes(p.biome, biome)).toBe(true);
  });
});

describe('exceedsCoastlineCap', () => {
  it('is false when the count equals the limit and true at limit + 1', () => {
    const p = project(64, 48, [[8, 6]]);
    const n = countCoastalCells(p);
    expect(n).toBe(9);
    expect(exceedsCoastlineCap(p, n)).toBe(false);
    expect(exceedsCoastlineCap(p, n - 1)).toBe(true);
    expect(exceedsCoastlineCap(p, n + 1)).toBe(false);
  });

  it('is false for a map without coast whatever the limit', () => {
    expect(exceedsCoastlineCap(project(64, 48), 0)).toBe(false);
  });

  it('leaves the terrain unchanged after the cap decision', () => {
    const p = checkerboard(64, 48);
    const terrain = p.terrain.slice();
    exceedsCoastlineCap(p, countCoastalCells(p) - 1);
    expect(sameBytes(p.terrain, terrain)).toBe(true);
  });

  it('uses 262144 as the cap', () => {
    expect(MAX_COASTAL_CELLS).toBe(262144);
  });

  it(
    'keeps a 512 x 512-cell checkerboard (262144 coastal cells) under the real cap',
    () => {
      const p = checkerboard(2048, 2048);
      expect(countCoastalCells(p)).toBe(262144);
      expect(exceedsCoastlineCap(p)).toBe(false);
    },
    SLOW,
  );

  it(
    'puts a 513 x 512-cell checkerboard (262656 coastal cells) above the real cap',
    () => {
      const p = checkerboard(2052, 2048);
      expect(exceedsCoastlineCap(p)).toBe(true);
    },
    SLOW,
  );
});

describe('buildCoastlineLayers', () => {
  it('equals buildCoastline and buildPaperLook under the limit, in every theme', () => {
    const p = island();
    const limit = countCoastalCells(p);
    for (const theme of THEMES) {
      const layers = buildCoastlineLayers(p, theme, undefined, limit);
      expect(layers.capped).toBe(false);
      expect(canon(layers.geometry)).toBe(canon(buildCoastline(p, theme)));
      expect(canon(layers.look)).toBe(canon(buildPaperLook(p, theme)));
    }
  });

  it('builds the full look with the default limit on a small map', () => {
    const p = island();
    const layers = buildCoastlineLayers(p, 'parchment');
    expect(layers.capped).toBe(false);
    expect(layers.look).not.toBeNull();
    expect(layers.geometry.fringe.length).toBeGreaterThan(0);
  });

  it('gives empty geometry with the map size, no look and capped above the limit, in every theme', () => {
    const p = island();
    const limit = countCoastalCells(p) - 1;
    for (const theme of THEMES) {
      const layers = buildCoastlineLayers(p, theme, undefined, limit);
      expect(layers.capped).toBe(true);
      expect(layers.look).toBeNull();
      expect(isEmpty(layers.geometry)).toBe(true);
      expect(layers.geometry.width).toBe(p.width);
      expect(layers.geometry.height).toBe(p.height);
    }
  });

  it('decides the same with Land or Water hidden', () => {
    const p = island();
    const limit = countCoastalCells(p) - 1;
    setProjectLayerHidden(p, 'land', true);
    setProjectLayerHidden(p, 'water', true);
    for (const theme of THEMES) expect(buildCoastlineLayers(p, theme, undefined, limit).capped).toBe(true);
    expect(buildCoastlineLayers(p, 'parchment', undefined, limit + 1).capped).toBe(false);
  });

  it('does not touch the project', () => {
    const p = island();
    const terrain = p.terrain.slice();
    const n = countCoastalCells(p);
    buildCoastlineLayers(p, 'parchment', undefined, n - 1);
    buildCoastlineLayers(p, 'parchment', undefined, n * 100);
    expect(sameBytes(p.terrain, terrain)).toBe(true);
  });

  it('returns to the full result when edits take the project under the limit again, and back', () => {
    const p = island();
    const limit = countCoastalCells(p);
    const at = (): boolean => buildCoastlineLayers(p, 'parchment', undefined, limit).capped;
    expect(at()).toBe(false);
    p.terrain[10 * p.columns + 13] = TerrainCode.Land; // a far single cell adds 9 coastal cells
    expect(at()).toBe(true);
    p.terrain[10 * p.columns + 13] = TerrainCode.Sea;
    const again = buildCoastlineLayers(p, 'parchment', undefined, limit);
    expect(again.capped).toBe(false);
    expect(canon(again.geometry)).toBe(canon(buildCoastline(p, 'parchment')));
    expect(canon(again.look)).toBe(canon(buildPaperLook(p, 'parchment')));
    p.terrain[10 * p.columns + 13] = TerrainCode.Land;
    expect(at()).toBe(true);
  });
});

describe('emptyCoastline', () => {
  it('has the given size and no contours, rings or fringe, freshly allocated', () => {
    const a = emptyCoastline(64, 48);
    const b = emptyCoastline(64, 48);
    expect(a.width).toBe(64);
    expect(a.height).toBe(48);
    expect(isEmpty(a)).toBe(true);
    expect(a.contours).not.toBe(b.contours);
  });
});
