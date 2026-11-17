import { BiomeCode, TerrainCode } from './catalog';
import { buildCoastline, type CoastContour, type CoastlineGeometry } from './coastline';
import { CELL_SIZE, createMapProject, type MapProject } from './map-project';

// ---- fixture helpers (this spec file is self-contained on purpose) ----------------------------

/** A project of columns x rows cells (a multiple of the cell size in map units), all Sea. */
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

function allLand(columns: number, rows: number): MapProject {
  const project = sea(columns, rows);
  project.terrain.fill(TerrainCode.Land);
  project.biome.fill(BiomeCode.Grass);
  return project;
}

function isLandAt(project: MapProject, col: number, row: number): boolean {
  return project.terrain[row * project.columns + col] === TerrainCode.Land;
}

/** Even-odd point-in-polygon over every ring together (the spec's own helper, not the module's). */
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

function centre(col: number, row: number): [number, number] {
  return [(col + 0.5) * CELL_SIZE, (row + 0.5) * CELL_SIZE];
}

function insideLand(geometry: CoastlineGeometry, x: number, y: number): boolean {
  return insideRings(geometry.fillRings, x, y);
}

/** Every Land cell centre is inside and every non-Land cell centre outside (cells whose centre is cropped are skipped). */
function expectCentresOnTheirSide(geometry: CoastlineGeometry, project: MapProject): void {
  const wrong: string[] = [];
  for (let row = 0; row < project.rows; row++) {
    for (let col = 0; col < project.columns; col++) {
      const [x, y] = centre(col, row);
      if (x > project.width || y > project.height) continue;
      if (insideLand(geometry, x, y) !== isLandAt(project, col, row)) wrong.push(`${col},${row}`);
    }
  }
  expect(wrong).toEqual([]);
}

function pointsOf(contour: CoastContour): [number, number][] {
  const out: [number, number][] = [];
  const p = contour.points;
  for (let i = 0; i + 1 < p.length; i += 2) out.push([p[i], p[i + 1]]);
  return out;
}

function endsOf(contour: CoastContour): [[number, number], [number, number]] {
  const pts = pointsOf(contour);
  return [pts[0], pts[pts.length - 1]];
}

function closedCount(geometry: CoastlineGeometry): number {
  return geometry.contours.filter((c: CoastContour) => c.closed).length;
}

function expectEmpty(geometry: CoastlineGeometry): void {
  expect(geometry.contours).toHaveLength(0);
  expect(geometry.fillRings).toHaveLength(0);
  expect(geometry.fringe).toHaveLength(0);
}

function sidesOf(x: number, y: number, width: number, height: number): string[] {
  const sides: string[] = [];
  if (x === 0) sides.push('left');
  if (x === width) sides.push('right');
  if (y === 0) sides.push('top');
  if (y === height) sides.push('bottom');
  return sides;
}

function expectNoInkAlongFrame(geometry: CoastlineGeometry): void {
  for (const contour of geometry.contours) {
    const pts = pointsOf(contour);
    const last = contour.closed ? pts.length : pts.length - 1;
    for (let i = 0; i < last; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      const shared = sidesOf(a[0], a[1], geometry.width, geometry.height).filter((s: string) =>
        sidesOf(b[0], b[1], geometry.width, geometry.height).includes(s),
      );
      expect(shared, `segment ${i} runs along the frame`).toEqual([]);
    }
  }
}

function expectCoordinatesInside(geometry: CoastlineGeometry): void {
  const bad: string[] = [];
  const check = (values: ArrayLike<number>, what: string): void => {
    for (let i = 0; i + 1 < values.length; i += 2) {
      const x = values[i];
      const y = values[i + 1];
      if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 || x > geometry.width || y > geometry.height) {
        bad.push(`${what} (${x}, ${y})`);
      }
    }
  };
  geometry.contours.forEach((c: CoastContour, i: number) => check(c.points, `contour ${i}`));
  geometry.fillRings.forEach((r: Float64Array, i: number) => check(r, `ring ${i}`));
  expect(bad).toEqual([]);
}

