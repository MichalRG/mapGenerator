import { BiomeCode, TerrainCode } from './catalog';
import { buildCoastline, type CoastFringeCell, type CoastlineGeometry } from './coastline';
import { CELL_SIZE, createMapProject, type MapProject } from './map-project';
import { cellColor } from './raster-renderer';

// The fringe cells are the cells next to the Land/non-Land edge. Each carries its map-unit
// rectangle and the flat colour that fills the part of it on the other side of the smoothed edge.

/** The neighbour order of the rule: up, left, right, down, then the diagonals in the same reading order. */
const ORDER: readonly (readonly [number, number])[] = [
  [0, -1],
  [-1, 0],
  [1, 0],
  [0, 1],
  [-1, -1],
  [1, -1],
  [-1, 1],
  [1, 1],
];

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

function isLandCell(project: MapProject, col: number, row: number): boolean {
  return project.terrain[row * project.columns + col] === TerrainCode.Land;
}

function inMap(project: MapProject, col: number, row: number): boolean {
  return col >= 0 && row >= 0 && col < project.columns && row < project.rows;
}

function cellAt(geometry: CoastlineGeometry, col: number, row: number): CoastFringeCell | undefined {
  return geometry.fringe.find((c: CoastFringeCell) => c.col === col && c.row === row);
}

function mustFind(geometry: CoastlineGeometry, col: number, row: number): CoastFringeCell {
  const cell = cellAt(geometry, col, row);
  if (!cell) throw new Error(`cell ${col},${row} is not in the fringe`);
  return cell;
}

function rgbOf(cell: CoastFringeCell): number[] {
  return Array.from(cell.rgb);
}

function colorOf(terrain: number, biome: number = BiomeCode.None): number[] {
  return Array.from(cellColor(terrain, biome));
}

/** The spec's own oracle for which cells are fringe cells. */
function expectedFringe(project: MapProject): Set<number> {
  const out = new Set<number>();
  for (let row = 0; row < project.rows; row++) {
    for (let col = 0; col < project.columns; col++) {
      const own = isLandCell(project, col, row);
      for (const [dx, dy] of ORDER) {
        if (inMap(project, col + dx, row + dy) && isLandCell(project, col + dx, row + dy) !== own) {
          out.add(row * project.columns + col);
          break;
        }
      }
    }
  }
  return out;
}

/** The spec's own oracle for the colour of a fringe cell. */
function expectedColor(project: MapProject, col: number, row: number): number[] {
  const own = isLandCell(project, col, row);
  for (const [dx, dy] of ORDER) {
    const c = col + dx;
    const r = row + dy;
    if (!inMap(project, c, r)) continue;
    if (isLandCell(project, c, r) !== own) {
      const index = r * project.columns + c;
      return Array.from(cellColor(project.terrain[index], project.biome[index]));
    }
  }
  throw new Error('not a fringe cell');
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
      if (v < 45) land(project, col, row, (h >>> 8) % 9);
      else if (v < 55) put(project, col, row, TerrainCode.Water);
      else if (v < 58) put(project, col, row, 3);
    }
  }
  return project;
}

/** A 3 x 3 map, all Land with the centre cell Land too; callers overwrite single neighbours. */
function landBlock(): MapProject {
  const project = allLand(3, 3);
  put(project, 1, 1, TerrainCode.Land, BiomeCode.Forest);
  return project;
}

/** A 3 x 3 map, all Sea; callers write Land neighbours. */
function seaBlock(): MapProject {
  return sea(3, 3);
}

