import { BiomeCode, TerrainCode } from './catalog';
import { buildCoastline } from './coastline';
import {
  MAX_BIOME_BORDER_CELLS,
  buildBiomeBorders,
  countBiomeBorderCells,
  exceedsBiomeBorderCap,
  type BiomeBorders,
} from './biome-borders';
import { CELL_SIZE, createMapProject, type MapProject } from './map-project';
import { cellColor } from './raster-renderer';
import type { MapTheme } from './themes';

// P1 DEBT D5: pure biome border geometry. Regions are the smoothed Land colour classes; they are
// judged by what they enclose (points and cell centres), by the turns of their rings and by the
// border-cell cap. No timing is asserted.

const SLOW = 60000;
const THEMES: readonly MapTheme[] = ['coloured', 'parchment', 'monochrome'];
const LAND = TerrainCode.Land;
const SEA = TerrainCode.Sea;

type CellSpec = (col: number, row: number) => readonly [number, number];
type ColourRgb = readonly number[];
type SamplePt = { readonly x: number; readonly y: number };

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

const allLand = (columns: number, rows: number, biomeOf: (col: number, row: number) => number): MapProject =>
  gridProject(columns, rows, (col, row) => [LAND, biomeOf(col, row)]);

const G = BiomeCode.Grass;
const F = BiomeCode.Forest;
const S = BiomeCode.Sand;

const diagonal = (): MapProject => allLand(24, 24, (c, r) => (c + r < 24 ? F : G));
const disc = (): MapProject => allLand(40, 40, (c, r) => ((c - 19.5) ** 2 + (r - 19.5) ** 2 <= 100 ? F : G));
const singleCell = (): MapProject => allLand(16, 16, (c, r) => (c === 8 && r === 8 ? F : G));
const strip = (): MapProject => allLand(16, 16, (c) => (c === 8 ? F : G));
const diagonalStrip = (): MapProject => allLand(16, 16, (c, r) => (c === r ? F : G));
const threeWay = (): MapProject => allLand(16, 16, (c, r) => (c < 8 ? G : r < 8 ? F : S));
const saddle = (): MapProject => allLand(16, 16, (c, r) => ((c === 7 && r === 7) || (c === 8 && r === 8) ? F : G));
const checker = (): MapProject => allLand(16, 16, (c, r) => ((c + r) % 2 === 0 ? F : G));
const coast = (): MapProject =>
  gridProject(16, 16, (c, r) => (c >= 3 && c <= 12 && r >= 3 && r <= 12 ? [LAND, c < 8 ? F : G] : [SEA, BiomeCode.None]));
const staircase = (a: number, b: number): MapProject => allLand(60, 60, (c, r) => (r * b > c * a ? F : G));

const FIXTURES: readonly (readonly [string, () => MapProject])[] = [
  ['diagonal border', diagonal],
  ['disc', disc],
  ['single cell', singleCell],
  ['straight strip', strip],
  ['diagonal strip', diagonalStrip],
  ['three-way junction', threeWay],
  ['saddle', saddle],
  ['checkerboard', checker],
  ['coast', coast],
];

function classOf(biome: number): number {
  return biome >= 1 && biome <= 7 ? biome : 0;
}

