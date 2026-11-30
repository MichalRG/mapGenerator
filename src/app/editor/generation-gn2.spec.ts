/// <reference types="node" />
import { createHash } from 'node:crypto';
import { TestBed } from '@angular/core/testing';
import { BiomeCode, TerrainCode } from '../map/catalog';
import { validateGenerationOptions } from '../map/generation-options';
import {
  generateLandmass,
  DECORATION_MIN_SPACING,
  MAX_DECORATIONS,
} from '../map/landmass';
import { CELL_SIZE, createMapProject } from '../map/map-project';
import { parseProjectFile, serializeProject } from '../map/project-file';
import { buildWorldRelief, WORLD_MOUNTAIN_MIN } from '../map/world-relief';
import { EditorStore } from './editor-store';
import {
  createWorkerGenerationClient,
  type GenerationClientRequest,
  type GenerationWorker,
} from './generation-client';
import {
  handleGenerationRequest,
  type GenerationResult,
} from './generation-protocol';

const size = { width: 321, height: 249 };
const base = { seed: 42, style: 'continents', landAmount: 0.4, decorate: true };
const legacyWorld = {
  ...base,
  generator: 'world',
  mountains: 'normal',
  mountainPasses: 'some',
  coastline: 'normal',
};
const climateKeys = [
  'climatePreset',
  'desertAreas',
  'swampAreas',
  'coldNorth',
  'customShares',
];
const shares = { plains: 18, forest: 18, desert: 23, swamp: 20, snow: 21 };
const explicit = {
  ...legacyWorld,
  climatePreset: 'custom',
  customShares: shares,
  desertAreas: 'many',
  swampAreas: 'few',
  coldNorth: true,
};
const hash = (value: Uint8Array | string): string =>
  createHash('sha256').update(value).digest('hex');
// Captured from db47d9c77ee2579ccc72cdbd4aca6715f442b7a9 before any production edits.
const worldPins = [
  {
    seed: 1,
    terrain: '52911619c2ecaad52f8bc73ca9af268dda2cc7f54247c461db98ebd001df914f',
    relief: 'd52ed4e8c6c395ab5b2f21d959b7df0eef7ca4c245a2f4d3fd18e5f6b7363ff5',
    protected:
      'e18b652ce20072e43cf57fed89ca7446e3089c2671fc45637b523144b7943429',
  },
  {
    seed: 42,
    terrain: 'e5674822ddada3be9b6f814f1b925b28d2bdc00a0066f0a6691d8fe24df6eed9',
    relief: '596a9b6246ea988e55a76fa2663018ef836378cfd6eaa4a4bb63de06a1f51ba1',
    protected:
      '31127965982886cf6e4b9cd06c3418e2c2d08af342f47cdc729a662f7bd90312',
  },
  {
    seed: 137,
    terrain: '95c7270b73ed73f8ef94ae1f82a1d6dddc8425365a339dc5ed47c487de23f628',
    relief: 'fb14a0ad379a0d4f6be2d5e6ec6a443cc6bb44497bbf5220a13d8df0734eeadc',
    protected:
      '4d12c4c81732736a613c5aa2d5ca8806abf17bdb279f5b6f7ed9029e61263dcd',
  },
  {
    seed: 20261116,
    terrain: 'bf85582b2157922dba2cc3497d01a3c83547c20b43b0baf81db620634e0886f3',
    relief: 'd83a5a9dcfc3f007f5412d69aba9310eba72c2a6e2c86adc8c804a3a53106f0a',
    protected:
      'bb60edef625bd49d64839041ab02599a26393dd12e96bd35063f1b4671a2e43e',
  },
];
function accepted(input: unknown) {
  const checked = validateGenerationOptions(input);
  expect(checked.ok, checked.ok ? '' : checked.reason).toBe(true);
  if (!checked.ok) throw new Error(checked.reason);
  return checked.options;
}
function source(river: boolean) {
  const project = createMapProject(size);
  project.terrain.fill(TerrainCode.Land);
  project.biome.fill(BiomeCode.Grass);
  project.symbols = [{ kind: 'castle', x: 40, y: 40, scale: 1 }];
  if (river)
    project.paths = [
      {
        kind: 'river',
        width: 4,
        points: [
          { x: 20, y: 30 },
          { x: 100, y: 80 },
        ],
      },
    ];
  return project;
}
function beachMask(map: GenerationResult, elevation: Uint16Array): Uint8Array {
  const heights = [...elevation]
    .filter((_, i) => map.terrain[i] === TerrainCode.Land)
    .sort((a, b) => a - b);
  const cutoff = heights[Math.floor(heights.length * 0.25)];
  return map.terrain.map((terrain, i) => {
    const x = i % map.columns;
    const sea =
      (x > 0 && map.terrain[i - 1] === TerrainCode.Sea) ||
      (x + 1 < map.columns && map.terrain[i + 1] === TerrainCode.Sea) ||
      (i >= map.columns && map.terrain[i - map.columns] === TerrainCode.Sea) ||
      (i + map.columns < map.terrain.length &&
        map.terrain[i + map.columns] === TerrainCode.Sea);
    return Number(terrain === TerrainCode.Land && elevation[i] < cutoff && sea);
  });
}

