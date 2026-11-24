import type { Signal } from '@angular/core';
import { BiomeCode as B, TerrainCode as T } from '../map/catalog';
import type { Point } from '../map/coordinates';
import {
  CELL_SIZE,
  createMapProject,
  MAX_MAP_DIMENSION,
  type MapProject,
} from '../map/map-project';
import { parseProjectFile, serializeProject } from '../map/project-file';
import { ProjectHistory } from '../map/project-history';
import { EditorStore } from './editor-store';
import { ALL_TOOLS } from './tools';

interface BucketEditor {
  readonly paintMode: Signal<'brush' | 'bucket'>;
  setPaintMode(input: unknown): void;
  fillAt(point: Point): void;
}

function bucket(store: EditorStore): BucketEditor {
  const api = store as unknown as BucketEditor;
  expect(
    typeof api.setPaintMode,
    'F1 exposes the session paint-mode preference',
  ).toBe('function');
  expect(typeof api.paintMode).toBe('function');
  expect(typeof api.fillAt, 'F1 exposes the single-click edit').toBe(
    'function',
  );
  return api;
}

function setup(project = createMapProject({ width: 64, height: 48 })) {
  const store = new EditorStore();
  store.loadProject(project);
  const api = bucket(store);
  api.setPaintMode('bucket');
  return { store, api };
}

function snapshot(store: EditorStore) {
  return {
    terrain: store.project.terrain.slice(),
    biome: store.project.biome.slice(),
    revision: store.documentRevision(),
    dirty: store.documentDirty(),
    undo: store.canUndo(),
    redo: store.canRedo(),
  };
}

function stroke(store: EditorStore, point = { x: 8, y: 8 }) {
  store.beginStroke(point);
  store.endStroke();
}

function expectBytes(
  p: MapProject,
  expected: { terrain: Uint8Array; biome: Uint8Array },
): void {
  expect(p.terrain.length).toBe(expected.terrain.length);
  expect(p.biome.length).toBe(expected.biome.length);
  expect(p.terrain.every((t, i) => t === expected.terrain[i])).toBe(true);
  expect(p.biome.every((b, i) => b === expected.biome[i])).toBe(true);
}

