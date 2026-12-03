import { BiomeCode, TerrainCode } from '../map/catalog';
import { MAP_GENERATOR_VERSION } from '../map/generation-provenance';
import { createMapProject } from '../map/map-project';
import { parseProjectFile, serializeProject } from '../map/project-file';
import { ProjectHistory } from '../map/project-history';
import { EditorStore } from './editor-store';
import type { GenerationClientRequest } from './generation-client';

const SIZE = { width: 64, height: 48 };
const SEED_42 = { seed: 42, style: 'islands', landAmount: 0.5, decorate: false } as const;
const SEED_7 = { seed: 7, style: 'pangaea', landAmount: 0.3, decorate: false } as const;

interface Call {
  request: GenerationClientRequest;
  resolve(value: unknown): void;
}

function result(request: GenerationClientRequest, land: number) {
  const project = createMapProject(request);
  project.terrain.fill(TerrainCode.Land, 0, land);
  project.biome.fill(BiomeCode.Forest, 0, land);
  return { columns: project.columns, rows: project.rows, terrain: project.terrain, biome: project.biome, symbols: [] };
}

describe('generation provenance in the editor store', () => {
  let store: EditorStore;
  let calls: Call[];

  beforeEach(() => {
    store = new EditorStore();
    store.loadProject(createMapProject(SIZE));
    calls = [];
    store.setGenerationClient({
      generate: (request) => new Promise((resolve) => calls.push({ request, resolve })),
      dispose: () => undefined,
    });
  });

  async function generate(options: object, land: number, fromDialog = true): Promise<void> {
    const pending = fromDialog ? store.generateMapFromDialog(options, true) : store.generateMap(options);
    const call = calls.at(-1)!;
    call.resolve(result(call.request, land));
    expect(await pending).toBe('applied');
  }

  it('records the generator version and the validated options, seed included, and marks the document dirty', async () => {
    await generate(SEED_42, 10);
    const expected = { generatorVersion: MAP_GENERATOR_VERSION, options: SEED_42 };
    expect(store.project.settings.generation).toEqual(expected);
    expect(store.generationProvenance()).toEqual(expected);
    expect(store.documentDirty()).toBe(true);
  });

  it('records world options exactly as validated', async () => {
    const options = { ...SEED_42, generator: 'world', mountains: 'many', climatePreset: 'custom',
      customShares: { plains: 10, forest: 20, desert: 30, swamp: 0, snow: 40 } };
    await generate(options, 10);
    expect(store.project.settings.generation?.options).toEqual({
      ...options, mountainPasses: 'some', coastline: 'normal',
    });
  });

  it('records provenance for generateMap outside the dialog too', async () => {
    await generate(SEED_7, 10, false);
    expect(store.generationProvenance()?.options.seed).toBe(7);
  });

  it('makes provenance part of the generation undo step', async () => {
    await generate(SEED_42, 10);
    await generate(SEED_7, 20);
    expect(store.generationProvenance()?.options.seed).toBe(7);
    store.undo();
    expect(store.project.settings.generation?.options.seed).toBe(42);
    expect(store.generationProvenance()?.options.seed).toBe(42);
    store.undo();
    expect(Object.hasOwn(store.project.settings, 'generation')).toBe(false);
    expect(store.generationProvenance()).toBeNull();
    store.redo();
    expect(store.generationProvenance()?.options.seed).toBe(42);
  });

  it('keeps provenance through later manual edits', async () => {
    await generate(SEED_42, 10);
    store.setMapTitle('Renamed');
    store.selectTool('place-symbol');
    store.placeSymbol({ x: 20, y: 20 });
    expect(store.generationProvenance()?.options.seed).toBe(42);
  });

  it('records provenance on a changed-size generation', async () => {
    const pending = store.generateMapFromDialog(SEED_42, true, { width: 80, height: 60 });
    calls.at(-1)!.resolve(result(calls.at(-1)!.request, 10));
    expect(await pending).toBe('applied');
    expect(store.project.width).toBe(80);
    expect(store.generationProvenance()).toEqual({ generatorVersion: MAP_GENERATOR_VERSION, options: SEED_42 });
  });

  it('loads provenance with a project and clears it with New', async () => {
    await generate(SEED_42, 10);
    const parsed = parseProjectFile(serializeProject(store.project));
    if (!parsed.ok) throw new Error(parsed.error);
    store.newProject(SIZE);
    expect(store.generationProvenance()).toBeNull();
    store.loadProject(parsed.project);
    expect(store.generationProvenance()?.options).toEqual(SEED_42);
  });

  describe('history push failure', () => {
    afterEach(() => vi.restoreAllMocks());

    async function failingGenerate(): Promise<void> {
      vi.spyOn(ProjectHistory.prototype, 'push').mockImplementationOnce(() => {
        throw new Error('forced push failure');
      });
      const pending = store.generateMapFromDialog(SEED_7, true);
      calls.at(-1)!.resolve(result(calls.at(-1)!.request, 20));
      expect(await pending).toBe('failed');
    }

    it('leaves settings.generation absent when it was absent', async () => {
      await failingGenerate();
      expect(Object.hasOwn(store.project.settings, 'generation')).toBe(false);
      expect(store.generationProvenance()).toBeNull();
    });

    it('leaves settings.generation as it was when it was present', async () => {
      await generate(SEED_42, 10);
      await failingGenerate();
      expect(store.project.settings.generation).toEqual({ generatorVersion: MAP_GENERATOR_VERSION, options: SEED_42 });
      expect(store.generationProvenance()?.options.seed).toBe(42);
    });
  });

  it('leaves provenance and documentDirty unchanged for an identical result made with other options', async () => {
    const project = createMapProject(SIZE);
    project.terrain.fill(TerrainCode.Land, 0, 10);
    project.biome.fill(BiomeCode.Forest, 0, 10);
    project.settings.generation = { generatorVersion: MAP_GENERATOR_VERSION, options: { ...SEED_42 } };
    store.loadProject(project);
    expect(store.documentDirty()).toBe(false);
    await generate(SEED_7, 10);
    expect(store.project.settings.generation?.options).toEqual(SEED_42);
    expect(store.generationProvenance()?.options.seed).toBe(42);
    expect(store.documentDirty()).toBe(false);
    expect(store.canUndo()).toBe(false);
  });

  describe('applyGenerationOptions', () => {
    it('sets every remembered control from validated options', () => {
      expect(store.applyGenerationOptions({
        seed: 3, style: 'archipelago', landAmount: 0.25, decorate: false, mountainStyle: 'blended',
        generator: 'world', mountains: 'few', mountainPasses: 'many', coastline: 'rugged', rivers: 'none',
        settlements: 'many', settlementStyle: 'markers', roads: 'all', nameSettlements: false,
        climatePreset: 'custom', customShares: { plains: 5, forest: 15, desert: 25, swamp: 35, snow: 20 },
        desertAreas: 'few', swampAreas: 'none', coldNorth: true,
      })).toBe(true);
      expect([
        store.generationStyle(), store.generationLandAmount(), store.generationDecorate(),
        store.generationMountainStyle(), store.generationGenerator(), store.generationMountains(),
        store.generationMountainPasses(), store.generationCoastline(), store.generationRivers(),
        store.generationSettlements(), store.generationSettlementStyle(), store.generationRoads(),
        store.generationNameSettlements(), store.generationClimatePreset(), store.generationDesertAreas(),
        store.generationSwampAreas(), store.generationColdNorth(),
      ]).toEqual([
        'archipelago', 0.25, false, 'blended', 'world', 'few', 'many', 'rugged', 'none', 'many', 'markers',
        'all', false, 'custom', 'few', 'none', true,
      ]);
      expect(store.generationCustomShares()).toEqual({ plains: 5, forest: 15, desert: 25, swamp: 35, snow: 20 });
    });

    it('keeps the World-only controls for classic options, so switching back to World restores them', () => {
      store.setGenerationMountains('many');
      store.setGenerationRivers('none');
      store.setGenerationClimatePreset('cold');
      store.setGenerationCustomShare('snow', 70);
      store.setGenerationMountainStyle('blended');
      const shares = store.generationCustomShares();
      expect(store.applyGenerationOptions(SEED_7)).toBe(true);
      expect(store.generationGenerator()).toBe('classic');
      expect(store.generationStyle()).toBe('pangaea');
      expect(store.generationMountainStyle()).toBe('classic');
      store.setGenerationGenerator('world');
      expect(store.generationMountains()).toBe('many');
      expect(store.generationRivers()).toBe('none');
      expect(store.generationClimatePreset()).toBe('cold');
      expect(store.generationColdNorth()).toBe(true);
      expect(store.generationCustomShares()).toBe(shares);
    });

    it('changes nothing for invalid options', () => {
      store.setGenerationStyle('islands');
      expect(store.applyGenerationOptions({ ...SEED_7, seed: -1 })).toBe(false);
      expect(store.generationStyle()).toBe('islands');
    });
  });
});