function inRings(rings: readonly Float64Array[], x: number, y: number): boolean {
  let inside = false;
  for (const ring of rings) {
    const n = ring.length / 2;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const xi = ring[2 * i];
      const yi = ring[2 * i + 1];
      const xj = ring[2 * j];
      const yj = ring[2 * j + 1];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}

function regionsAt(borders: BiomeBorders, x: number, y: number): number[] {
  return borders.regions.filter((r) => inRings(r.rings, x, y)).map((r) => r.biome);
}

function built(p: MapProject, theme: MapTheme = 'coloured'): BiomeBorders {
  const b = buildBiomeBorders(p, theme);
  if (!b) throw new Error('expected biome borders for this fixture');
  return b;
}

/** Sample points on an irregular lattice, so none lies exactly on a ring edge. */
function lattice(width: number, height: number): SamplePt[] {
  const out: SamplePt[] = [];
  for (let x = 0.3117; x < width; x += 2.37123) {
    for (let y = 0.4219; y < height; y += 2.37123) out.push({ x, y });
  }
  return out;
}

function sameBytes(a: ArrayLike<number>, b: ArrayLike<number>): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function bruteCount(p: MapProject): number {
  let count = 0;
  for (let row = 0; row < p.rows; row++) {
    for (let col = 0; col < p.columns; col++) {
      const i = row * p.columns + col;
      if (p.terrain[i] !== LAND) continue;
      let border = false;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const c = col + dx;
          const r = row + dy;
          if (c < 0 || r < 0 || c >= p.columns || r >= p.rows) continue;
          const n = r * p.columns + c;
          if (p.terrain[n] === LAND && classOf(p.biome[n]) !== classOf(p.biome[i])) border = true;
        }
      }
      if (border) count++;
    }
  }
  return count;
}

describe('buildBiomeBorders: inputs without borders', () => {
  it('returns null without throwing for invalid sizes and mismatched rasters', () => {
    const p = diagonal();
    const bad: MapProject[] = [
      { ...p, width: 0 },
      { ...p, height: 1.5 },
      { ...p, columns: 0 },
      { ...p, rows: -1 },
      { ...p, terrain: new Uint8Array(3) },
      { ...p, biome: new Uint8Array(3) },
      { ...p, terrain: undefined as unknown as Uint8Array },
    ];
    for (const project of bad) {
      expect(buildBiomeBorders(project, 'coloured')).toBeNull();
    }
    // Anchor: the unbroken project has borders.
    expect(buildBiomeBorders(p, 'coloured')).not.toBeNull();
  });

  it('returns null for an all-Sea map, single-class land and classes that are never 8-adjacent', () => {
    expect(buildBiomeBorders(createMapProject({ width: 64, height: 64 }), 'coloured')).toBeNull();
    const oneClass = gridProject(16, 16, (c, r) => (c >= 4 && c <= 10 && r >= 4 && r <= 10 ? [LAND, G] : [SEA, 0]));
    expect(buildBiomeBorders(oneClass, 'coloured')).toBeNull();
    const apart = gridProject(16, 16, (c, r) =>
      c === 3 && r === 3 ? [LAND, F] : c === 10 && r === 10 ? [LAND, S] : [SEA, 0],
    );
    expect(buildBiomeBorders(apart, 'coloured')).toBeNull();
    // Anchor: the same two classes made 8-adjacent do give borders.
    const touching = gridProject(16, 16, (c, r) =>
      c === 3 && r === 3 ? [LAND, F] : c === 4 && r === 4 ? [LAND, S] : [SEA, 0],
    );
    expect(buildBiomeBorders(touching, 'coloured')).not.toBeNull();
  });
});

describe('buildBiomeBorders: purity', () => {
  it('is deterministic, returns fresh arrays and leaves the project bytes unchanged', () => {
    const p = coast();
    const terrain = Uint8Array.from(p.terrain);
    const biome = Uint8Array.from(p.biome);
    const a = built(p);
    const b = built(p);
    expect(a).toEqual(b);
    expect(a.regions.length).toBeGreaterThanOrEqual(2);
    expect(a.regions[0].rings[0]).not.toBe(b.regions[0].rings[0]);
    expect(sameBytes(p.terrain, terrain)).toBe(true);
    expect(sameBytes(p.biome, biome)).toBe(true);
  });
});

describe('buildBiomeBorders: region colours', () => {
  for (const theme of THEMES) {
    it(`gives each region the cellColor of its class in ${theme}`, () => {
      const borders = built(threeWay(), theme);
      const classes = borders.regions.map((r) => r.biome);
      expect(classes).toEqual(expect.arrayContaining([G, F, S]));
      for (const region of borders.regions) {
        expect(Array.from(region.rgb)).toEqual(Array.from(cellColor(LAND, region.biome, theme)));
        if (theme === 'monochrome') expect(region.rgb[0] === region.rgb[1] && region.rgb[1] === region.rgb[2]).toBe(true);
      }
    });
  }

  it('has the same ring geometry in every theme', () => {
    const [a, b, c] = THEMES.map((t) => built(diagonal(), t));
    expect(a.regions.map((r) => r.rings)).toEqual(b.regions.map((r) => r.rings));
    expect(a.regions.map((r) => r.rings)).toEqual(c.regions.map((r) => r.rings));
  });
});