describe('coastline fringe set', () => {
  it('lists no fringe cells when every cell has the same class', () => {
    expect(buildCoastline(allLand(8, 8)).fringe).toHaveLength(0);
    expect(buildCoastline(sea(8, 8)).fringe).toHaveLength(0);
  });

  it('lists a single Land cell and its eight neighbours and nothing else', () => {
    const project = sea(8, 8);
    land(project, 3, 3);
    const geometry = buildCoastline(project);
    const found = geometry.fringe.map((c: CoastFringeCell) => `${c.col},${c.row}`).sort();
    const expected: string[] = [];
    for (let row = 2; row <= 4; row++) for (let col = 2; col <= 4; col++) expected.push(`${col},${row}`);
    expect(found).toEqual(expected.sort());
  });

  it('lists a non-Land cell that touches Land only at a corner', () => {
    const project = sea(3, 3);
    land(project, 0, 0);
    const geometry = buildCoastline(project);
    expect(cellAt(geometry, 1, 1)).toBeDefined();
    expect(cellAt(geometry, 2, 2)).toBeUndefined();
  });

  it('never lists a cell whose in-map neighbours all share its class', () => {
    const project = sea(8, 8);
    land(project, 3, 3);
    const geometry = buildCoastline(project);
    for (const [col, row] of [[0, 0], [7, 7], [0, 7], [7, 0], [3, 0], [0, 3], [6, 6], [1, 1]]) {
      expect(cellAt(geometry, col, row), `cell ${col},${row}`).toBeUndefined();
    }
  });

  it('does not treat the map frame as an opposite-class neighbour', () => {
    const project = allLand(3, 3);
    put(project, 2, 2, TerrainCode.Water);
    const geometry = buildCoastline(project);
    expect(cellAt(geometry, 0, 0)).toBeUndefined();
    expect(cellAt(geometry, 1, 0)).toBeUndefined();
    expect(cellAt(geometry, 2, 0)).toBeUndefined();
    expect(cellAt(geometry, 0, 1)).toBeUndefined();
    expect(cellAt(geometry, 0, 2)).toBeUndefined();
    expect(cellAt(geometry, 2, 1)).toBeDefined();
    expect(cellAt(geometry, 1, 2)).toBeDefined();
    expect(cellAt(geometry, 1, 1)).toBeDefined();
    expect(cellAt(geometry, 2, 2)).toBeDefined();
  });

  it('does not list cells that only touch a Sea and Water boundary', () => {
    const project = sea(6, 6);
    for (let row = 0; row < 6; row++) for (let col = 3; col < 6; col++) put(project, col, row, TerrainCode.Water);
    expect(buildCoastline(project).fringe).toHaveLength(0);
  });

  it('lists exactly the cells with an opposite-class in-map neighbour on a pseudo-random map', () => {
    const project = pseudoRandom(24, 20);
    const geometry = buildCoastline(project);
    const found = new Set(geometry.fringe.map((c: CoastFringeCell) => c.row * project.columns + c.col));
    const expected = expectedFringe(project);
    expect(expected.size).toBeGreaterThan(50);
    expect(Array.from(found).sort((a: number, b: number) => a - b)).toEqual(
      Array.from(expected).sort((a: number, b: number) => a - b),
    );
  });

  it('lists each cell at most once', () => {
    const project = pseudoRandom(24, 20);
    const geometry = buildCoastline(project);
    const keys = geometry.fringe.map((c: CoastFringeCell) => c.row * project.columns + c.col);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('lists the fringe cells in the same order on every call', () => {
    const project = pseudoRandom(24, 20);
    const a = buildCoastline(project).fringe.map((c: CoastFringeCell) => `${c.col},${c.row}`);
    buildCoastline(pseudoRandom(10, 10));
    const b = buildCoastline(project).fringe.map((c: CoastFringeCell) => `${c.col},${c.row}`);
    expect(b).toEqual(a);
  });

  it('marks Land fringe cells outside and non-Land fringe cells inside', () => {
    const project = pseudoRandom(24, 20);
    const geometry = buildCoastline(project);
    for (const cell of geometry.fringe) {
      expect(cell.side, `cell ${cell.col},${cell.row}`).toBe(isLandCell(project, cell.col, cell.row) ? 'outside' : 'inside');
    }
  });
});

describe('coastline fringe colours of Land cells (painted outside the land edge)', () => {
  it('takes Water for a Land cell with Water up and Sea left', () => {
    const project = landBlock();
    put(project, 1, 0, TerrainCode.Water);
    put(project, 0, 1, TerrainCode.Sea);
    const cell = mustFind(buildCoastline(project), 1, 1);
    expect(cell.side).toBe('outside');
    expect(rgbOf(cell)).toEqual(colorOf(TerrainCode.Water));
  });

  it('takes Sea for a Land cell with Sea up and Water left', () => {
    const project = landBlock();
    put(project, 1, 0, TerrainCode.Sea);
    put(project, 0, 1, TerrainCode.Water);
    const cell = mustFind(buildCoastline(project), 1, 1);
    expect(rgbOf(cell)).toEqual(colorOf(TerrainCode.Sea));
  });

  it('takes Sea for a Land cell with Sea left and Water right', () => {
    const project = landBlock();
    put(project, 0, 1, TerrainCode.Sea);
    put(project, 2, 1, TerrainCode.Water);
    const cell = mustFind(buildCoastline(project), 1, 1);
    expect(rgbOf(cell)).toEqual(colorOf(TerrainCode.Sea));
  });

  it('takes Water for a Land cell with only Water at down-right', () => {
    const project = landBlock();
    put(project, 2, 2, TerrainCode.Water);
    const cell = mustFind(buildCoastline(project), 1, 1);
    expect(rgbOf(cell)).toEqual(colorOf(TerrainCode.Water));
  });

  it('prefers the neighbour below over every diagonal neighbour', () => {
    const project = landBlock();
    put(project, 0, 0, TerrainCode.Sea);
    put(project, 2, 0, TerrainCode.Sea);
    put(project, 1, 2, TerrainCode.Water);
    const cell = mustFind(buildCoastline(project), 1, 1);
    expect(rgbOf(cell)).toEqual(colorOf(TerrainCode.Water));
  });

  it('prefers the neighbour on the right over the one below', () => {
    const project = landBlock();
    put(project, 2, 1, TerrainCode.Water);
    put(project, 1, 2, TerrainCode.Sea);
    const cell = mustFind(buildCoastline(project), 1, 1);
    expect(rgbOf(cell)).toEqual(colorOf(TerrainCode.Water));
  });

  it('prefers up-left over up-right and down-right among the diagonals', () => {
    const project = landBlock();
    put(project, 0, 0, TerrainCode.Water);
    put(project, 2, 0, TerrainCode.Sea);
    put(project, 2, 2, TerrainCode.Sea);
    const cell = mustFind(buildCoastline(project), 1, 1);
    expect(rgbOf(cell)).toEqual(colorOf(TerrainCode.Water));
  });

  it('prefers up-right over down-left, and down-left over down-right', () => {
    const a = landBlock();
    put(a, 2, 0, TerrainCode.Water);
    put(a, 0, 2, TerrainCode.Sea);
    expect(rgbOf(mustFind(buildCoastline(a), 1, 1))).toEqual(colorOf(TerrainCode.Water));
    const b = landBlock();
    put(b, 0, 2, TerrainCode.Sea);
    put(b, 2, 2, TerrainCode.Water);
    expect(rgbOf(mustFind(buildCoastline(b), 1, 1))).toEqual(colorOf(TerrainCode.Sea));
  });

  it('uses the cellColor fallback for a non-Land neighbour with an unknown terrain code', () => {
    const project = landBlock();
    put(project, 1, 0, 3);
    const cell = mustFind(buildCoastline(project), 1, 1);
    expect(rgbOf(cell)).toEqual(colorOf(3));
  });
});

describe('coastline fringe colours of non-Land cells (painted inside the land edge)', () => {
  it('takes the Forest colour for a Sea cell with Land/Forest up and Land/Sand left', () => {
    const project = seaBlock();
    land(project, 1, 0, BiomeCode.Forest);
    land(project, 0, 1, BiomeCode.Sand);
    const cell = mustFind(buildCoastline(project), 1, 1);
    expect(cell.side).toBe('inside');
    expect(rgbOf(cell)).toEqual(colorOf(TerrainCode.Land, BiomeCode.Forest));
  });

  it('takes the Land terrain colour #c8b98a when the first Land neighbour has biome None', () => {
    const project = seaBlock();
    land(project, 1, 0, BiomeCode.None);
    land(project, 0, 1, BiomeCode.Forest);
    const cell = mustFind(buildCoastline(project), 1, 1);
    expect(rgbOf(cell)).toEqual([0xc8, 0xb9, 0x8a]);
    expect(rgbOf(cell)).toEqual(colorOf(TerrainCode.Land, BiomeCode.None));
  });

  it('falls back like cellColor when the first Land neighbour has an unknown biome code', () => {
    const project = seaBlock();
    land(project, 1, 0, 99);
    const cell = mustFind(buildCoastline(project), 1, 1);
    expect(rgbOf(cell)).toEqual(colorOf(TerrainCode.Land, 99));
    expect(rgbOf(cell)).toEqual(colorOf(TerrainCode.Land, BiomeCode.None));
  });

  it('takes the biome colour of a Land neighbour at a diagonal when no orthogonal neighbour is Land', () => {
    const project = seaBlock();
    land(project, 2, 2, BiomeCode.Snow);
    const cell = mustFind(buildCoastline(project), 1, 1);
    expect(rgbOf(cell)).toEqual(colorOf(TerrainCode.Land, BiomeCode.Snow));
  });

  it('prefers a Land neighbour below over a diagonal Land neighbour', () => {
    const project = seaBlock();
    land(project, 0, 0, BiomeCode.Snow);
    land(project, 1, 2, BiomeCode.Swamp);
    const cell = mustFind(buildCoastline(project), 1, 1);
    expect(rgbOf(cell)).toEqual(colorOf(TerrainCode.Land, BiomeCode.Swamp));
  });

  it('takes the Land colour of the first Land neighbour for a Water lake cell', () => {
    const project = allLand(3, 3);
    put(project, 1, 0, TerrainCode.Land, BiomeCode.Grass);
    put(project, 0, 1, TerrainCode.Land, BiomeCode.Sand);
    put(project, 1, 1, TerrainCode.Water);
    const cell = mustFind(buildCoastline(project), 1, 1);
    expect(cell.side).toBe('inside');
    expect(rgbOf(cell)).toEqual(colorOf(TerrainCode.Land, BiomeCode.Grass));
  });

  it('never picks a neighbour outside the map, so a corner Sea cell takes its in-map Land neighbour', () => {
    const project = sea(2, 2);
    land(project, 1, 1, BiomeCode.Hills);
    const cell = mustFind(buildCoastline(project), 0, 0);
    expect(rgbOf(cell)).toEqual(colorOf(TerrainCode.Land, BiomeCode.Hills));
  });
});

describe('coastline fringe colours against the rule on a pseudo-random map', () => {
  it('gives every fringe cell the colour of its first opposite-class in-map neighbour', () => {
    const project = pseudoRandom(24, 20);
    const geometry = buildCoastline(project);
    expect(geometry.fringe.length).toBeGreaterThan(50);
    const wrong: string[] = [];
    for (const cell of geometry.fringe) {
      if (rgbOf(cell).join() !== expectedColor(project, cell.col, cell.row).join()) wrong.push(`${cell.col},${cell.row}`);
    }
    expect(wrong).toEqual([]);
  });
});

describe('coastline fringe rectangles', () => {
  it('gives each fringe cell its own 4 x 4 map-unit rectangle on a multiple-of-4 map', () => {
    const project = pseudoRandom(24, 20);
    const geometry = buildCoastline(project);
    for (const cell of geometry.fringe) {
      expect(cell.x).toBe(cell.col * 4);
      expect(cell.y).toBe(cell.row * 4);
      expect(cell.width).toBe(4);
      expect(cell.height).toBe(4);
    }
  });

  it('clips the rectangles of the cropped last column and row of a 1001 x 603 map', () => {
    const project = createMapProject({ width: 1001, height: 603 });
    land(project, 250, 150);
    land(project, 250, 20);
    land(project, 40, 150);
    const geometry = buildCoastline(project);
    expect(geometry.fringe.length).toBeGreaterThan(0);
    for (const cell of geometry.fringe) {
      expect(cell.x, `cell ${cell.col},${cell.row}`).toBe(cell.col * 4);
      expect(cell.y).toBe(cell.row * 4);
      expect(cell.width).toBe(Math.min(4, 1001 - cell.x));
      expect(cell.height).toBe(Math.min(4, 603 - cell.y));
    }
    const corner = mustFind(geometry, 250, 150);
    expect([corner.x, corner.y, corner.width, corner.height]).toEqual([1000, 600, 1, 3]);
    const column = mustFind(geometry, 250, 20);
    expect([column.x, column.y, column.width, column.height]).toEqual([1000, 80, 1, 4]);
    const row = mustFind(geometry, 40, 150);
    expect([row.x, row.y, row.width, row.height]).toEqual([160, 600, 4, 3]);
  });

  it('keeps every fringe cell column and row inside the map', () => {
    const project = pseudoRandom(24, 20);
    for (const cell of buildCoastline(project).fringe) {
      expect(cell.col).toBeGreaterThanOrEqual(0);
      expect(cell.row).toBeGreaterThanOrEqual(0);
      expect(cell.col).toBeLessThan(project.columns);
      expect(cell.row).toBeLessThan(project.rows);
    }
  });
});
