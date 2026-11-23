import { TerrainCode } from './catalog';
import type { LandmassStyle } from './generation-options';
import { generateLandmass, type GeneratedLandmass } from './landmass';

/** Generating full maps is slow on a loaded machine, so every generating spec gets a long timeout. */
const SLOW = 120000;

const SEEDS: readonly number[] = [1, 42, 20261116];
const SIZES: readonly { width: number; height: number }[] = [
  { width: 2048, height: 2048 },
  { width: 1024, height: 768 },
];
const MIN_COMPONENT_CELLS = 16;
const SHARE_TOLERANCE = 0.05;

const cache = new Map<string, GeneratedLandmass>();

/** Memoized generation (decorations are off: they never change the rasters). Never write to the result. */
function generate(
  seed: number,
  style: LandmassStyle,
  landAmount: number,
  width: number,
  height: number,
): GeneratedLandmass {
  const key = `${seed}|${style}|${landAmount}|${width}x${height}`;
  let hit = cache.get(key);
  if (!hit) {
    hit = generateLandmass({ seed, style, landAmount, decorate: false }, { width, height });
    cache.set(key, hit);
  }
  return hit;
}

/** Marks every non-Land cell that is 4-connected to the outermost ring through non-Land cells. */
function reachFromRing(g: GeneratedLandmass): Uint8Array {
  const { columns, rows, terrain } = g;
  const reached = new Uint8Array(columns * rows);
  const queue = new Int32Array(columns * rows);
  let head = 0;
  let tail = 0;
  const push = (index: number): void => {
    if (terrain[index] !== TerrainCode.Land && reached[index] === 0) {
      reached[index] = 1;
      queue[tail++] = index;
    }
  };
  for (let c = 0; c < columns; c++) {
    push(c);
    push((rows - 1) * columns + c);
  }
  for (let r = 0; r < rows; r++) {
    push(r * columns);
    push(r * columns + columns - 1);
  }
  while (head < tail) {
    const i = queue[head++];
    const col = i % columns;
    const row = (i - col) / columns;
    if (col > 0) push(i - 1);
    if (col < columns - 1) push(i + 1);
    if (row > 0) push(i - columns);
    if (row < rows - 1) push(i + columns);
  }
  return reached;
}

function ringIsSea(g: GeneratedLandmass): boolean {
  const { columns, rows, terrain } = g;
  for (let c = 0; c < columns; c++) {
    if (terrain[c] !== TerrainCode.Sea) return false;
    if (terrain[(rows - 1) * columns + c] !== TerrainCode.Sea) return false;
  }
  for (let r = 0; r < rows; r++) {
    if (terrain[r * columns] !== TerrainCode.Sea) return false;
    if (terrain[r * columns + columns - 1] !== TerrainCode.Sea) return false;
  }
  return true;
}

function countNonSea(g: GeneratedLandmass): number {
  let n = 0;
  for (let i = 0; i < g.terrain.length; i++) {
    if (g.terrain[i] !== TerrainCode.Sea) n++;
  }
  return n;
}

/** Sizes of the 4-connected groups of non-Sea cells that have at least 16 cells. */
function componentSizes(g: GeneratedLandmass): number[] {
  const { columns, rows, terrain } = g;
  const visited = new Uint8Array(columns * rows);
  const queue = new Int32Array(columns * rows);
  const sizes: number[] = [];
  for (let start = 0; start < terrain.length; start++) {
    if (terrain[start] === TerrainCode.Sea || visited[start] === 1) continue;
    let head = 0;
    let tail = 0;
    visited[start] = 1;
    queue[tail++] = start;
    while (head < tail) {
      const i = queue[head++];
      const col = i % columns;
      const row = (i - col) / columns;
      const visit = (j: number): void => {
        if (terrain[j] !== TerrainCode.Sea && visited[j] === 0) {
          visited[j] = 1;
          queue[tail++] = j;
        }
      };
      if (col > 0) visit(i - 1);
      if (col < columns - 1) visit(i + 1);
      if (row > 0) visit(i - columns);
      if (row < rows - 1) visit(i + columns);
    }
    if (tail >= MIN_COMPONENT_CELLS) sizes.push(tail);
  }
  return sizes;
}

function checkRingIsSea(style: LandmassStyle): void {
  for (const { width, height } of SIZES) {
    for (const seed of SEEDS) {
      for (const landAmount of [0.4, 0.7]) {
        expect(ringIsSea(generate(seed, style, landAmount, width, height))).toBe(true);
      }
    }
  }
}

function checkSeaAndWater(style: LandmassStyle): void {
  for (const { width, height } of SIZES) {
    for (const seed of SEEDS) {
      const g = generate(seed, style, 0.4, width, height);
      const { columns, rows, terrain } = g;
      const reached = reachFromRing(g);
      let seaMismatches = 0;
      let waterTouchingSea = 0;
      for (let i = 0; i < terrain.length; i++) {
        // Sea is exactly the non-Land cells reachable from the ring.
        if (reached[i] !== (terrain[i] === TerrainCode.Sea ? 1 : 0)) seaMismatches++;
        if (terrain[i] !== TerrainCode.Water) continue;
        const col = i % columns;
        const row = (i - col) / columns;
        if (col > 0 && terrain[i - 1] === TerrainCode.Sea) waterTouchingSea++;
        if (col < columns - 1 && terrain[i + 1] === TerrainCode.Sea) waterTouchingSea++;
        if (row > 0 && terrain[i - columns] === TerrainCode.Sea) waterTouchingSea++;
        if (row < rows - 1 && terrain[i + columns] === TerrainCode.Sea) waterTouchingSea++;
      }
      expect(seaMismatches).toBe(0);
      expect(waterTouchingSea).toBe(0);
    }
  }
}