describe('buildBiomeBorders: partition of the land', () => {
  for (const [name, make] of FIXTURES) {
    it(`covers every sample point inside the smoothed land exactly once: ${name}`, () => {
      const p = make();
      const borders = built(p);
      const geometry = buildCoastline(p);
      let checked = 0;
      for (const { x, y } of lattice(p.width, p.height)) {
        const land = geometry.fringe.length === 0 ? true : inRings(geometry.fillRings, x, y);
        if (!land) continue;
        checked++;
        expect(regionsAt(borders, x, y).length).toBe(1);
      }
      expect(checked).toBeGreaterThan(20);
    }, SLOW);

    it(`keeps the class of every Land cell at its centre: ${name}`, () => {
      const p = make();
      const borders = built(p);
      let checked = 0;
      for (let row = 0; row < p.rows; row++) {
        for (let col = 0; col < p.columns; col++) {
          const i = row * p.columns + col;
          if (p.terrain[i] !== LAND) continue;
          checked++;
          const at = regionsAt(borders, col * CELL_SIZE + 2.3, row * CELL_SIZE + 2.2);
          expect(at).toEqual([classOf(p.biome[i])]);
        }
      }
      expect(checked).toBeGreaterThan(0);
    }, SLOW);
  }
});

describe('buildBiomeBorders: smoothness', () => {
  function maxTurnDegrees(borders: BiomeBorders, width: number, height: number): { turn: number; measured: number } {
    const inMap = (x: number, y: number): boolean => x > 0 && y > 0 && x < width && y < height;
    let turn = 0;
    let measured = 0;
    for (const region of borders.regions) {
      for (const ring of region.rings) {
        const n = ring.length / 2;
        for (let i = 0; i < n; i++) {
          const a = (i + n - 1) % n;
          const c = (i + 1) % n;
          const [ax, ay, bx, by, cx, cy] = [ring[2 * a], ring[2 * a + 1], ring[2 * i], ring[2 * i + 1], ring[2 * c], ring[2 * c + 1]];
          if (!inMap(ax, ay) || !inMap(bx, by) || !inMap(cx, cy)) continue;
          const [ux, uy, vx, vy] = [bx - ax, by - ay, cx - bx, cy - by];
          const lu = Math.sqrt(ux * ux + uy * uy);
          const lv = Math.sqrt(vx * vx + vy * vy);
          if (lu === 0 || lv === 0) continue;
          const cos = Math.max(-1, Math.min(1, (ux * vx + uy * vy) / (lu * lv)));
          turn = Math.max(turn, (Math.acos(cos) * 180) / Math.PI);
          measured++;
        }
      }
    }
    return { turn, measured };
  }

  const cases: readonly (readonly [string, () => MapProject])[] = [
    ['slope 1:1', () => staircase(1, 1)],
    ['slope 1:2', () => staircase(1, 2)],
    ['slope 1:3', () => staircase(1, 3)],
    ['slope 2:3', () => staircase(2, 3)],
    ['circular region', disc],
  ];
  for (const [name, make] of cases) {
    it(`turns by at most 45 degrees between consecutive ring segments: ${name}`, () => {
      const p = make();
      const borders = built(p);
      expect(borders.regions.length).toBeGreaterThanOrEqual(2);
      const { turn, measured } = maxTurnDegrees(borders, p.width, p.height);
      // A pure 1:1 staircase may smooth to one straight line and leave no turn triple.
      if (name !== 'slope 1:1') expect(measured).toBeGreaterThanOrEqual(1);
      expect(turn).toBeLessThanOrEqual(45 + 1e-6);
    }, SLOW);
  }
});

