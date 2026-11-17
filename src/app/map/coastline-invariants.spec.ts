import { BiomeCode, TerrainCode } from './catalog';
import { buildCoastline, type CoastContour, type CoastFringeCell, type CoastlineGeometry } from './coastline';
import { CELL_SIZE, createMapProject, type MapProject } from './map-project';

// Invariants of the smoothed coastline that must hold on a whole set of fixtures (all map sizes
// here are multiples of the cell size). Helpers are local so the spec is self-contained.

function sea(columns: number, rows: number): MapProject {
  return createMapProject({ width: columns * CELL_SIZE, height: rows * CELL_SIZE });
}

function put(project: MapProject, col: number, row: number, terrain: number, biome: number = BiomeCode.None): void {
  const index = row * project.columns + col;
  project.terrain[index] = terrain;
  project.biome[index] = biome;
}

function land(project: MapProject, col: number, row: number, biome: number = BiomeCode.Grass): void {
  put(project, col, row, TerrainCode.Land, biome);
}

function isLandCell(project: MapProject, col: number, row: number): boolean {
  return project.terrain[row * project.columns + col] === TerrainCode.Land;
}

function insideRings(rings: readonly ArrayLike<number>[], x: number, y: number): boolean {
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

function cellHash(col: number, row: number): number {
  let h = Math.imul(col + 1, 0x9e3779b1) ^ Math.imul(row + 7, 0x85ebca6b);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return h >>> 0;
}

function pseudoRandom(columns: number, rows: number): MapProject {
  const project = sea(columns, rows);
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < columns; col++) {
      const h = cellHash(col, row);
      const v = h % 100;
      if (v < 45) land(project, col, row, 1 + ((h >>> 8) % 7));
      else if (v < 55) put(project, col, row, TerrainCode.Water);
      else if (v < 58) put(project, col, row, 3);
    }
  }
  return project;
}

interface Fixture {
  name: string;
  project: MapProject;
}

function smallFixtures(): Fixture[] {
  const fixtures: Fixture[] = [];
  const add = (name: string, build: (p: MapProject) => void, columns = 8, rows = 8, fill = false): void => {
    const project = sea(columns, rows);
    if (fill) {
      project.terrain.fill(TerrainCode.Land);
      project.biome.fill(BiomeCode.Grass);
    }
    build(project);
    fixtures.push({ name, project });
  };
  add('single island', (p) => land(p, 3, 3));
  add('water lake', (p) => put(p, 3, 3, TerrainCode.Water), 8, 8, true);
  add('sea lake', (p) => put(p, 3, 3, TerrainCode.Sea), 8, 8, true);
  add('main-diagonal saddle', (p) => {
    land(p, 3, 3);
    land(p, 4, 4);
  });
  add('anti-diagonal saddle', (p) => {
    land(p, 4, 3);
    land(p, 3, 4);
  });
  add('edge cell', (p) => land(p, 0, 3));
  add('corner cell', (p) => land(p, 0, 0));
  add('full-width band', (p) => {
    for (let col = 0; col < 8; col++) {
      land(p, col, 3);
      land(p, col, 4);
    }
  });
  add(
    'checkerboard',
    (p) => {
      for (let row = 0; row < 16; row++) for (let col = 0; col < 16; col++) if ((col + row) % 2 === 0) land(p, col, row);
    },
    16,
    16,
  );
  add('L shape', (p) => {
    for (const [col, row] of [[2, 2], [2, 3], [2, 4], [3, 4], [4, 4]]) land(p, col, row);
  });
  add('2 x 2 block', (p) => {
    for (const [col, row] of [[3, 3], [4, 3], [3, 4], [4, 4]]) land(p, col, row);
  });
  add('diagonal strip', (p) => {
    for (let i = 1; i <= 5; i++) land(p, i, i);
  });
  add('ring around a lake', (p) => {
    for (let row = 1; row <= 5; row++) for (let col = 1; col <= 5; col++) land(p, col, row);
    put(p, 3, 3, TerrainCode.Water);
  });
  add('bottom-right corner and edges', (p) => {
    land(p, 7, 7);
    land(p, 7, 3);
    land(p, 3, 7);
  });
  return fixtures;
}

function randomFixtures(): Fixture[] {
  return [{ name: '64 x 64 pseudo-random pattern', project: pseudoRandom(64, 64) }];
}

