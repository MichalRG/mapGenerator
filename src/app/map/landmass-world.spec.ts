import { BiomeCode, TerrainCode } from './catalog';
import {
  validateGenerationOptions,
  type LandmassStyle,
} from './generation-options';
import {
  DECORATION_MIN_SPACING,
  generateLandmass,
  MAX_DECORATIONS,
  type GeneratedLandmass,
} from './landmass';
import { CELL_SIZE, createMapProject, MAX_MAP_DIMENSION } from './map-project';
import { MAX_SYMBOLS } from './symbols';

const seeds = [1, 42, 137, 20261116];
const styles: LandmassStyle[] = [
  'continents',
  'islands',
  'archipelago',
  'pangaea',
];
const size = { width: 1025, height: 769 };
const legacy = {
  seed: 42,
  style: 'continents',
  landAmount: 0.4,
  decorate: true,
};

function generate(input: object, dimensions = size): GeneratedLandmass {
  const checked = validateGenerationOptions(input);
  expect(checked.ok, checked.ok ? '' : checked.reason).toBe(true);
  if (!checked.ok) throw new Error(checked.reason);
  return generateLandmass(checked.options, dimensions);
}

function world(overrides: object = {}): GeneratedLandmass {
  return generate({
    ...legacy,
    generator: 'world',
    mountains: 'normal',
    mountainPasses: 'some',
    coastline: 'normal',
    ...overrides,
  });
}

function share(g: GeneratedLandmass): number {
  return (
    g.terrain.reduce((sum, code) => sum + Number(code !== TerrainCode.Sea), 0) /
    g.terrain.length
  );
}

function checkTarget(g: GeneratedLandmass, target: number): number {
  const error = share(g) - target;
  // Individual quantized spill thresholds can open an entire lake at once.
  expect(Math.abs(error)).toBeLessThanOrEqual(0.05);
  return error;
}

function checkTargetPanel(errors: number[]): void {
  expect(errors.length).toBeGreaterThan(0);
  // Fixed panel expectations must not learn a systematic offset from generated outputs.
  const meanError =
    errors.reduce((sum, error) => sum + error, 0) / errors.length;
  expect(Math.abs(meanError)).toBeLessThanOrEqual(0.01);
}

function irregularity(g: GeneratedLandmass): number {
  let edges = 0;
  for (let row = 0; row < g.rows; row++) {
    for (let col = 0; col < g.columns; col++) {
      const i = row * g.columns + col;
      const sea = g.terrain[i] === TerrainCode.Sea;
      if (col + 1 < g.columns && sea !== (g.terrain[i + 1] === TerrainCode.Sea))
        edges++;
      if (
        row + 1 < g.rows &&
        sea !== (g.terrain[i + g.columns] === TerrainCode.Sea)
      )
        edges++;
    }
  }
  return edges / Math.sqrt(share(g) * g.terrain.length);
}

function checkWater(g: GeneratedLandmass): void {
  const reachable = new Uint8Array(g.terrain.length);
  const queue: number[] = [];
  function visit(i: number): void {
    if (!reachable[i] && g.terrain[i] !== TerrainCode.Land) {
      reachable[i] = 1;
      queue.push(i);
    }
  }
  for (let col = 0; col < g.columns; col++) {
    for (const i of [col, (g.rows - 1) * g.columns + col]) {
      expect(g.terrain[i]).toBe(TerrainCode.Sea);
      visit(i);
    }
  }
  for (let row = 0; row < g.rows; row++) {
    for (const i of [row * g.columns, row * g.columns + g.columns - 1]) {
      expect(g.terrain[i]).toBe(TerrainCode.Sea);
      visit(i);
    }
  }
  for (let head = 0; head < queue.length; head++) {
    const i = queue[head],
      col = i % g.columns;
    if (col > 0) visit(i - 1);
    if (col + 1 < g.columns) visit(i + 1);
    if (i >= g.columns) visit(i - g.columns);
    if (i + g.columns < g.terrain.length) visit(i + g.columns);
  }
  let invalid = 0;
  for (let i = 0; i < g.terrain.length; i++) {
    if (
      g.terrain[i] !== TerrainCode.Land &&
      g.terrain[i] !== (reachable[i] ? TerrainCode.Sea : TerrainCode.Water)
    )
      invalid++;
  }
  expect(invalid).toBe(0);
}

function mountains(g: GeneratedLandmass): number {
  let land = 0,
    mountain = 0;
  for (let i = 0; i < g.terrain.length; i++) {
    if (g.terrain[i] === TerrainCode.Land) land++;
    if (g.biome[i] === BiomeCode.Snow || g.biome[i] === BiomeCode.Rocks)
      mountain++;
  }
  expect(land).toBeGreaterThan(0);
  return mountain / land;
}

