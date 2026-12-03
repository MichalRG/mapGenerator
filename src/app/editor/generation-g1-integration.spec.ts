/// <reference types="node" />
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { BiomeCode, TerrainCode } from '../map/catalog';
import type { GenerationOptions } from '../map/generation-options';
import { MAP_GENERATOR_VERSION } from '../map/generation-provenance';
import { generateLandmass } from '../map/landmass';
import { CELL_SIZE, createMapProject } from '../map/map-project';
import { parseProjectFile, serializeProject } from '../map/project-file';
import { MAX_SYMBOLS, type PlacedSymbol } from '../map/symbols';
import { EditorStore } from './editor-store';
import type { GenerationClientRequest } from './generation-client';
import {
  handleGenerationRequest,
  type GenerationResponse,
  type GenerationResult,
} from './generation-protocol';

const SIZE = { width: 193, height: 145 };
const OPTIONS: GenerationOptions = {
  seed: 42,
  style: 'continents',
  landAmount: 0.4,
  decorate: true,
};
const VARIANTS: readonly PlacedSymbol[] = [
  { kind: 'sailing-ship', x: 98, y: 74, scale: 0.65 },
  { kind: 'snowy-peak', x: 50, y: 74, scale: 1.1 },
];
const OLD: PlacedSymbol = { kind: 'castle', x: 24, y: 24, scale: 1 };

function result(size = SIZE): GenerationResult {
  const project = createMapProject(size);
  const land =
    Math.floor(VARIANTS[1].y / CELL_SIZE) * project.columns +
    Math.floor(VARIANTS[1].x / CELL_SIZE);
  project.terrain[land] = TerrainCode.Land;
  project.biome[land] = BiomeCode.Snow;
  return {
    columns: project.columns,
    rows: project.rows,
    terrain: project.terrain,
    biome: project.biome,
    symbols: VARIANTS.map((s) => ({ ...s })),
  };
}

interface PendingCall {
  request: GenerationClientRequest;
  resolve(value: unknown): void;
  reject(error: unknown): void;
}

function editor() {
  const store = new EditorStore();
  const project = createMapProject(SIZE);
  project.symbols.push({ ...OLD });
  store.loadProject(project);
  const calls: PendingCall[] = [];
  store.setGenerationClient({
    generate: (request) =>
      new Promise((resolve, reject) =>
        calls.push({ request, resolve, reject }),
      ),
    dispose: () => undefined,
  });
  return { store, calls };
}

function snapshot(store: EditorStore) {
  return {
    project: store.project,
    text: serializeProject(store.project),
    revision: store.documentRevision(),
    dirty: store.documentDirty(),
    undo: store.canUndo(),
    redo: store.canRedo(),
  };
}

function unchanged(
  store: EditorStore,
  before: ReturnType<typeof snapshot>,
): void {
  expect(store.project).toBe(before.project);
  expect(serializeProject(store.project)).toBe(before.text);
  expect(store.documentRevision()).toBe(before.revision);
  expect(store.documentDirty()).toBe(before.dirty);
  expect(store.canUndo()).toBe(before.undo);
  expect(store.canRedo()).toBe(before.redo);
}