function expectOpenContoursEndOnFrame(geometry: CoastlineGeometry): void {
  geometry.contours.forEach((c: CoastContour, i: number) => {
    if (c.closed) return;
    for (const [x, y] of endsOf(c)) {
      expect(
        sidesOf(x, y, geometry.width, geometry.height).length,
        `open contour ${i} has an end off the frame at (${x}, ${y})`,
      ).toBeGreaterThan(0);
    }
  });
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function cellHash(col: number, row: number): number {
  let h = Math.imul(col + 1, 0x9e3779b1) ^ Math.imul(row + 7, 0x85ebca6b);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return h >>> 0;
}

/** A fixed pseudo-random pattern of Land, Water, Sea and an unknown code. */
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

// ---- tests -------------------------------------------------------------------------------------

describe('buildCoastline with nothing to outline', () => {
  it('gives no geometry for the default all-Sea 2048 x 2048 project', () => {
    expectEmpty(buildCoastline(createMapProject()));
  });

  it('gives no geometry for an all-Water project', () => {
    const project = sea(8, 8);
    project.terrain.fill(TerrainCode.Water);
    expectEmpty(buildCoastline(project));
  });

  it('gives no geometry for an all-Land project, so the frame is never outlined', () => {
    expectEmpty(buildCoastline(allLand(8, 8)));
  });

  it('gives no geometry for Sea and Water cells in a checker pattern', () => {
    const project = sea(12, 12);
    for (let row = 0; row < 12; row++) {
      for (let col = 0; col < 12; col++) if ((col + row) % 2 === 0) put(project, col, row, TerrainCode.Water);
    }
    expectEmpty(buildCoastline(project));
  });

  it('gives no geometry for Sea and Water cells in a pseudo-random pattern', () => {
    const project = sea(32, 32);
    for (let row = 0; row < 32; row++) {
      for (let col = 0; col < 32; col++) {
        if (cellHash(col, row) % 3 === 0) put(project, col, row, TerrainCode.Water);
      }
    }
    expectEmpty(buildCoastline(project));
  });

  it('gives no geometry when every cell has the same unknown terrain code', () => {
    const project = sea(8, 8);
    project.terrain.fill(3);
    expectEmpty(buildCoastline(project));
    project.terrain.fill(255);
    expectEmpty(buildCoastline(project));
  });

  it('gives no geometry for a 1 x 1 map whose single cell is Land', () => {
    const project = createMapProject({ width: 4, height: 4 });
    land(project, 0, 0);
    expectEmpty(buildCoastline(project));
  });

  it('does not throw and gives no geometry when the terrain length differs from columns * rows', () => {
    const project = sea(8, 8);
    land(project, 3, 3);
    const short = { ...project, terrain: new Uint8Array(project.terrain.length - 1) };
    const long = { ...project, terrain: new Uint8Array(project.terrain.length + 5) };
    expect(() => buildCoastline(short)).not.toThrow();
    expectEmpty(buildCoastline(short));
    expect(() => buildCoastline(long)).not.toThrow();
    expectEmpty(buildCoastline(long));
  });
});

describe('buildCoastline Land mask', () => {
  it('counts the unknown terrain codes 3 and 255 as non-Land', () => {
    const reference = sea(8, 8);
    land(reference, 3, 3);
    const unknown = sea(8, 8);
    unknown.terrain.fill(3);
    put(unknown, 0, 0, 255);
    put(unknown, 7, 7, 255);
    land(unknown, 3, 3);
    const a = buildCoastline(reference);
    const b = buildCoastline(unknown);
    expect(b.contours).toEqual(a.contours);
    expect(b.fillRings).toEqual(a.fillRings);
  });

  it('gives the same outline contours and fill rings when only the biome raster differs', () => {
    const plain = pseudoRandom(16, 16);
    const other = pseudoRandom(16, 16);
    for (let i = 0; i < other.biome.length; i++) other.biome[i] = (i * 5 + 3) % 8;
    expect(sameBytes(plain.terrain, other.terrain)).toBe(true);
    const a = buildCoastline(plain);
    const b = buildCoastline(other);
    expect(b.contours).toEqual(a.contours);
    expect(b.fillRings).toEqual(a.fillRings);
  });
});

describe('buildCoastline single island and lake', () => {
  function island(): MapProject {
    const project = sea(8, 8);
    land(project, 3, 3);
    return project;
  }

  it('reports the project width and height on its geometry', () => {
    const geometry = buildCoastline(island());
    expect(geometry.width).toBe(32);
    expect(geometry.height).toBe(32);
  });

  it('gives exactly one closed outline contour for a single Land cell', () => {
    const geometry = buildCoastline(island());
    expect(geometry.contours).toHaveLength(1);
    expect(geometry.contours[0].closed).toBe(true);
  });

  it('gives each contour an even number of coordinates for at least three points', () => {
    const geometry = buildCoastline(island());
    for (const contour of geometry.contours) {
      expect(contour.points.length % 2).toBe(0);
      expect(contour.points.length).toBeGreaterThanOrEqual(6);
    }
  });

  it('puts the Land cell centre inside the fill rings and its eight neighbour centres outside', () => {
    const geometry = buildCoastline(island());
    expect(geometry.fillRings.length).toBeGreaterThan(0);
    expect(insideLand(geometry, 14, 14)).toBe(true);
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const [x, y] = centre(3 + dx, 3 + dy);
        expect(insideLand(geometry, x, y), `neighbour ${dx},${dy}`).toBe(false);
      }
    }
  });

  it('gives exactly one closed outline contour for a Water lake in an all-Land map', () => {
    const project = allLand(8, 8);
    put(project, 3, 3, TerrainCode.Water);
    const geometry = buildCoastline(project);
    expect(geometry.contours).toHaveLength(1);
    expect(geometry.contours[0].closed).toBe(true);
  });

  it('keeps the lake centre outside the land region and every other centre inside', () => {
    const project = allLand(8, 8);
    put(project, 3, 3, TerrainCode.Water);
    const geometry = buildCoastline(project);
    expect(insideLand(geometry, 14, 14)).toBe(false);
    expectCentresOnTheirSide(geometry, project);
  });

  it('treats a Sea cell inside Land the same as a Water cell', () => {
    const water = allLand(8, 8);
    put(water, 3, 3, TerrainCode.Water);
    const seaHole = allLand(8, 8);
    put(seaHole, 3, 3, TerrainCode.Sea);
    const a = buildCoastline(water);
    const b = buildCoastline(seaHole);
    expect(b.contours).toHaveLength(1);
    expect(b.contours[0].closed).toBe(true);
    expect(insideLand(b, 14, 14)).toBe(false);
    expect(b.contours).toEqual(a.contours);
    expect(b.fillRings).toEqual(a.fillRings);
  });
});