function pointsOf(contour: CoastContour): [number, number][] {
  const out: [number, number][] = [];
  const p = contour.points;
  for (let i = 0; i + 1 < p.length; i += 2) out.push([p[i], p[i + 1]]);
  return out;
}

function centresOnTheirSide(geometry: CoastlineGeometry, project: MapProject): string[] {
  const wrong: string[] = [];
  for (let row = 0; row < project.rows; row++) {
    for (let col = 0; col < project.columns; col++) {
      const x = (col + 0.5) * CELL_SIZE;
      const y = (row + 0.5) * CELL_SIZE;
      if (insideRings(geometry.fillRings, x, y) !== isLandCell(project, col, row)) wrong.push(`${col},${row}`);
    }
  }
  return wrong;
}

/** Reports repeated points and the sharpest turn between consecutive segments, including the closing turn. */
function smoothnessProblems(geometry: CoastlineGeometry): string[] {
  const problems: string[] = [];
  const limit = Math.PI / 4 + 1e-9;
  geometry.contours.forEach((contour: CoastContour, index: number) => {
    const pts = pointsOf(contour);
    const n = pts.length;
    const segments = contour.closed ? n : n - 1;
    for (let i = 0; i < segments; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % n];
      if (a[0] === b[0] && a[1] === b[1]) problems.push(`contour ${index}: points ${i} and ${(i + 1) % n} are equal`);
    }
    const first = contour.closed ? 0 : 1;
    const last = contour.closed ? n - 1 : n - 2;
    for (let i = first; i <= last; i++) {
      const prev = pts[(i - 1 + n) % n];
      const cur = pts[i];
      const next = pts[(i + 1) % n];
      const d1x = cur[0] - prev[0];
      const d1y = cur[1] - prev[1];
      const d2x = next[0] - cur[0];
      const d2y = next[1] - cur[1];
      const angle = Math.atan2(Math.abs(d1x * d2y - d1y * d2x), d1x * d2x + d1y * d2y);
      if (!(angle <= limit)) problems.push(`contour ${index}: turn ${((angle * 180) / Math.PI).toFixed(1)} deg at point ${i}`);
    }
  });
  return problems;
}

function confinementProblems(geometry: CoastlineGeometry, project: MapProject): string[] {
  const fringe = new Set<number>();
  for (const cell of geometry.fringe) fringe.add((cell as CoastFringeCell).row * project.columns + (cell as CoastFringeCell).col);
  const eps = 1e-9;
  const problems: string[] = [];
  geometry.contours.forEach((contour: CoastContour, index: number) => {
    pointsOf(contour).forEach(([x, y]: [number, number], i: number) => {
      const baseCol = Math.floor(x / CELL_SIZE);
      const baseRow = Math.floor(y / CELL_SIZE);
      let found = false;
      for (let col = baseCol - 1; col <= baseCol && !found; col++) {
        for (let row = baseRow - 1; row <= baseRow && !found; row++) {
          if (col < 0 || row < 0 || col >= project.columns || row >= project.rows) continue;
          const inX = x >= col * CELL_SIZE - eps && x <= (col + 1) * CELL_SIZE + eps;
          const inY = y >= row * CELL_SIZE - eps && y <= (row + 1) * CELL_SIZE + eps;
          if (inX && inY && fringe.has(row * project.columns + col)) found = true;
        }
      }
      if (!found) problems.push(`contour ${index} point ${i} (${x}, ${y}) is outside every fringe cell`);
    });
  });
  return problems;
}