function checkLandShare(style: LandmassStyle, landAmount: number): void {
  for (const { width, height } of SIZES) {
    for (const seed of SEEDS) {
      const g = generate(seed, style, landAmount, width, height);
      const share = countNonSea(g) / (g.columns * g.rows);
      expect(Math.abs(share - landAmount)).toBeLessThanOrEqual(SHARE_TOLERANCE);
    }
  }
}

function checkComponentOrder(width: number, height: number): void {
  for (const seed of SEEDS) {
    const continents = componentSizes(generate(seed, 'continents', 0.4, width, height)).length;
    const islands = componentSizes(generate(seed, 'islands', 0.4, width, height)).length;
    const archipelago = componentSizes(generate(seed, 'archipelago', 0.4, width, height)).length;
    expect(continents).toBeGreaterThanOrEqual(1);
    expect(continents).toBeLessThan(islands);
    expect(islands).toBeLessThan(archipelago);
  }
}

describe('landmass sea border', () => {
  it('keeps the outermost ring Sea for continents', () => {
    checkRingIsSea('continents');
  }, SLOW);

  it('keeps the outermost ring Sea for islands', () => {
    checkRingIsSea('islands');
  }, SLOW);

  it('keeps the outermost ring Sea for archipelago', () => {
    checkRingIsSea('archipelago');
  }, SLOW);

  it('keeps the outermost ring Sea for pangaea', () => {
    checkRingIsSea('pangaea');
  }, SLOW);
});

describe('landmass Sea and Water', () => {
  it('makes Sea exactly the non-Land cells connected to the ring, and Water never touches Sea, for continents', () => {
    checkSeaAndWater('continents');
  }, SLOW);

  it('makes Sea exactly the non-Land cells connected to the ring, and Water never touches Sea, for islands', () => {
    checkSeaAndWater('islands');
  }, SLOW);

  it('makes Sea exactly the non-Land cells connected to the ring, and Water never touches Sea, for archipelago', () => {
    checkSeaAndWater('archipelago');
  }, SLOW);

  it('makes Sea exactly the non-Land cells connected to the ring, and Water never touches Sea, for pangaea', () => {
    checkSeaAndWater('pangaea');
  }, SLOW);
});

describe('landmass land amount', () => {
  it('keeps the non-Sea share of continents within 0.05 of 0.1', () => {
    for (const seed of [1, 42]) {
      const g = generate(seed, 'continents', 0.1, 1024, 768);
      const share = countNonSea(g) / (g.columns * g.rows);
      expect(Math.abs(share - 0.1)).toBeLessThanOrEqual(SHARE_TOLERANCE);
    }
  }, SLOW);

  it('keeps the non-Sea share of continents within 0.05 of 0.4', () => {
    checkLandShare('continents', 0.4);
  }, SLOW);

  it('keeps the non-Sea share of continents within 0.05 of 0.7', () => {
    checkLandShare('continents', 0.7);
  }, SLOW);

  it('keeps the non-Sea share of islands within 0.05 of 0.1', () => {
    checkLandShare('islands', 0.1);
  }, SLOW);

  it('keeps the non-Sea share of islands within 0.05 of 0.4', () => {
    checkLandShare('islands', 0.4);
  }, SLOW);

  it('keeps the non-Sea share of islands within 0.05 of 0.7', () => {
    checkLandShare('islands', 0.7);
  }, SLOW);

  it('keeps the non-Sea share of archipelago within 0.05 of 0.1', () => {
    checkLandShare('archipelago', 0.1);
  }, SLOW);

  it('keeps the non-Sea share of archipelago within 0.05 of 0.4', () => {
    checkLandShare('archipelago', 0.4);
  }, SLOW);

  it('keeps the non-Sea share of archipelago within 0.05 of 0.7', () => {
    checkLandShare('archipelago', 0.7);
  }, SLOW);

  it('keeps the non-Sea share of pangaea within 0.05 of 0.1', () => {
    checkLandShare('pangaea', 0.1);
  }, SLOW);

  it('keeps the non-Sea share of pangaea within 0.05 of 0.4', () => {
    checkLandShare('pangaea', 0.4);
  }, SLOW);

  it('keeps the non-Sea share of pangaea within 0.05 of 0.7', () => {
    checkLandShare('pangaea', 0.7);
  }, SLOW);
});

describe('landmass style shape', () => {
  it('puts at least 80 percent of the non-Sea cells of pangaea into its largest component', () => {
    for (const { width, height } of SIZES) {
      for (const seed of SEEDS) {
        const g = generate(seed, 'pangaea', 0.4, width, height);
        const sizes = componentSizes(g);
        expect(sizes.length).toBeGreaterThanOrEqual(1);
        const largest = Math.max(...sizes);
        expect(largest).toBeGreaterThanOrEqual(0.8 * countNonSea(g));
      }
    }
  }, SLOW);

  it('has strictly more components for islands than continents and more for archipelago than islands at 2048 x 2048', () => {
    checkComponentOrder(2048, 2048);
  }, SLOW);

  it('has strictly more components for islands than continents and more for archipelago than islands at 1024 x 768', () => {
    checkComponentOrder(1024, 768);
  }, SLOW);
});