describe('buildCoastline 8-connected saddles', () => {
  it('gives exactly one closed outline contour for Land at (3,3) and (4,4) only', () => {
    const project = sea(8, 8);
    land(project, 3, 3);
    land(project, 4, 4);
    const geometry = buildCoastline(project);
    expect(geometry.contours).toHaveLength(1);
    expect(geometry.contours[0].closed).toBe(true);
  });

  it('joins the main-diagonal Land cells with a land bridge through the shared corner (16,16)', () => {
    const project = sea(8, 8);
    land(project, 3, 3);
    land(project, 4, 4);
    const geometry = buildCoastline(project);
    expect(insideLand(geometry, 14, 14)).toBe(true);
    expect(insideLand(geometry, 18, 18)).toBe(true);
    expect(insideLand(geometry, 16, 16)).toBe(true);
  });

  it('keeps the centres of (4,3) and (3,4) outside the main-diagonal land region', () => {
    const project = sea(8, 8);
    land(project, 3, 3);
    land(project, 4, 4);
    const geometry = buildCoastline(project);
    expect(insideLand(geometry, 18, 14)).toBe(false);
    expect(insideLand(geometry, 14, 18)).toBe(false);
    expectCentresOnTheirSide(geometry, project);
  });

  it('gives exactly one closed outline contour for Land at (4,3) and (3,4) only', () => {
    const project = sea(8, 8);
    land(project, 4, 3);
    land(project, 3, 4);
    const geometry = buildCoastline(project);
    expect(geometry.contours).toHaveLength(1);
    expect(geometry.contours[0].closed).toBe(true);
  });

  it('joins the anti-diagonal Land cells through (16,16) and keeps (3,3) and (4,4) outside', () => {
    const project = sea(8, 8);
    land(project, 4, 3);
    land(project, 3, 4);
    const geometry = buildCoastline(project);
    expect(insideLand(geometry, 18, 14)).toBe(true);
    expect(insideLand(geometry, 14, 18)).toBe(true);
    expect(insideLand(geometry, 16, 16)).toBe(true);
    expect(insideLand(geometry, 14, 14)).toBe(false);
    expect(insideLand(geometry, 18, 18)).toBe(false);
    expectCentresOnTheirSide(geometry, project);
  });

  it('keeps a thin diagonal strip of five Land cells as one closed contour', () => {
    const project = sea(8, 8);
    for (let i = 1; i <= 5; i++) land(project, i, i);
    const geometry = buildCoastline(project);
    expect(geometry.contours).toHaveLength(1);
    expect(geometry.contours[0].closed).toBe(true);
    expectCentresOnTheirSide(geometry, project);
  });
});