describe('buildBiomeBorders: borders stay in place', () => {
  function squareDistance(px: number, py: number, col: number, row: number): number {
    const dx = Math.max(col * CELL_SIZE - px, 0, px - (col + 1) * CELL_SIZE);
    const dy = Math.max(row * CELL_SIZE - py, 0, py - (row + 1) * CELL_SIZE);
    return Math.sqrt(dx * dx + dy * dy);
  }
  for (const [name, make] of [['diagonal border', diagonal], ['disc', disc], ['three-way junction', threeWay]] as const) {
    it(`keeps ring points within 6 units of both sides of the border: ${name}`, () => {
      const p = make();
      const borders = built(p);
      let checked = 0;
      for (const region of borders.regions) {
        for (const ring of region.rings) {
          for (let i = 0; i + 1 < ring.length; i += 2) {
            const x = ring[i];
            const y = ring[i + 1];
            if (x <= 0 || y <= 0 || x >= p.width || y >= p.height) continue;
            let nearOwn = Infinity;
            let nearOther = Infinity;
            for (let row = 0; row < p.rows; row++) {
              for (let col = 0; col < p.columns; col++) {
                const d = squareDistance(x, y, col, row);
                if (classOf(p.biome[row * p.columns + col]) === region.biome) nearOwn = Math.min(nearOwn, d);
                else nearOther = Math.min(nearOther, d);
              }
            }
            checked++;
            expect(nearOwn).toBeLessThanOrEqual(6);
            expect(nearOther).toBeLessThanOrEqual(6);
          }
        }
      }
      expect(checked).toBeGreaterThanOrEqual(1);
    }, SLOW);
  }
});

describe('biome border cap', () => {
  it('counts Land cells with an 8-neighbour Land cell of another class', () => {
    for (const [, make] of FIXTURES) {
      const p = make();
      expect(countBiomeBorderCells(p)).toBe(bruteCount(p));
    }
    expect(bruteCount(coast())).toBeGreaterThan(0);
  });

  it('counts 0 for inputs without borders and stops early above stopAbove', () => {
    const p = diagonal();
    expect(countBiomeBorderCells({ ...p, width: 0 })).toBe(0);
    expect(countBiomeBorderCells(createMapProject({ width: 64, height: 64 }))).toBe(0);
    const total = bruteCount(p);
    expect(total).toBeGreaterThan(5);
    expect(countBiomeBorderCells(p, 3)).toBeGreaterThan(3);
  });

  it('does not read the rasters for a grid of at most the limit', () => {
    const p = checker();
    expect(p.columns * p.rows).toBeLessThanOrEqual(MAX_BIOME_BORDER_CELLS);
    let reads = 0;
    const spy = (target: Uint8Array): Uint8Array =>
      new Proxy(target, {
        get(t, key): unknown {
          if (typeof key === 'string' && /^\d+$/.test(key)) reads++;
          const value = Reflect.get(t, key, t) as unknown;
          return typeof value === 'function' ? (value as (...a: unknown[]) => unknown).bind(t) : value;
        },
      });
    const watched = { ...p, terrain: spy(p.terrain), biome: spy(p.biome) } as MapProject;
    expect(exceedsBiomeBorderCap(watched)).toBe(false);
    expect(reads).toBe(0);
    // Anchor: a limit under the grid size does read the rasters.
    expect(exceedsBiomeBorderCap(watched, 10)).toBe(true);
    expect(reads).toBeGreaterThan(0);
  });

  it('is exceeded only when the count is strictly above the limit', () => {
    const p = coast();
    const count = bruteCount(p);
    expect(p.columns * p.rows).toBeGreaterThan(count);
    expect(exceedsBiomeBorderCap(p, count)).toBe(false);
    expect(exceedsBiomeBorderCap(p, count - 1)).toBe(true);
  });

  it('builds borders at a limit equal to the count and returns null one below it', () => {
    const p = coast();
    const count = countBiomeBorderCells(p);
    expect(buildBiomeBorders(p, 'coloured', count)).not.toBeNull();
    expect(buildBiomeBorders(p, 'coloured', count - 1)).toBeNull();
  });
});