describe('GN1 World rasters', () => {
  it('GN1 Classic remains byte compatible and both generators preserve legal partial and tiny grids', () => {
    for (const style of styles) {
      for (const seed of [1, 42]) {
        const input = { ...legacy, seed, style };
        const omitted = generate(input);
        expect(generate({ ...input, generator: 'classic' })).toEqual(omitted);
      }
    }
    for (const generator of ['classic', 'world']) {
      for (const dimensions of [
        { width: 1, height: MAX_MAP_DIMENSION },
        { width: MAX_MAP_DIMENSION, height: 1 },
        { width: CELL_SIZE * 2, height: CELL_SIZE * 5 + 1 },
        { width: CELL_SIZE * 5 + 1, height: CELL_SIZE * 2 },
        size,
      ]) {
        const g = generate({ ...legacy, generator }, dimensions);
        const project = createMapProject(dimensions);
        expect([g.columns, g.rows]).toEqual([project.columns, project.rows]);
        expect(g.terrain.length).toBe(project.terrain.length);
        expect(g.biome.length).toBe(project.biome.length);
        if (project.columns < 3 || project.rows < 3) {
          expect(g.terrain.every((t) => t === TerrainCode.Sea)).toBe(true);
          expect(g.biome.every((b) => b === BiomeCode.None)).toBe(true);
          expect(g.symbols).toEqual([]);
        }
      }
    }
  }, 120000);

  it('GN1 World coastlines retain style target and connectivity while roughness increases independently of relief', () => {
    const roughness = { smooth: 0, normal: 0, rugged: 0 };
    const targetErrors = {
      low: [] as number[],
      normal: [] as number[],
      high: [] as number[],
    };
    const coastErrors = {
      smooth: [] as number[],
      normal: [] as number[],
      rugged: [] as number[],
    };
    for (const seed of seeds) {
      const byStyle = styles.map((style) =>
        world({ seed, style, decorate: false }),
      );
      for (let a = 0; a < byStyle.length; a++) {
        checkWater(byStyle[a]);
        targetErrors.normal.push(checkTarget(byStyle[a], legacy.landAmount));
        for (let b = a + 1; b < byStyle.length; b++) {
          expect(byStyle[a].terrain).not.toEqual(byStyle[b].terrain);
        }
        const low = world({
          seed,
          style: styles[a],
          landAmount: 0.25,
          decorate: false,
        });
        const high = world({
          seed,
          style: styles[a],
          landAmount: 0.6,
          decorate: false,
        });
        expect(share(high)).toBeGreaterThan(share(low));
        targetErrors.low.push(checkTarget(low, 0.25));
        targetErrors.high.push(checkTarget(high, 0.6));
      }
      for (const coastline of ['smooth', 'normal', 'rugged'] as const) {
        const g = world({ seed, coastline, decorate: false });
        checkWater(g);
        coastErrors[coastline].push(checkTarget(g, legacy.landAmount));
        roughness[coastline] += irregularity(g);
      }
      const reference = world({
        seed,
        style: 'pangaea',
        mountains: 'none',
        mountainPasses: 'none',
      });
      for (const level of ['none', 'few', 'normal', 'many']) {
        for (const passes of ['none', 'some', 'many']) {
          expect(
            world({
              seed,
              style: 'pangaea',
              mountains: level,
              mountainPasses: passes,
            }).terrain,
          ).toEqual(reference.terrain);
        }
      }
    }
    for (const errors of Object.values(targetErrors)) checkTargetPanel(errors);
    for (const errors of Object.values(coastErrors)) checkTargetPanel(errors);
    expect(roughness.normal).toBeGreaterThan(roughness.smooth);
    expect(roughness.rugged).toBeGreaterThan(roughness.normal);
  }, 120000);

  it('generates distinct seeded mixed coastlines while keeping the land target and sea connectivity', () => {
    for (const style of styles) {
      const options = { style, coastline: 'mixed', decorate: false, rivers: 'none', settlements: 'none' };
      const mixed = world(options);
      checkTarget(mixed, legacy.landAmount);
      checkWater(mixed);
      expect(world(options).terrain).toEqual(mixed.terrain);
      for (const coastline of ['smooth', 'normal', 'rugged']) {
        expect(world({ ...options, coastline }).terrain).not.toEqual(mixed.terrain);
      }
    }
  });

  it('GN1 World mountain share responds to density preserves gentle hills and reuses decoration artwork policy', () => {
    let fewShare = 0,
      manyShare = 0,
      hills = 0;
    for (const seed of seeds) {
      const none = world({
        seed,
        style: 'pangaea',
        mountains: 'none',
        mountainPasses: 'none',
        decorate: false,
      });
      expect(mountains(none)).toBe(0);
      hills += none.biome.filter((b) => b === BiomeCode.Hills).length;
      for (const mountainPasses of ['some', 'many']) {
        expect(
          world({
            seed,
            style: 'pangaea',
            mountains: 'none',
            mountainPasses,
            decorate: false,
          }),
        ).toEqual(none);
      }
      fewShare += mountains(
        world({ seed, style: 'pangaea', mountains: 'few', decorate: false }),
      );
      manyShare += mountains(
        world({ seed, style: 'pangaea', mountains: 'many', decorate: false }),
      );
    }
    expect(hills).toBeGreaterThan(0);
    expect(fewShare).toBeGreaterThan(0);
    expect(manyShare).toBeGreaterThan(fewShare);
    const off = world({ mountains: 'many', decorate: false, settlements: 'none' });
    const classicArt = world({ mountains: 'many', settlements: 'none' });
    const blendedArt = world({ mountains: 'many', mountainStyle: 'blended', settlements: 'none' });
    expect(off.symbols).toEqual([]);
    expect(classicArt.terrain).toEqual(off.terrain);
    expect(classicArt.biome).toEqual(off.biome);
    expect(blendedArt.terrain).toEqual(classicArt.terrain);
    expect(blendedArt.biome).toEqual(classicArt.biome);
    const mapping: Readonly<Record<string, string>> = {
      mountain: 'blended-peak',
      'mountain-trio': 'blended-range',
      'mountain-range': 'blended-range',
      hill: 'foothills',
    };
    expect(classicArt.symbols.some((s) => mapping[s.kind])).toBe(true);
    expect(blendedArt.symbols).toEqual(
      classicArt.symbols.map((s) => ({
        ...s,
        kind: mapping[s.kind] ?? s.kind,
      })),
    );
    expect(classicArt.symbols.length).toBeGreaterThan(0);
    expect(classicArt.symbols.length).toBeLessThanOrEqual(
      Math.min(MAX_SYMBOLS, MAX_DECORATIONS),
    );
    for (let a = 0; a < classicArt.symbols.length; a++) {
      for (let b = a + 1; b < classicArt.symbols.length; b++) {
        const first = classicArt.symbols[a],
          second = classicArt.symbols[b];
        expect(
          (first.x - second.x) ** 2 + (first.y - second.y) ** 2,
        ).toBeGreaterThanOrEqual(DECORATION_MIN_SPACING ** 2);
      }
    }
    const landKinds: Readonly<Record<number, readonly string[]>> = {
      [BiomeCode.Snow]: ['snowy-peak', 'mountain'],
      [BiomeCode.Rocks]: ['mountain', 'mountain-trio', 'mountain-range'],
      [BiomeCode.Hills]: ['hill', 'mountain'],
      [BiomeCode.Forest]: [
        'conifer',
        'deciduous',
        'conifer-group',
        'deciduous-group',
        'dead-tree',
      ],
      [BiomeCode.Swamp]: ['dead-tree'],
      [BiomeCode.Sand]: ['desert-bush', 'oasis'],
    };
    let invalidBiome = 0;
    for (let i = 0; i < off.terrain.length; i++) {
      if (
        off.terrain[i] !== TerrainCode.Land &&
        off.biome[i] !== BiomeCode.None
      )
        invalidBiome++;
    }
    expect(invalidBiome).toBe(0);
    for (const symbol of classicArt.symbols) {
      expect(symbol.x).toBeGreaterThanOrEqual(0);
      expect(symbol.y).toBeGreaterThanOrEqual(0);
      expect(symbol.x).toBeLessThan(size.width);
      expect(symbol.y).toBeLessThan(size.height);
      const i =
        Math.floor(symbol.y / CELL_SIZE) * off.columns +
        Math.floor(symbol.x / CELL_SIZE);
      if (off.terrain[i] === TerrainCode.Land) {
        expect(landKinds[off.biome[i]] ?? []).toContain(symbol.kind);
      } else {
        expect(off.terrain[i]).toBe(TerrainCode.Sea);
        expect(['ship', 'sailing-ship', 'big-fish', 'whirlpool']).toContain(
          symbol.kind,
        );
      }
    }
  }, 120000);
});
