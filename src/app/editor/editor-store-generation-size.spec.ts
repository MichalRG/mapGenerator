import { BiomeCode, TerrainCode } from '../map/catalog';
import { createMapProject, type MapProject } from '../map/map-project';
import { serializeProject } from '../map/project-file';
import { MAP_GENERATOR_VERSION } from '../map/generation-provenance';
import { EditorStore, type GenerationOutcome } from './editor-store';
import type { GenerationClientRequest } from './generation-client';

interface Z1SizedGeneration {
  generateMapFromDialog(options: unknown, keepExisting?: boolean,
    size?: { readonly width: number; readonly height: number }): Promise<GenerationOutcome>;
}

interface Z1GenerationCall {
  request: GenerationClientRequest;
  resolve(value: unknown): void;
  reject(error: unknown): void;
}

const OPTIONS = { seed: 17, style: 'islands', landAmount: 0.6, decorate: true };
const SIZE = { width: 101, height: 67 };

function result(size = SIZE) {
  const project = createMapProject(size);
  project.terrain.fill(TerrainCode.Land);
  project.biome.fill(BiomeCode.Forest);
  return {
    columns: project.columns, rows: project.rows,
    terrain: project.terrain, biome: project.biome,
    symbols: [{ kind: 'conifer', x: size.width - 1, y: size.height - 1, scale: 1 }],
  };
}

describe('Z1 changed-size generation transactions', () => {
  let store: EditorStore;
  let sized: Z1SizedGeneration;
  let calls: Z1GenerationCall[];

  beforeEach(() => {
    store = new EditorStore();
    store.loadProject(createMapProject({ width: 64, height: 48 }));
    store.setMapTitle('Source');
    store.setTheme('parchment');
    store.selectTool('place-symbol');
    store.placeSymbol({ x: 20, y: 20 });
    store.placeSymbol({ x: 40, y: 30 });
    store.undo();
    sized = store as unknown as Z1SizedGeneration;
    calls = [];
    store.setGenerationClient({
      generate: (request) => new Promise((resolve, reject) => { calls.push({ request, resolve, reject }); }),
      dispose: vi.fn(),
    });
  });

  function snapshot() {
    return {
      project: store.project, text: serializeProject(store.project), revision: store.documentRevision(),
      dirty: store.documentDirty(), undo: store.canUndo(), redo: store.canRedo(), view: { ...store.view() },
    };
  }

  function unchanged(before: ReturnType<typeof snapshot>): void {
    expect(store.project).toBe(before.project);
    expect(serializeProject(store.project)).toBe(before.text);
    expect(store.documentRevision()).toBe(before.revision);
    expect(store.documentDirty()).toBe(before.dirty);
    expect(store.canUndo()).toBe(before.undo);
    expect(store.canRedo()).toBe(before.redo);
    expect(store.view()).toEqual(before.view);
  }

  it('Z1 changed-size worker and invalid-result failures preserve source state and permit another request', async () => {
    for (const failure of ['rejection', 'source-grid', 'bad-biome', 'outside-symbol'] as const) {
      const before = snapshot();
      const pending = sized.generateMapFromDialog(OPTIONS, false, SIZE);
      const call = calls.at(-1)!;
      expect(call.request).toEqual({ options: OPTIONS, ...SIZE });
      unchanged(before);
      if (failure === 'rejection') call.reject(new Error('worker failed'));
      else if (failure === 'source-grid') call.resolve(result({ width: store.project.width, height: store.project.height }));
      else {
        const malformed = result();
        if (failure === 'bad-biome') {
          malformed.terrain[0] = TerrainCode.Sea;
          malformed.biome[0] = BiomeCode.Forest;
        } else {
          malformed.symbols[0].x = SIZE.width + 1;
        }
        call.resolve(malformed);
      }
      expect(await pending).toBe('failed');
      expect(store.generationMessage()).toMatch(/not generated|generation.*(?:error|fail)/i);
      expect(store.generating()).toBe(false);
      unchanged(before);
    }
    const retry = sized.generateMapFromDialog(OPTIONS, false, SIZE);
    calls.at(-1)!.resolve(result());
    expect(await retry).toBe('applied');
    expect(store.project.width).toBe(SIZE.width);
    expect(store.project.height).toBe(SIZE.height);
  });

  it('Z1 changed-size results cannot replace another document or discard newer persisted source edits', async () => {
    for (const superseding of ['document', 'edit'] as const) {
      const pending = sized.generateMapFromDialog(OPTIONS, true, SIZE);
      expect(calls.at(-1)!.request).toEqual({ options: OPTIONS, ...SIZE });
      if (superseding === 'document') store.loadProject(createMapProject({ width: 71, height: 53 }));
      else store.setMapDescription('Persisted after dispatch');
      const before = snapshot();
      calls.at(-1)!.resolve(result());
      expect(await pending).toBe('stale');
      unchanged(before);
      expect(store.generating()).toBe(false);
    }
  });

  it('Z1 distinct dimensions sharing a raster grid still replace rather than edit the source', async () => {
    store.loadProject(createMapProject({ width: 102, height: 67 }));
    store.setTheme('parchment');
    store.selectTool('place-symbol');
    store.placeSymbol({ x: 20, y: 20 });
    const source = store.project;
    const target = { width: source.width - 1, height: source.height - 1 };
    const targetGrid = createMapProject(target);
    expect([targetGrid.columns, targetGrid.rows]).toEqual([source.columns, source.rows]);
    const pending = sized.generateMapFromDialog(OPTIONS, true, target);
    expect(calls.at(-1)!.request).toEqual({ options: OPTIONS, ...target });
    const observed: Array<{ project: MapProject; dirty: boolean; undo: boolean; redo: boolean }> = [];
    const subscription = store.projectReplaced.subscribe((project) => observed.push({
      project, dirty: store.documentDirty(), undo: store.canUndo(), redo: store.canRedo(),
    }));
    try {
      calls.at(-1)!.resolve(result(target));
      expect(await pending).toBe('applied');
      expect(store.project).not.toBe(source);
      expect({ width: store.project.width, height: store.project.height }).toEqual(target);
      expect(store.project.settings).toEqual({ ...targetGrid.settings, generation: { generatorVersion: MAP_GENERATOR_VERSION, options: OPTIONS } });
      expect(store.project.symbols).toEqual(result(target).symbols);
      expect(observed).toEqual([{ project: store.project, dirty: true, undo: false, redo: false }]);
    } finally {
      subscription.unsubscribe();
    }
  });
});