describe('buildCoastline at the frame', () => {
  it('gives one open contour with both ends on x = 0 for Land only at (0,3)', () => {
    const project = sea(8, 8);
    land(project, 0, 3);
    const geometry = buildCoastline(project);
    expect(geometry.contours).toHaveLength(1);
    const contour = geometry.contours[0];
    expect(contour.closed).toBe(false);
    const [a, b] = endsOf(contour);
    expect(a[0]).toBe(0);
    expect(b[0]).toBe(0);
    expect(a[1]).toBeGreaterThan(0);
    expect(a[1]).toBeLessThan(32);
    expect(b[1]).toBeGreaterThan(0);
    expect(b[1]).toBeLessThan(32);
  });

  it('draws no ink along the frame for Land only at (0,3)', () => {
    const project = sea(8, 8);
    land(project, 0, 3);
    expectNoInkAlongFrame(buildCoastline(project));
  });

  it('puts the edge Land centre (2,14) inside and (6,14) outside', () => {
    const project = sea(8, 8);
    land(project, 0, 3);
    const geometry = buildCoastline(project);
    expect(insideLand(geometry, 2, 14)).toBe(true);
    expect(insideLand(geometry, 6, 14)).toBe(false);
    expectCentresOnTheirSide(geometry, project);
  });

  it('gives one open contour from x = 0 to y = 0 for Land only at the corner cell (0,0)', () => {
    const project = sea(8, 8);
    land(project, 0, 0);
    const geometry = buildCoastline(project);
    expect(geometry.contours).toHaveLength(1);
    expect(geometry.contours[0].closed).toBe(false);
    const [a, b] = endsOf(geometry.contours[0]);
    expect((a[0] === 0 && b[1] === 0) || (b[0] === 0 && a[1] === 0)).toBe(true);
    expectNoInkAlongFrame(geometry);
  });

  it('puts the corner Land centre (2,2) inside and (1,0), (0,1), (1,1) centres outside', () => {
    const project = sea(8, 8);
    land(project, 0, 0);
    const geometry = buildCoastline(project);
    expect(insideLand(geometry, 2, 2)).toBe(true);
    for (const [col, row] of [[1, 0], [0, 1], [1, 1]]) {
      const [x, y] = centre(col, row);
      expect(insideLand(geometry, x, y), `cell ${col},${row}`).toBe(false);
    }
  });

  it('gives two open contours for a full-width Land band in rows 3 and 4', () => {
    const project = sea(8, 8);
    for (let col = 0; col < 8; col++) {
      land(project, col, 3);
      land(project, col, 4);
    }
    const geometry = buildCoastline(project);
    expect(geometry.contours).toHaveLength(2);
    for (const contour of geometry.contours) {
      expect(contour.closed).toBe(false);
      const [a, b] = endsOf(contour);
      expect([a[0], b[0]].sort((p: number, q: number) => p - q)).toEqual([0, 32]);
    }
    expectNoInkAlongFrame(geometry);
  });

  it('keeps every centre of the band map on its side of the land region', () => {
    const project = sea(8, 8);
    for (let col = 0; col < 8; col++) {
      land(project, col, 3);
      land(project, col, 4);
    }
    expectCentresOnTheirSide(buildCoastline(project), project);
  });

  it('gives only closed contours when the Land does not reach the frame', () => {
    const project = sea(8, 8);
    land(project, 3, 3);
    land(project, 4, 3);
    land(project, 4, 5);
    const geometry = buildCoastline(project);
    expect(geometry.contours.length).toBeGreaterThan(0);
    expect(closedCount(geometry)).toBe(geometry.contours.length);
  });

  it('ends every open contour of Land touching two frame sides on the frame', () => {
    const project = sea(8, 8);
    land(project, 7, 0);
    land(project, 7, 7);
    land(project, 0, 7);
    land(project, 3, 7);
    const geometry = buildCoastline(project);
    expect(geometry.contours.length).toBeGreaterThanOrEqual(4);
    expectOpenContoursEndOnFrame(geometry);
    expectNoInkAlongFrame(geometry);
    expectCentresOnTheirSide(geometry, project);
  });
});