describe('G1 worker and editor compatibility', () => {
  it('G1 the actual worker entry repeats ordered decorations and raster bytes and transfers both buffers', () => {
    let receive: ((event: MessageEvent<unknown>) => void) | undefined;
    const sent: { response: GenerationResponse; transfer?: Transferable[] }[] =
      [];
    const scope = {
      addEventListener(
        type: string,
        listener: (event: MessageEvent<unknown>) => void,
      ) {
        expect(type).toBe('message');
        receive = listener;
      },
      postMessage(
        response: GenerationResponse,
        options?: { transfer: Transferable[] },
      ) {
        sent.push({ response, transfer: options?.transfer });
      },
    };
    const output = ts.transpileModule(
      readFileSync('src/app/editor/generation.worker.ts', 'utf8'),
      {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2022,
        },
      },
    );
    const require = (id: string) => {
      if (id !== './generation-protocol')
        throw new Error(`Unexpected worker import ${id}`);
      return { handleGenerationRequest };
    };
    new Function('self', 'require', 'exports', output.outputText)(
      scope,
      require,
      {},
    );
    expect(receive).toBeDefined();
    for (const style of [
      'continents',
      'islands',
      'archipelago',
      'pangaea',
    ] as const) {
      const options = { ...OPTIONS, style };
      const size = { width: 321, height: 249 };
      const direct = generateLandmass(options, size);
      expect(generateLandmass(options, size)).toEqual(direct);
      receive!(
        new MessageEvent('message', { data: { id: 7, options, ...size } }),
      );
      const message = sent.at(-1)!;
      expect(message.response.ok).toBe(true);
      if (!message.response.ok) throw new Error(message.response.error);
      expect(message.response.symbols).toEqual(direct.symbols);
      expect(message.response.terrain).toEqual(direct.terrain);
      expect(message.response.biome).toEqual(direct.biome);
      expect(message.transfer).toHaveLength(2);
      expect(message.transfer![0]).toBe(message.response.terrain.buffer);
      expect(message.transfer![1]).toBe(message.response.biome.buffer);
    }
    receive!(
      new MessageEvent('message', {
        data: { id: 8, options: { ...OPTIONS, seed: -1 }, ...SIZE },
      }),
    );
    expect(sent.at(-1)!.response.ok).toBe(false);
    expect(sent.at(-1)!.transfer).toBeUndefined();
  });

  it('G1 same-size Keep and Replace preserve variant order with exact one-step Undo and Redo', async () => {
    for (const keep of [true, false]) {
      const { store, calls } = editor();
      const before = serializeProject(store.project);
      const pending = store.generateMapFromDialog(OPTIONS, keep);
      expect(calls).toHaveLength(1);
      expect(calls[0].request).toEqual({ options: OPTIONS, ...SIZE });
      calls[0].resolve(result());
      expect(await pending).toBe('applied');
      expect(store.project.symbols).toEqual([
        ...(keep ? [OLD] : []),
        ...VARIANTS,
      ]);
      const after = serializeProject(store.project);
      expect(store.canUndo()).toBe(true);
      store.undo();
      expect(serializeProject(store.project)).toBe(before);
      expect(store.canUndo()).toBe(false);
      store.redo();
      expect(serializeProject(store.project)).toBe(after);
      expect(store.canRedo()).toBe(false);
    }
  });

  it('G1 locked generation never applies variants and capacity keeps the ordered prefix with its notice', async () => {
    for (const layer of ['land', 'water', 'symbols']) {
      const { store, calls } = editor();
      expect(store.setLayerLocked(layer, true)).toBe(true);
      const before = snapshot(store);
      expect(await store.generateMapFromDialog(OPTIONS, true)).toBe('locked');
      expect(calls).toHaveLength(0);
      unchanged(store, before);
      store.setLayerLocked(layer, false);
      const pending = store.generateMapFromDialog(OPTIONS, true);
      expect(calls).toHaveLength(1);
      store.setLayerLocked(layer, true);
      const lockedWhilePending = snapshot(store);
      calls[0].resolve(result());
      expect(await pending).toBe('locked');
      unchanged(store, lockedWhilePending);
    }
    const { store, calls } = editor();
    store.project.symbols = Array.from({ length: MAX_SYMBOLS - 1 }, () => ({
      ...OLD,
    }));
    const before = serializeProject(store.project);
    const pending = store.generateMapFromDialog(OPTIONS, true);
    calls[0].resolve(result());
    expect(await pending).toBe('applied');
    expect(store.project.symbols).toHaveLength(MAX_SYMBOLS);
    expect(store.project.symbols.at(-1)).toEqual(VARIANTS[0]);
    expect(store.generationMessage()).toBe(
      'Map generated without some decorations: the map already has 10000 symbols.',
    );
    const after = serializeProject(store.project);
    store.undo();
    expect(serializeProject(store.project)).toBe(before);
    store.redo();
    expect(serializeProject(store.project)).toBe(after);
    const replace = store.generateMapFromDialog(OPTIONS, false);
    calls.at(-1)!.resolve(result());
    expect(await replace).toBe('applied');
    expect(store.project.symbols).toEqual(VARIANTS);
    store.undo();
    expect(serializeProject(store.project)).toBe(after);
  });

  it('G1 unchecked Decorations keeps or replaces existing items without adding decorations', async () => {
    for (const keep of [true, false]) {
      const { store, calls } = editor();
      expect(store.generationDecorate()).toBe(true);
      store.setGenerationDecorate(false);
      const options = { ...OPTIONS, decorate: store.generationDecorate() };
      const pending = store.generateMapFromDialog(options, keep);
      expect(calls[0].request.options).toEqual(options);
      calls[0].resolve({ ...result(), symbols: [] });
      expect(await pending).toBe('applied');
      expect(store.project.symbols).toEqual(keep ? [OLD] : []);
    }
  });

  it('G1 resized Generate installs variants into a fresh document only after valid success', async () => {
    const { store, calls } = editor();
    const target = { width: 225, height: 169 };
    store.setTheme('parchment');
    const before = snapshot(store);
    const pending = store.generateMapFromDialog(OPTIONS, true, target);
    unchanged(store, before);
    expect(calls[0].request).toEqual({ options: OPTIONS, ...target });
    calls[0].resolve(result(target));
    expect(await pending).toBe('applied');
    expect(store.project).not.toBe(before.project);
    expect([store.project.width, store.project.height]).toEqual([
      target.width,
      target.height,
    ]);
    expect(store.project.symbols).toEqual(VARIANTS);
    expect(store.project.settings).toEqual({
      ...createMapProject(target).settings,
      generation: { generatorVersion: MAP_GENERATOR_VERSION, options: OPTIONS },
    });
    expect(store.canUndo()).toBe(false);
    expect(store.canRedo()).toBe(false);
    expect(store.documentDirty()).toBe(true);
  });

  it('G1 invalid requests failures malformed variants and stale responses preserve the active document', async () => {
    for (const resize of [false, true]) {
      const target = resize ? { width: 225, height: 169 } : SIZE;
      const { store, calls } = editor();
      const initial = snapshot(store);
      expect(
        await store.generateMapFromDialog(
          { ...OPTIONS, seed: -1 },
          true,
          target,
        ),
      ).toBe('invalid');
      expect(
        await store.generateMapFromDialog(OPTIONS, true, {
          width: 0,
          height: target.height,
        }),
      ).toBe('invalid');
      expect(calls).toHaveLength(0);
      unchanged(store, initial);
      for (const failure of [
        'worker',
        'outside',
        'unknown-kind',
        'biome',
      ] as const) {
        const before = snapshot(store);
        const pending = store.generateMapFromDialog(OPTIONS, true, target);
        const call = calls.at(-1)!;
        if (failure === 'worker') call.reject(new Error('worker failed'));
        else {
          const invalid = result(target);
          if (failure === 'outside') invalid.symbols[0].x = target.width + 1;
          if (failure === 'unknown-kind') {
            call.resolve({
              ...invalid,
              symbols: [{ ...invalid.symbols[0], kind: 'unknown-G1-symbol' }],
            });
          } else {
            if (failure === 'biome') invalid.biome[0] = BiomeCode.Forest;
            call.resolve(invalid);
          }
        }
        expect(await pending).toBe('failed');
        unchanged(store, before);
      }
      const pending = store.generateMapFromDialog(OPTIONS, true, target);
      store.loadProject(createMapProject({ width: 65, height: 49 }));
      const replacement = snapshot(store);
      calls.at(-1)!.resolve(result(target));
      expect(await pending).toBe('stale');
      unchanged(store, replacement);
    }
  });

  it('G1 generated variants round-trip in order without changing file version or legacy validation', async () => {
    const { store, calls } = editor();
    const oldFile =
      '{"format":"fantasy-map-generator/project","version":3,"width":8,"height":8,"cellSize":4,"columns":2,"rows":2,"terrain":"AAAAAA==","biome":"AAAAAA==","symbols":[{"kind":"ship","x":2,"y":2,"scale":1}],"paths":[],"labels":[],"regions":[],"settings":{"name":"Pre-G1","theme":"parchment"}}';
    const oldVersion: unknown = (
      JSON.parse(oldFile) as Record<string, unknown>
    )['version'];
    const legacy = parseProjectFile(oldFile);
    expect(legacy.ok).toBe(true);
    if (!legacy.ok) throw new Error(legacy.error);
    expect(legacy.project.symbols).toEqual([
      { kind: 'ship', x: 2, y: 2, scale: 1 },
    ]);
    const pending = store.generateMapFromDialog(OPTIONS, false);
    calls[0].resolve(result());
    expect(await pending).toBe('applied');
    const saved = serializeProject(store.project);
    expect((JSON.parse(saved) as Record<string, unknown>)['version']).toBe(
      oldVersion,
    );
    const reopened = parseProjectFile(saved);
    expect(reopened.ok).toBe(true);
    if (!reopened.ok) throw new Error(reopened.error);
    expect(reopened.project.symbols).toEqual(VARIANTS);
    for (const invalid of [
      { kind: 'unknown-G1-symbol' },
      { x: SIZE.width + 1 },
      { scale: 0 },
      { rotation: 181 },
      { mirror: 'yes' },
    ]) {
      const file = JSON.parse(saved) as Record<string, unknown>;
      file['symbols'] = [{ ...VARIANTS[0], ...invalid }];
      expect(parseProjectFile(JSON.stringify(file)).ok).toBe(false);
    }
  });
});