function frameProblems(geometry: CoastlineGeometry): string[] {
  const { width, height } = geometry;
  const sides = (x: number, y: number): string[] => {
    const out: string[] = [];
    if (x === 0) out.push('left');
    if (x === width) out.push('right');
    if (y === 0) out.push('top');
    if (y === height) out.push('bottom');
    return out;
  };
  const problems: string[] = [];
  geometry.contours.forEach((contour: CoastContour, index: number) => {
    const pts = pointsOf(contour);
    for (const [x, y] of pts) {
      if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 || x > width || y > height) {
        problems.push(`contour ${index}: (${x}, ${y}) is outside the map`);
      }
    }
    if (!contour.closed) {
      for (const [x, y] of [pts[0], pts[pts.length - 1]]) {
        if (sides(x, y).length === 0) problems.push(`contour ${index}: open end (${x}, ${y}) is off the frame`);
      }
    }
    const last = contour.closed ? pts.length : pts.length - 1;
    for (let i = 0; i < last; i++) {
      const a = sides(pts[i][0], pts[i][1]);
      const b = sides(pts[(i + 1) % pts.length][0], pts[(i + 1) % pts.length][1]);
      if (a.some((s: string) => b.includes(s))) problems.push(`contour ${index}: segment ${i} runs along the frame`);
    }
  });
  geometry.fillRings.forEach((ring: Float64Array, index: number) => {
    for (let i = 0; i + 1 < ring.length; i += 2) {
      const x = ring[i];
      const y = ring[i + 1];
      if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 || x > width || y > height) {
        problems.push(`ring ${index}: (${x}, ${y}) is outside the map`);
      }
    }
  });
  return problems;
}

describe('coastline inside and outside invariant', () => {
  it('keeps Land centres inside and non-Land centres outside the fill rings on the small fixtures', () => {
    for (const { name, project } of smallFixtures()) {
      const geometry = buildCoastline(project);
      expect(geometry.fillRings.length, name).toBeGreaterThan(0);
      expect(centresOnTheirSide(geometry, project), name).toEqual([]);
    }
  });

  it('keeps Land centres inside and non-Land centres outside the fill rings on the 64 x 64 pseudo-random pattern', () => {
    for (const { name, project } of randomFixtures()) {
      const geometry = buildCoastline(project);
      expect(geometry.contours.length, name).toBeGreaterThan(50);
      expect(centresOnTheirSide(geometry, project), name).toEqual([]);
    }
  }, 60000);
});

describe('coastline smoothness', () => {
  it('never repeats a point or turns by more than 45 degrees on the small fixtures', () => {
    for (const { name, project } of smallFixtures()) {
      expect(smoothnessProblems(buildCoastline(project)), name).toEqual([]);
    }
  });

  it('never repeats a point or turns by more than 45 degrees on the 64 x 64 pseudo-random pattern', () => {
    for (const { name, project } of randomFixtures()) {
      const geometry = buildCoastline(project);
      expect(geometry.contours.length, name).toBeGreaterThan(50);
      expect(smoothnessProblems(geometry), name).toEqual([]);
    }
  }, 60000);

  it('closes the turn between the last and the first point of a closed contour on a single island', () => {
    const project = sea(8, 8);
    land(project, 3, 3);
    const geometry = buildCoastline(project);
    expect(geometry.contours).toHaveLength(1);
    expect(geometry.contours[0].closed).toBe(true);
    expect(smoothnessProblems(geometry)).toEqual([]);
    // A bare diamond has four 90-degree turns, so a contour within 45 degrees needs at least eight points.
    expect(pointsOf(geometry.contours[0]).length).toBeGreaterThanOrEqual(8);
  });
});

describe('coastline edge confinement', () => {
  it('keeps every outline point inside or on the border of a fringe cell on the small fixtures', () => {
    for (const { name, project } of smallFixtures()) {
      expect(confinementProblems(buildCoastline(project), project), name).toEqual([]);
    }
  });

  it('keeps every outline point inside or on the border of a fringe cell on the 64 x 64 pseudo-random pattern', () => {
    for (const { name, project } of randomFixtures()) {
      expect(confinementProblems(buildCoastline(project), project), name).toEqual([]);
    }
  }, 60000);
});

describe('coastline coordinates and frame', () => {
  it('keeps every coordinate in the map, open ends on the frame and no ink along it on the small fixtures', () => {
    for (const { name, project } of smallFixtures()) {
      expect(frameProblems(buildCoastline(project)), name).toEqual([]);
    }
  });

  it('keeps every coordinate in the map, open ends on the frame and no ink along it on the pseudo-random pattern', () => {
    for (const { name, project } of randomFixtures()) {
      expect(frameProblems(buildCoastline(project)), name).toEqual([]);
    }
  }, 60000);

  it('reports the map size of each fixture on its geometry', () => {
    for (const { name, project } of smallFixtures()) {
      const geometry = buildCoastline(project);
      expect(geometry.width, name).toBe(project.width);
      expect(geometry.height, name).toBe(project.height);
    }
  });
});
