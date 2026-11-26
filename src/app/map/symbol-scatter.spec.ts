/// <reference types="node" />
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import ts from 'typescript';
import { BiomeCode, TerrainCode } from './catalog';
import type { Point } from './coordinates';
import { createMapProject, type MapProject } from './map-project';
import { createPrng } from './prng';
import type { PlacedSymbol } from './symbols';

interface ScatterSettings {
  kind: PlacedSymbol['kind'];
  asset?: string;
  scale: number;
  size: boolean;
  rotation: boolean;
  mirror: boolean;
  variant: boolean;
  radius: number;
  density: number;
  onlyOnLand: boolean;
}
interface ScatterStroke {
  sampleTo(point: Point): PlacedSymbol[];
  readonly atLimit: boolean;
}
type ScatterConstructor = new (
  grid: MapProject,
  existing: readonly PlacedSymbol[],
  settings: ScatterSettings,
  next: () => number,
) => ScatterStroke;

// As in symbol-placement.spec.ts, keep absent planned modules from hiding assertion-level RED.
function scatterApi(): ScatterConstructor {
  const filename = resolve('src/app/map/symbol-scatter.ts');
  expect(
    existsSync(filename),
    'P1 provides the planned SymbolScatterStroke API',
  ).toBe(true);
  const cache = new Map<string, { exports: Record<string, unknown> }>();
  const load = (file: string): Record<string, unknown> => {
    const known = cache.get(file);
    if (known) return known.exports;
    const module = { exports: {} };
    cache.set(file, module);
    const require = (id: string): unknown =>
      id.startsWith('.')
        ? load(resolve(dirname(file), id + (id.endsWith('.ts') ? '' : '.ts')))
        : createRequire(file)(id);
    const compiled = ts.transpileModule(readFileSync(file, 'utf8'), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
      fileName: file,
    });
    expect(compiled.diagnostics ?? []).toEqual([]);
    new Function('require', 'module', 'exports', compiled.outputText)(
      require,
      module,
      module.exports,
    );
    return module.exports;
  };
  const api = load(filename)['SymbolScatterStroke'];
  expect(typeof api, 'P1 exports its constructible sampler').toBe('function');
  return api as ScatterConstructor;
}

function land(width = 512, height = 512): MapProject {
  const map = createMapProject({ width, height });
  map.terrain.fill(TerrainCode.Land);
  map.biome.fill(BiomeCode.Grass);
  return map;
}

function settings(overrides: Partial<ScatterSettings> = {}): ScatterSettings {
  return {
    kind: 'conifer',
    scale: 0.25,
    size: false,
    rotation: false,
    mirror: false,
    variant: false,
    radius: 32,
    density: 4,
    onlyOnLand: true,
    ...overrides,
  };
}

function boundedNext(draw: () => number, config: ScatterSettings) {
  const target = Math.ceil(
    (config.density * Math.PI * config.radius ** 2) / 4096,
  );
  const budget = Math.min(8 * target, 4096) * 8;
  let calls = 0;
  return vi.fn(() => {
    if (++calls > budget)
      throw new Error('P1 exhausted the bounded rejection draw budget');
    return draw();
  });
}