describe('buildCoastline checkerboard', () => {
  function checkerboard16(): MapProject {
    const project = sea(16, 16);
    for (let row = 0; row < 16; row++) {
      for (let col = 0; col < 16; col++) if ((col + row) % 2 === 0) land(project, col, row);
    }
    return project;
  }

  it('gives 128 outline contours, 98 closed and 30 open, for a 16 x 16 checkerboard', () => {
    const geometry = buildCoastline(checkerboard16());
    expect(geometry.contours).toHaveLength(128);
    expect(closedCount(geometry)).toBe(98);
    expect(geometry.contours.length - closedCount(geometry)).toBe(30);
  });

  it('keeps every checkerboard Land centre inside and every non-Land centre outside', () => {
    const project = checkerboard16();
    expectCentresOnTheirSide(buildCoastline(project), project);
  });

  it('ends the 30 open checkerboard contours on the frame without ink along it', () => {
    const geometry = buildCoastline(checkerboard16());
    expectOpenContoursEndOnFrame(geometry);
    expectNoInkAlongFrame(geometry);
  });
});

describe('buildCoastline coordinates', () => {
  it('keeps every contour and ring coordinate finite and inside the map on a pseudo-random map', () => {
    const geometry = buildCoastline(pseudoRandom(24, 16));
    expect(geometry.contours.length).toBeGreaterThan(0);
    expect(geometry.fillRings.length).toBeGreaterThan(0);
    expectCoordinatesInside(geometry);
    expectOpenContoursEndOnFrame(geometry);
  });

  it('keeps open contours to the places where Land or a hole meets the frame', () => {
    const project = sea(8, 8);
    land(project, 2, 2);
    land(project, 5, 4);
    const geometry = buildCoastline(project);
    expect(geometry.contours.filter((c: CoastContour) => !c.closed)).toHaveLength(0);
    expectCoordinatesInside(geometry);
  });
});