describe('F1 Bucket editor transactions', () => {
  afterEach(() => vi.restoreAllMocks());

  it('F1 mode is validated session state retained across tools New Open and both Generate size paths', async () => {
    const store = new EditorStore(),
      api = bucket(store);
    expect(api.paintMode()).toBe('brush');
    store.loadProject(createMapProject({ width: 64, height: 48 }));
    store.setBrushRadius(CELL_SIZE);
    stroke(store);
    store.selectTool('water');
    stroke(store, { x: 40, y: 32 });
    store.undo();
    store.markDocumentSaved(store.documentRevision());
    const before = snapshot(store),
      saved = serializeProject(store.project);
    expect(before.undo && before.redo).toBe(true);
    for (const mode of ['bucket', 'brush', 'bucket']) api.setPaintMode(mode);
    for (const invalid of [
      '',
      'Bucket',
      'fill',
      null,
      undefined,
      {},
      1,
      '__proto__',
    ]) {
      api.setPaintMode(invalid);
      expect(api.paintMode()).toBe('bucket');
    }
    expect(snapshot(store)).toEqual(before);
    expect(serializeProject(store.project)).toBe(saved);
    for (const tool of ALL_TOOLS) {
      store.selectTool(tool.id);
      expect(api.paintMode()).toBe('bucket');
    }
    store.newProject({ width: 68, height: 52 });
    expect(api.paintMode()).toBe('bucket');
    const parsed = parseProjectFile(saved);
    if (!parsed.ok) throw new Error(parsed.error);
    store.loadProject(parsed.project);
    expect(api.paintMode()).toBe('bucket');
    store.setGenerationClient({
      generate: async (request) => {
        const p = createMapProject({
          width: request.width,
          height: request.height,
        });
        return {
          columns: p.columns,
          rows: p.rows,
          terrain: p.terrain,
          biome: p.biome,
          symbols: [],
        };
      },
      dispose() {},
    });
    try {
      for (const size of [
        { width: store.project.width, height: store.project.height },
        { width: 73, height: 57 },
      ]) {
        expect(
          await store.generateMapFromDialog(
            { seed: 17, style: 'islands', landAmount: 0.6, decorate: false },
            false,
            size,
          ),
        ).toBe('applied');
        expect({
          width: store.project.width,
          height: store.project.height,
        }).toEqual(size);
        expect(api.paintMode()).toBe('bucket');
      }
    } finally {
      store.setGenerationClient(null);
    }
  });

  it('F1 fills respect both terrain area locks but not visibility or unrelated area locks', () => {
    for (const target of ['land', 'water', 'sea', 'snow'] as const) {
      for (const source of [T.Sea, T.Water, T.Land]) {
        for (const locked of [null, 'land', 'water'] as const) {
          const p = createMapProject({ width: 16, height: 12 });
          p.terrain.fill(source);
          p.biome.fill(source === T.Land ? B.Forest : B.None);
          const { store, api } = setup(p);
          if (locked) store.setLayerLocked(locked, true);
          store.setLayerVisible('land', false);
          store.setLayerVisible('water', false);
          store.selectTool(target);
          const before = snapshot(store);
          const nextTerrain =
            target === 'land'
              ? T.Land
              : target === 'water'
                ? T.Water
                : target === 'sea'
                  ? T.Sea
                  : source;
          const nextBiome =
            target === 'snow'
              ? source === T.Land
                ? B.Snow
                : B.None
              : nextTerrain === T.Land
                ? source === T.Land
                  ? B.Forest
                  : B.Grass
                : B.None;
          const area = (terrain: number) =>
            terrain === T.Land ? 'land' : 'water';
          const blocked =
            area(source) === locked || area(nextTerrain) === locked;
          api.fillAt({ x: 1, y: 1 });
          expect(
            p.terrain.every((t) => t === (blocked ? source : nextTerrain)),
          ).toBe(true);
          expect(
            p.biome.every((b) => b === (blocked ? before.biome[0] : nextBiome)),
          ).toBe(true);
        }
      }
    }
  });

  it('F1 every no-op preserves clean and dirty checkpoints all history and raster notifications with Redo available', () => {
    for (const clean of [true, false]) {
      for (const reason of [
        'matching',
        'locked',
        'invalid',
        'non-land',
      ] as const) {
        const { store, api } = setup();
        api.setPaintMode('brush');
        store.setBrushRadius(CELL_SIZE);
        stroke(store);
        const first = {
          terrain: store.project.terrain.slice(),
          biome: store.project.biome.slice(),
        };
        store.selectTool('water');
        stroke(store, { x: 40, y: 32 });
        store.undo();
        if (reason === 'locked') store.setLayerLocked('land', true);
        if (clean) store.markDocumentSaved(store.documentRevision());
        expect(store.documentDirty()).toBe(!clean);
        expect(store.canRedo()).toBe(true);
        if (reason === 'matching') store.selectTool('land');
        if (reason === 'locked' || reason === 'invalid')
          store.selectTool('water');
        if (reason === 'non-land') store.selectTool('snow');
        api.setPaintMode('bucket');
        const before = snapshot(store);
        const changed = vi.fn(),
          subscription = store.regionChanged.subscribe(changed);
        try {
          const points =
            reason === 'invalid'
              ? [
                  { x: -1, y: 1 },
                  { x: store.project.width, y: 1 },
                  { x: 1, y: store.project.height },
                  { x: NaN, y: 1 },
                  { x: 1, y: Infinity },
                  { x: -Infinity, y: 1 },
                ]
              : [reason === 'non-land' ? { x: 60, y: 44 } : { x: 8, y: 8 }];
          points.forEach((p) => api.fillAt(p));
          expect(snapshot(store)).toEqual(before);
          expect(changed).not.toHaveBeenCalled();
        } finally {
          subscription.unsubscribe();
        }
        store.redo();
        expect(
          store.project.terrain.some((t, i) => t !== first.terrain[i]),
        ).toBe(true);
        store.undo();
        expectBytes(store.project, first);
        if (reason === 'locked') store.setLayerLocked('land', false);
      }
    }
  });

  it('F1 fill is one atomic edit between ordinary strokes with exactly one dirty revision and final raster event', () => {
    const { store, api } = setup();
    api.setPaintMode('brush');
    store.setBrushRadius(CELL_SIZE);
    stroke(store);
    const before = snapshot(store);
    store.selectTool('water');
    api.setPaintMode('bucket');
    const events: ReturnType<typeof snapshot>[] = [];
    const subscription = store.regionChanged.subscribe(() => {
      events.push(snapshot(store));
      expect(store.strokeActive()).toBe(false);
    });
    try {
      api.fillAt({ x: 60, y: 44 });
      expect(events).toHaveLength(1);
      expect(store.documentRevision()).toBe(before.revision + 1);
      expect(store.documentDirty()).toBe(true);
      const filled = snapshot(store);
      expect(events[0]).toEqual(filled);
      expect(filled.terrain.some((t) => t === T.Water)).toBe(true);
      subscription.unsubscribe();
      api.setPaintMode('brush');
      store.selectTool('snow');
      stroke(store);
      const last = snapshot(store);
      expect(last.biome.some((b) => b === B.Snow)).toBe(true);
      store.undo();
      expectBytes(store.project, filled);
      store.undo();
      expectBytes(store.project, before);
      expect(store.canUndo()).toBe(true);
      store.redo();
      expectBytes(store.project, filled);
      store.redo();
      expectBytes(store.project, last);
      expect(store.canRedo()).toBe(false);
    } finally {
      subscription.unsubscribe();
    }
  });

  it('F1 whole largest-grid terrain and biome fills each retain one exact reversible history entry', () => {
    for (const target of ['land', 'snow'] as const) {
      const p = createMapProject({
        width: MAX_MAP_DIMENSION,
        height: MAX_MAP_DIMENSION,
      });
      if (target === 'snow') {
        p.terrain.fill(T.Land);
        p.biome.fill(B.Forest);
      }
      const { store, api } = setup(p);
      store.selectTool(target);
      const before = { terrain: p.terrain.slice(), biome: p.biome.slice() };
      api.fillAt({ x: p.width - 0.5, y: p.height - 0.5 });
      expect(p.terrain.every((t) => t === T.Land)).toBe(true);
      expect(
        p.biome.every((b) => b === (target === 'land' ? B.Grass : B.Snow)),
      ).toBe(true);
      expect(store.documentDirty()).toBe(true);
      expect(store.canUndo()).toBe(true);
      const after = { terrain: p.terrain.slice(), biome: p.biome.slice() };
      store.undo();
      expectBytes(p, before);
      expect(store.canUndo()).toBe(false);
      expect(store.canRedo()).toBe(true);
      store.redo();
      expectBytes(p, after);
      expect(store.canRedo()).toBe(false);
    }
  }, 30000);

  it('F1 recoverable history failure leaves the fill uncommitted preserves Redo and reports the editor error', () => {
    const { store, api } = setup();
    api.setPaintMode('brush');
    store.setBrushRadius(CELL_SIZE);
    stroke(store);
    store.selectTool('water');
    stroke(store, { x: 40, y: 32 });
    store.undo();
    store.markDocumentSaved(store.documentRevision());
    api.setPaintMode('bucket');
    expect(store.canvasMessage()).toBe('');
    const before = snapshot(store);
    const changed = vi.fn(),
      subscription = store.regionChanged.subscribe(changed);
    const failure = vi
      .spyOn(ProjectHistory.prototype, 'push')
      .mockImplementationOnce(() => {
        throw new RangeError('F1 test allocation failure');
      });
    try {
      expect(() => api.fillAt({ x: 60, y: 44 })).not.toThrow();
      expect(failure).toHaveBeenCalledTimes(1);
      expect(snapshot(store)).toEqual(before);
      expect(changed).not.toHaveBeenCalled();
      expect(store.canvasMessage().trim()).not.toBe('');
      store.redo();
      expect(store.canRedo()).toBe(false);
      expect(store.project.terrain.some((t) => t === T.Water)).toBe(true);
    } finally {
      subscription.unsubscribe();
    }
  });

  it('F1 direct fill calls are excluded outside Bucket mode during modals or during an active stroke', () => {
    const { store, api } = setup();
    const rejected = () => {
      const before = snapshot(store),
        changed = vi.fn();
      const subscription = store.regionChanged.subscribe(changed);
      try {
        api.fillAt({ x: 60, y: 44 });
        expect(snapshot(store)).toEqual(before);
        expect(changed).not.toHaveBeenCalled();
      } finally {
        subscription.unsubscribe();
      }
    };
    api.setPaintMode('brush');
    rejected();
    api.setPaintMode('bucket');
    store.openExportDialog();
    expect(store.modalDialogOpen()).toBe(true);
    rejected();
    store.closeExportDialog();
    api.setPaintMode('brush');
    store.setBrushRadius(CELL_SIZE);
    stroke(store);
    store.beginStroke({ x: 8, y: 8 });
    api.setPaintMode('bucket');
    expect(store.strokeActive()).toBe(true);
    rejected();
    store.endStroke();
    store.selectTool('pan');
    rejected();
  });

  it('F1 legacy Open and filled Save Open preserve raster bytes without adding mode or changing file versions', () => {
    const source = createMapProject({ width: 64, height: 48 });
    const file = JSON.parse(serializeProject(source));
    for (const version of [1, 2, 3, 4]) {
      const legacy = { ...file, version };
      if (version < 3) delete legacy.regions;
      const parsed = parseProjectFile(JSON.stringify(legacy));
      expect(parsed.ok, `legacy version ${version}`).toBe(true);
      if (!parsed.ok) throw new Error(parsed.error);
      const { store, api } = setup(parsed.project);
      api.fillAt({ x: 1, y: 1 });
      store.selectTool('snow');
      api.fillAt({ x: 1, y: 1 });
      expect(store.project.biome.every((b) => b === B.Snow)).toBe(true);
      const saved = serializeProject(store.project),
        savedObject = JSON.parse(saved);
      expect(savedObject.version).toBe(file.version);
      expect(Object.keys(savedObject)).toEqual(Object.keys(file));
      expect(Object.keys(savedObject.settings)).toEqual(
        Object.keys(file.settings),
      );
      const reopened = parseProjectFile(saved);
      if (!reopened.ok) throw new Error(reopened.error);
      expectBytes(reopened.project, store.project);
      const corrupt = { ...savedObject, columns: savedObject.columns + 1 };
      expect(parseProjectFile(JSON.stringify(corrupt)).ok).toBe(false);
      const invalidBiome = { ...savedObject, terrain: file.terrain };
      expect(parseProjectFile(JSON.stringify(invalidBiome)).ok).toBe(false);
    }
  });
});