describe('P1 pure scatter acceptance', () => {
  it('P1 density reaches its area target and rejection work stays bounded', () => {
    const Stroke = scatterApi();
    const counts: number[] = [];
    for (const density of [1, 4, 16]) {
      const config = settings({ radius: 64, density });
      const target = Math.ceil((density * Math.PI * config.radius ** 2) / 4096);
      const next = boundedNext(createPrng(7123).next, config);
      const result = new Stroke(land(), [], config, next).sampleTo({
        x: 256,
        y: 256,
      });
      expect(result).toHaveLength(target);
      for (const symbol of result)
        expect(Math.hypot(symbol.x - 256, symbol.y - 256)).toBeLessThanOrEqual(
          config.radius,
        );
      counts.push(result.length);
      const attempts = Math.min(8 * target, 4096);
      const water = createMapProject({ width: 512, height: 512 });
      const rejectNext = boundedNext(createPrng(7123).next, config);
      expect(
        new Stroke(water, [], config, rejectNext).sampleTo({ x: 256, y: 256 }),
      ).toEqual([]);
      expect(rejectNext.mock.calls.length).toBeLessThanOrEqual(attempts * 8);
      const crowdedNext = boundedNext(() => 0.5, config);
      const probeConfig = settings({ ...config, density: 1 });
      const probe = new Stroke(
        land(),
        [],
        probeConfig,
        boundedNext(() => 0.5, probeConfig),
      ).sampleTo({ x: 256, y: 256 })[0];
      expect(probe).toBeDefined();
      expect(
        new Stroke(land(), [probe], config, crowdedNext).sampleTo({
          x: 256,
          y: 256,
        }),
      ).toEqual([]);
      expect(crowdedNext.mock.calls.length).toBeLessThanOrEqual(attempts * 8);
    }
    expect(counts[1]).toBeGreaterThan(counts[0]);
    expect(counts[2]).toBeGreaterThan(counts[1]);
  });

  it('P1 spacing accepts equality across kinds and icons using final varied scales', () => {
    const Stroke = scatterApi();
    for (const randomise of [false, true]) {
      const config = settings({
        scale: 1,
        radius: 4,
        density: 1,
        size: randomise,
        rotation: randomise,
        mirror: randomise,
        variant: false,
      });
      const anchor = { x: 256, y: 256 };
      const candidate = new Stroke(
        land(),
        [],
        config,
        boundedNext(() => 0, config),
      ).sampleTo(anchor)[0];
      expect(candidate).toBeDefined();
      const neighborScale = 2;
      const spacing = 8 * (candidate.scale + neighborScale);
      for (const custom of [false, true]) {
        const neighbor: PlacedSymbol = {
          kind: custom ? 'custom' : 'tower',
          ...(custom ? { asset: 'icon-neighbor' } : {}),
          x: candidate.x + spacing,
          y: candidate.y,
          scale: neighborScale,
        };
        const original = { ...neighbor };
        expect(
          new Stroke(
            land(),
            [neighbor],
            config,
            boundedNext(() => 0, config),
          ).sampleTo(anchor),
        ).toEqual([candidate]);
        const tooClose = { ...neighbor, x: neighbor.x - 0.001 };
        expect(
          new Stroke(
            land(),
            [tooClose],
            config,
            boundedNext(() => 0, config),
          ).sampleTo(anchor),
        ).toEqual([]);
        expect(neighbor).toEqual(original);
      }
    }
    for (const scale of [2, 2.125]) {
      const config = settings({ scale, radius: 32, density: 1 });
      const stroke = new Stroke(
        land(),
        [],
        config,
        boundedNext(() => 0, config),
      );
      const first = stroke.sampleTo({ x: 128, y: 128 });
      expect(first).toHaveLength(1);
      const second = stroke.sampleTo({ x: 160, y: 128 });
      expect(second).toHaveLength(scale === 2 ? 1 : 0);
    }
    const varied = new Stroke(
      land(),
      [],
      settings({ scale: 1, radius: 64, density: 16, size: true, rotation: true, mirror: true, variant: true }),
      createPrng(918273).next,
    );
    const records = [
      ...varied.sampleTo({ x: 256, y: 128 }),
      ...varied.sampleTo({ x: 256, y: 384 }),
    ];
    expect(new Set(records.map((record) => record.kind)).size).toBeGreaterThan(
      1,
    );
    expect(new Set(records.map((record) => record.scale)).size).toBeGreaterThan(
      1,
    );
    for (let i = 0; i < records.length; i++) {
      for (const neighbor of records.slice(0, i)) {
        const candidate = records[i];
        expect(
          Math.hypot(candidate.x - neighbor.x, candidate.y - neighbor.y),
        ).toBeGreaterThanOrEqual(8 * (candidate.scale + neighbor.scale));
      }
    }
  });

  it('P1 land filtering honors raster cells partial edges and inclusive unfiltered anchors', () => {
    const Stroke = scatterApi();
    const config = settings({ radius: 4, density: 1 });
    const probe = new Stroke(
      land(),
      [],
      config,
      boundedNext(() => 0, config),
    ).sampleTo({
      x: 32,
      y: 32,
    })[0];
    expect(probe).toBeDefined();
    const offset = { x: probe.x - 32, y: probe.y - 32 };
    const sampleAt = (map: MapProject, point: Point, onlyOnLand: boolean) =>
      new Stroke(
        map,
        [],
        { ...config, onlyOnLand },
        boundedNext(() => 0, config),
      ).sampleTo({
        x: point.x - offset.x,
        y: point.y - offset.y,
      });
    const map = land(65, 65);
    for (const terrain of [
      TerrainCode.Sea,
      TerrainCode.Water,
      TerrainCode.Land,
    ]) {
      map.terrain.fill(terrain);
      for (const biome of Object.values(BiomeCode)) {
        map.biome.fill(biome);
        const point = { x: 64.5, y: 64.5 };
        expect(sampleAt(map, point, true)).toHaveLength(
          terrain === TerrainCode.Land ? 1 : 0,
        );
        expect(sampleAt(map, point, false)).toHaveLength(1);
      }
    }
    map.settings.theme = 'monochrome';
    map.settings.hiddenLayers = ['land', 'water'];
    expect(sampleAt(map, { x: 64.5, y: 64.5 }, true)).toHaveLength(1);
    for (const point of [
      { x: 65, y: 32 },
      { x: 32, y: 65 },
    ]) {
      expect(sampleAt(map, point, true)).toEqual([]);
      expect(sampleAt(map, point, false)).toMatchObject([point]);
    }
    for (const point of [
      { x: -0.01, y: 32 },
      { x: 65.01, y: 32 },
      { x: 32, y: 65.01 },
    ])
      expect(sampleAt(map, point, false)).toEqual([]);
  });
});