describe('buildCoastline determinism and purity', () => {
  it('gives deeply equal geometry for equal rasters', () => {
    const a = buildCoastline(pseudoRandom(16, 16));
    const b = buildCoastline(pseudoRandom(16, 16));
    expect(b).toEqual(a);
  });

  it('gives the same geometry when another project is processed between two calls', () => {
    const project = pseudoRandom(16, 16);
    const first = buildCoastline(project);
    buildCoastline(allLand(8, 8));
    buildCoastline(pseudoRandom(20, 12));
    const second = buildCoastline(project);
    expect(second).toEqual(first);
  });

  it('leaves the terrain and biome bytes of the project unchanged', () => {
    const project = pseudoRandom(16, 16);
    const terrain = project.terrain.slice();
    const biome = project.biome.slice();
    buildCoastline(project);
    expect(sameBytes(project.terrain, terrain)).toBe(true);
    expect(sameBytes(project.biome, biome)).toBe(true);
  });

  it('gives fresh arrays so a later call is unaffected by writes to an earlier result', () => {
    const project = pseudoRandom(12, 12);
    const first = buildCoastline(project);
    const snapshot = Array.from(first.contours[0].points);
    first.contours[0].points.fill(-1);
    const second = buildCoastline(project);
    expect(Array.from(second.contours[0].points)).toEqual(snapshot);
  });
});

describe('buildCoastline on maps that are not a multiple of the cell size', () => {
  function cropped(): MapProject {
    const project = createMapProject({ width: 1001, height: 603 });
    expect(project.columns).toBe(251);
    expect(project.rows).toBe(151);
    land(project, 250, 10);
    land(project, 100, 150);
    land(project, 250, 150);
    return project;
  }

  it('does not throw for Land in the cropped last column, last row and bottom-right corner', () => {
    expect(() => buildCoastline(cropped())).not.toThrow();
  });

  it('keeps every coordinate inside [0,1001] x [0,603]', () => {
    const geometry = buildCoastline(cropped());
    expect(geometry.width).toBe(1001);
    expect(geometry.height).toBe(603);
    expect(geometry.contours.length).toBeGreaterThan(0);
    expectCoordinatesInside(geometry);
  });

  it('ends the contours that reach the right or bottom frame exactly on x = 1001 or y = 603', () => {
    const geometry = buildCoastline(cropped());
    expectOpenContoursEndOnFrame(geometry);
    const ends = geometry.contours.filter((c: CoastContour) => !c.closed).flatMap((c: CoastContour) => endsOf(c));
    expect(ends.some(([x]: [number, number]) => x === 1001)).toBe(true);
    expect(ends.some(([, y]: [number, number]) => y === 603)).toBe(true);
  });

  it('keeps the uncropped last-row Land centre inside and its neighbours outside', () => {
    const geometry = buildCoastline(cropped());
    expect(insideLand(geometry, 402, 602)).toBe(true);
    expect(insideLand(geometry, 398, 602)).toBe(false);
    expect(insideLand(geometry, 406, 602)).toBe(false);
    expect(insideLand(geometry, 402, 598)).toBe(false);
  });
});

describe('buildCoastline on tiny maps', () => {
  it('gives one open contour from the top frame to the bottom frame for an 8 x 4 map with cells [Land, Sea]', () => {
    const project = createMapProject({ width: 8, height: 4 });
    expect(project.columns).toBe(2);
    expect(project.rows).toBe(1);
    land(project, 0, 0);
    const geometry = buildCoastline(project);
    expect(geometry.contours).toHaveLength(1);
    expect(geometry.contours[0].closed).toBe(false);
    const [a, b] = endsOf(geometry.contours[0]);
    expect([a[1], b[1]].sort((p: number, q: number) => p - q)).toEqual([0, 4]);
    expectCoordinatesInside(geometry);
  });

  it('keeps the Land centre inside and the Sea centre outside on the 8 x 4 map', () => {
    const project = createMapProject({ width: 8, height: 4 });
    land(project, 0, 0);
    const geometry = buildCoastline(project);
    expect(insideLand(geometry, 2, 2)).toBe(true);
    expect(insideLand(geometry, 6, 2)).toBe(false);
  });
});