describe('GN2 generation boundaries and compatibility', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('GN2 validates owned climate values immutably and agrees across direct editor and worker boundaries with explicit errors', async () => {
    const input = { ...explicit, customShares: { ...shares } };
    const options = accepted(input);
    expect(options).toEqual(explicit);
    expect(accepted(options)).toEqual(options);
    input.customShares.plains = 99;
    expect(options).toEqual(explicit);
    expect(accepted({ ...base, generator: 'world' })).toEqual(legacyWorld);
    expect(
      accepted(
        Object.assign(
          Object.create({ climatePreset: 'cold', coldNorth: true }),
          legacyWorld,
        ),
      ),
    ).toEqual(legacyWorld);
    const defaults = accepted({
      ...legacyWorld,
      climatePreset: 'temperate',
      desertAreas: 'some',
      swampAreas: 'some',
      coldNorth: false,
    });
    expect(generateLandmass(defaults, size)).toEqual(
      generateLandmass(accepted(legacyWorld), size),
    );
    const ignoredCustom = accepted({
      ...legacyWorld,
      climatePreset: 'arid',
      customShares: shares,
    });
    expect(generateLandmass(ignoredCustom, size)).toEqual(
      generateLandmass(
        accepted({ ...legacyWorld, climatePreset: 'arid' }),
        size,
      ),
    );
    expect(
      generateLandmass(
        accepted({ ...legacyWorld, climatePreset: 'cold' }),
        size,
      ),
    ).toEqual(
      generateLandmass(
        accepted({ ...legacyWorld, climatePreset: 'cold', coldNorth: true }),
        size,
      ),
    );
    const direct = generateLandmass(options, size);
    const listeners = new Map<string, (event: unknown) => void>();
    const worker: GenerationWorker = {
      postMessage: (request) =>
        listeners.get('message')?.({ data: handleGenerationRequest(request) }),
      addEventListener: (type, listener) => {
        listeners.set(type, listener);
      },
      terminate: vi.fn(),
    };
    const client = createWorkerGenerationClient(() => worker);
    const store = TestBed.runInInjectionContext(() => new EditorStore());
    store.loadProject(createMapProject(size));
    const requests: GenerationClientRequest[] = [];
    store.setGenerationClient({
      generate: async (request) => {
        requests.push(request);
        return client.generate(request);
      },
      dispose: () => undefined,
    });
    try {
      expect(await client.generate({ options, ...size })).toEqual(direct);
      expect(await store.generateMapFromDialog(options, false)).toBe('applied');
      expect(requests).toEqual([{ options, ...size }]);
      expect(store.project.terrain).toEqual(direct.terrain);
      expect(store.project.biome).toEqual(direct.biome);
      expect(store.project.symbols).toEqual(direct.symbols);
    } finally {
      store.setGenerationClient(null);
      client.dispose();
    }
    const invalid: unknown[] = [
      { ...explicit, unknown: true },
      ...['climatePreset', 'desertAreas', 'swampAreas'].flatMap((key) =>
        [undefined, null, '', 'INVALID', 1, true, [], {}].map((value) => ({
          ...explicit,
          [key]: value,
        })),
      ),
      ...[undefined, null, 0, 1, 'true', [], {}].map((coldNorth) => ({
        ...explicit,
        coldNorth,
      })),
      ...[undefined, null, [], {}, { ...shares, extra: 1 }].map(
        (customShares) => ({ ...explicit, customShares }),
      ),
      { ...legacyWorld, climatePreset: 'custom' },
      ...Object.keys(shares).flatMap((key) => {
        const missing: Record<string, unknown> = { ...shares };
        delete missing[key];
        return [
          { ...explicit, customShares: missing },
          {
            ...explicit,
            customShares: Object.assign(
              Object.create({ [key]: shares[key as keyof typeof shares] }),
              missing,
            ),
          },
          ...[-1, 101, 1.5, NaN, Infinity, '10', undefined, null].map(
            (value) => ({
              ...explicit,
              customShares: { ...shares, [key]: value },
            }),
          ),
        ];
      }),
      { ...explicit, customShares: Object.create(shares) },
      ...climateKeys.flatMap((key) => [
        { ...base, [key]: explicit[key as keyof typeof explicit] },
        {
          ...base,
          generator: 'classic',
          [key]: explicit[key as keyof typeof explicit],
        },
        Object.assign(Object.create({ generator: 'world' }), {
          ...base,
          [key]: explicit[key as keyof typeof explicit],
        }),
      ]),
      Object.defineProperty({ ...legacyWorld }, 'coldNorth', {
        value: undefined,
      }),
      { ...explicit, customShares: { ...shares, [Symbol('unknown')]: 1 } },
    ];
    store.loadProject(source(true));
    const dispatch = vi.fn();
    store.setGenerationClient({ generate: dispatch, dispose: () => undefined });
    const before = serializeProject(store.project),
      revision = store.documentRevision();
    try {
      for (const bad of invalid) {
        const checked = validateGenerationOptions(bad);
        expect(checked.ok).toBe(false);
        if (checked.ok) throw new Error('Invalid climate accepted');
        expect(checked.reason.length).toBeGreaterThan(0);
        expect(() =>
          Reflect.apply(generateLandmass, undefined, [bad, size]),
        ).toThrow(checked.reason);
        const response = handleGenerationRequest({
          id: 9,
          options: bad,
          ...size,
        });
        expect(response.ok).toBe(false);
        if (response.ok)
          throw new Error('Invalid climate returned a worker success');
        expect(response.error).toContain(checked.reason);
        expect(await store.generateMapFromDialog(bad, true)).toBe('invalid');
        expect(store.generationMessage()).toContain(checked.reason);
        expect(dispatch).not.toHaveBeenCalled();
        expect(serializeProject(store.project)).toBe(before);
        expect(store.documentRevision()).toBe(revision);
        expect(store.canUndo()).toBe(false);
      }
    } finally {
      store.setGenerationClient(null);
    }
  }, 120000);

  it('GN2 preserves pinned terrain relief Classic output and biome decorations plus Keep locks undo stale and project round trips', async () => {
    const options = accepted(explicit);
    for (const input of [base, { ...base, generator: 'classic' }]) {
      const classic = generateLandmass(accepted(input), size);
      expect(hash(classic.terrain)).toBe(
        '909ee169ca2b0f6e33cce2a05b0411c948a3ad60478405210e9597f44e03a421',
      );
      expect(hash(classic.biome)).toBe(
        'a72483f5d634cf245c6b64b8b4db91b0e654301f43399f3a03516a6a46bdbaa6',
      );
      expect(hash(JSON.stringify(classic.symbols))).toBe(
        '2e0a3aaebc04362f123e5997564fac06fe9df2fcf48809d56f86e8878eb2159e',
      );
    }
    const dimensions = { width: 1025, height: 769 };
    for (const pin of worldPins) {
      for (const climatePreset of [
        'temperate',
        'arid',
        'lush',
        'cold',
        'swampy',
      ]) {
        const input = {
          ...legacyWorld,
          seed: pin.seed,
          style: 'pangaea',
          landAmount: 0.6,
          climatePreset,
          settlements: 'none',
        };
        const map = generateLandmass(accepted(input), dimensions);
        const repeat = generateLandmass(accepted(input), dimensions);
        expect(repeat).toEqual(map);
        expect(hash(map.terrain)).toBe(pin.terrain);
        const relief = buildWorldRelief(
          pin.seed,
          map.terrain,
          map.columns,
          map.rows,
          { mountains: 'normal', mountainPasses: 'some' },
        );
        const repeatRelief = buildWorldRelief(
          pin.seed,
          repeat.terrain,
          repeat.columns,
          repeat.rows,
          { mountains: 'normal', mountainPasses: 'some' },
        );
        expect(hash(new Uint8Array(relief.buffer))).toBe(
          hash(new Uint8Array(repeatRelief.buffer)),
        );
        const beach = beachMask(map, relief);
        const protectedCodes = map.biome.map((code, i) =>
          code === BiomeCode.Rocks || code === BiomeCode.Hills
            ? code
            : beach[i] && code === BiomeCode.Sand
              ? code
              : BiomeCode.None,
        );
        const repeatBeach = beachMask(repeat, repeatRelief);
        const repeatProtectedCodes = repeat.biome.map((code, i) =>
          code === BiomeCode.Rocks || code === BiomeCode.Hills
            ? code
            : repeatBeach[i] && code === BiomeCode.Sand
              ? code
              : BiomeCode.None,
        );
        expect(hash(protectedCodes)).toBe(hash(repeatProtectedCodes));
        if (climatePreset === 'temperate') {
          expect(
            [...map.biome.keys()].every(
              (i) =>
                (map.biome[i] !== BiomeCode.Snow &&
                  map.biome[i] !== BiomeCode.Rocks) ||
                relief[i] >= WORLD_MOUNTAIN_MIN,
            ),
          ).toBe(true);
        }
        for (let i = 0; i < map.terrain.length; i++) {
          if (map.terrain[i] !== TerrainCode.Land)
            expect(map.biome[i]).toBe(BiomeCode.None);
        }
        const off = generateLandmass(
          accepted({ ...input, decorate: false }),
          dimensions,
        );
        expect(off.terrain).toEqual(map.terrain);
        expect(off.biome).toEqual(map.biome);
        expect(off.symbols).toEqual([]);
        const blended = generateLandmass(
          accepted({ ...input, mountainStyle: 'blended' }),
          dimensions,
        );
        const replacements: Record<string, string> = {
          mountain: 'blended-peak',
          'mountain-trio': 'blended-range',
          'mountain-range': 'blended-range',
          hill: 'foothills',
        };
        expect(blended.terrain).toEqual(map.terrain);
        expect(blended.biome).toEqual(map.biome);
        expect(blended.symbols).toEqual(
          map.symbols.map((symbol) => ({
            ...symbol,
            kind: replacements[symbol.kind] ?? symbol.kind,
          })),
        );
        expect(map.symbols.length).toBeLessThanOrEqual(MAX_DECORATIONS);
        const allowed: Record<number, readonly string[]> = {
          [BiomeCode.Forest]: [
            'conifer',
            'deciduous',
            'conifer-group',
            'deciduous-group',
            'dead-tree',
          ],
          [BiomeCode.Swamp]: ['dead-tree'],
          [BiomeCode.Sand]: ['desert-bush', 'oasis'],
          [BiomeCode.Snow]: ['snowy-peak', 'mountain'],
          [BiomeCode.Rocks]: ['mountain', 'mountain-trio', 'mountain-range'],
          [BiomeCode.Hills]: ['hill', 'mountain'],
        };
        let seaSymbols = 0,
          oases = 0;
        for (let index = 0; index < map.symbols.length; index++) {
          const symbol = map.symbols[index];
          const cell =
            Math.floor(symbol.y / CELL_SIZE) * map.columns +
            Math.floor(symbol.x / CELL_SIZE);
          if (map.terrain[cell] === TerrainCode.Sea) {
            seaSymbols++;
            expect(['ship', 'sailing-ship', 'big-fish', 'whirlpool']).toContain(
              symbol.kind,
            );
          } else {
            expect(map.terrain[cell]).toBe(TerrainCode.Land);
            expect(allowed[map.biome[cell]] ?? []).toContain(symbol.kind);
          }
          if (symbol.kind === 'oasis') {
            oases++;
            const x = Math.floor(symbol.x / CELL_SIZE),
              y = Math.floor(symbol.y / CELL_SIZE);
            for (let dy = -8; dy <= 8; dy++)
              for (let dx = -8; dx <= 8; dx++) {
                const i = (y + dy) * map.columns + x + dx;
                expect(map.terrain[i]).toBe(TerrainCode.Land);
                expect(map.biome[i]).toBe(BiomeCode.Sand);
              }
          }
          for (const other of map.symbols.slice(0, index)) {
            expect(
              (symbol.x - other.x) ** 2 + (symbol.y - other.y) ** 2,
            ).toBeGreaterThanOrEqual(DECORATION_MIN_SPACING ** 2);
          }
        }
        expect(seaSymbols).toBeLessThanOrEqual(5);
        expect(oases).toBeLessThanOrEqual(2);
      }
    }
    for (const tiny of [
      { width: CELL_SIZE * 2, height: CELL_SIZE * 5 + 1 },
      { width: CELL_SIZE * 5 + 1, height: CELL_SIZE * 2 },
    ]) {
      const map = generateLandmass(options, tiny);
      expect([...map.terrain].every((code) => code === TerrainCode.Sea)).toBe(
        true,
      );
      expect([...map.biome].every((code) => code === BiomeCode.None)).toBe(
        true,
      );
      expect(map.symbols).toEqual([]);
    }
    const store = TestBed.runInInjectionContext(() => new EditorStore());
    const generatedBiomes: Uint8Array[] = [];
    store.setGenerationClient({
      generate: async (request) => {
        const response = handleGenerationRequest({ ...request, id: 7 });
        if (!response.ok) throw new Error(response.error);
        return response;
      },
      dispose: () => undefined,
    });
    try {
      for (const river of [false, true])
        for (const keep of [false, true]) {
          const project = source(river),
            before = serializeProject(project);
          const oldPaths = project.paths.slice(),
            oldSymbols = project.symbols.slice();
          store.loadProject(project);
          expect(await store.generateMapFromDialog(options, keep)).toBe(
            'applied',
          );
          generatedBiomes.push(project.biome.slice());
          const direct = generateLandmass(options, size);
          expect(project.biome).toEqual(direct.biome);
          expect(project.paths).toEqual([
            ...(keep ? oldPaths : []),
            ...((direct as { paths?: import('../map/paths').PlacedPath[] }).paths ?? []),
          ]);
          expect(project.symbols).toEqual([
            ...(keep ? oldSymbols : []),
            ...direct.symbols,
          ]);
          const text = serializeProject(project),
            opened = parseProjectFile(text);
          expect(opened.ok).toBe(true);
          if (!opened.ok) throw new Error(opened.error);
          expect(opened.project).toEqual(project);
          const raw: Record<string, unknown> = JSON.parse(text);
          for (const key of climateKeys) {
            expect(Object.hasOwn(raw, key)).toBe(false);
            expect(Object.hasOwn(opened.project.settings, key)).toBe(false);
          }
          expect(store.canUndo()).toBe(true);
          store.undo();
          expect(serializeProject(project)).toBe(before);
          expect(store.canUndo()).toBe(false);
          store.redo();
          expect(serializeProject(project)).toBe(text);
        }
      for (const biome of generatedBiomes)
        expect(biome).toEqual(generatedBiomes[0]);
      store.loadProject(source(true));
      expect(store.setLayerLocked('land', true)).toBe(true);
      const locked = serializeProject(store.project);
      const dispatch = vi.fn();
      store.setGenerationClient({
        generate: dispatch,
        dispose: () => undefined,
      });
      expect(await store.generateMapFromDialog(options, true)).toBe('locked');
      expect(dispatch).not.toHaveBeenCalled();
      expect(serializeProject(store.project)).toBe(locked);
      store.loadProject(source(true));
      let resolveResult: (result: GenerationResult) => void = () => {
        throw new Error('No pending request');
      };
      store.setGenerationClient({
        generate: () =>
          new Promise((resolve) => {
            resolveResult = resolve;
          }),
        dispose: () => undefined,
      });
      const larger = { width: 513, height: 385 };
      const pending = store.generateMapFromDialog(options, false, larger);
      store.newProject(size);
      const current = store.project,
        beforeStale = serializeProject(current);
      resolveResult(generateLandmass(options, larger));
      expect(await pending).toBe('stale');
      expect(store.project).toBe(current);
      expect(serializeProject(current)).toBe(beforeStale);
      expect(store.canUndo()).toBe(false);
    } finally {
      store.setGenerationClient(null);
    }
  }, 120000);
});
