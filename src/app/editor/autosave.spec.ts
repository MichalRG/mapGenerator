import { TestBed } from '@angular/core/testing';
import { createMapProject } from '../map/map-project';
import { serializeProject } from '../map/project-file';
import { Autosave, AUTOSAVE_DEBOUNCE_MS, AUTOSAVE_MAX_WAIT_MS, RESTORE_FAILED_PREFIX } from './autosave';
import { AUTOSAVE_STORAGE, IndexedDbAutosaveStorage, type AutosaveSnapshot, type AutosaveStorage } from './autosave-storage';
import { EditorStore } from './editor-store';
import type { ToolId } from './tools';

class MemoryStorage implements AutosaveStorage {
  snapshot: AutosaveSnapshot | null = null;
  readonly operations: string[] = [];

  async read(): Promise<AutosaveSnapshot | null> {
    return this.snapshot;
  }

  async write(snapshot: AutosaveSnapshot): Promise<void> {
    this.operations.push('write');
    this.snapshot = snapshot;
  }

  async clear(): Promise<void> {
    this.operations.push('clear');
    this.snapshot = null;
  }
}

class BrokenStorage implements AutosaveStorage {
  read(): Promise<AutosaveSnapshot | null> {
    throw new Error('no IndexedDB');
  }

  write(): Promise<void> {
    return Promise.reject(new Error('quota exceeded'));
  }

  clear(): Promise<void> {
    throw new Error('blocked');
  }
}


/** A minimal in-memory IDBFactory: one database, async success and complete callbacks. */
class FakeIdbFactory {
  readonly records = new Map<string, Map<IDBValidKey, unknown>>();

  open(): IDBOpenDBRequest {
    const records = this.records;
    const db = {
      objectStoreNames: { contains: (name: string) => records.has(name) },
      createObjectStore: (name: string) => records.set(name, new Map()),
      transaction: (name: string) => {
        const data = records.get(name)!;
        const transaction: Record<string, unknown> = {};
        const request = (run: () => unknown): IDBRequest => {
          const req = { result: run() } as unknown as IDBRequest;
          setTimeout(() => (transaction['oncomplete'] as () => void)());
          return req;
        };
        transaction['objectStore'] = () => ({
          get: (key: IDBValidKey) => request(() => data.get(key)),
          put: (value: unknown, key: IDBValidKey) => request(() => void data.set(key, value)),
          delete: (key: IDBValidKey) => request(() => void data.delete(key)),
        });
        return transaction;
      },
    };
    const open: Record<string, unknown> = { result: db };
    setTimeout(() => {
      if (!records.size) (open['onupgradeneeded'] as () => void)();
      (open['onsuccess'] as () => void)();
    });
    return open as unknown as IDBOpenDBRequest;
  }
}

function setup(storage: AutosaveStorage): { store: EditorStore; autosave: Autosave } {
  TestBed.configureTestingModule({
    providers: [EditorStore, Autosave, { provide: AUTOSAVE_STORAGE, useValue: storage }],
  });
  return { store: TestBed.inject(EditorStore), autosave: TestBed.inject(Autosave) };
}

function paint(store: EditorStore, x = 100, y = 100, tool: ToolId = 'land'): void {
  store.selectTool(tool);
  store.beginStroke({ x, y });
  store.endStroke();
  TestBed.tick();
}

function savedSnapshot(name: string): AutosaveSnapshot {
  const project = createMapProject();
  project.settings.name = name;
  return { name, savedAt: '2026-12-01T10:00:00.000Z', text: serializeProject(project) };
}

describe('Autosave', () => {
  let storage: MemoryStorage;

  beforeEach(() => {
    vi.useFakeTimers();
    storage = new MemoryStorage();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('writes the name, an ISO time and the serialized project 3 s after the last change', async () => {
    const { store, autosave } = setup(storage);
    await autosave.start();
    TestBed.tick();
    paint(store);
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS - 1);
    expect(storage.operations).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(storage.operations).toEqual(['write']);
    expect(storage.snapshot?.name).toBe(store.project.settings.name);
    expect(new Date(storage.snapshot!.savedAt).toISOString()).toBe(storage.snapshot!.savedAt);
    expect(storage.snapshot?.text).toBe(serializeProject(store.project));
  });

  it('writes within 30 s of the first unsaved change while edits continue every second', async () => {
    const { store, autosave } = setup(storage);
    await autosave.start();
    TestBed.tick();
    for (let second = 0; second < 40; second++) {
      const revision = store.documentRevision();
      paint(store, 100, 100, second % 2 === 0 ? 'land' : 'sea');
      expect(store.documentRevision()).toBeGreaterThan(revision);
      await vi.advanceTimersByTimeAsync(1_000);
      if (second === AUTOSAVE_MAX_WAIT_MS / 1_000 - 2) expect(storage.operations).toEqual([]);
      if (second === AUTOSAVE_MAX_WAIT_MS / 1_000 - 1) expect(storage.operations).toEqual(['write']);
    }
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS);
    expect(storage.operations).toEqual(['write', 'write']);
    expect(storage.snapshot?.text).toBe(serializeProject(store.project));
  });

  it('cancels the pending write and deletes the snapshot when the document is saved', async () => {
    const { store, autosave } = setup(storage);
    await autosave.start();
    TestBed.tick();
    paint(store);
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS);
    paint(store, 120, 120);
    expect(store.markDocumentSaved(store.documentRevision())).toBe(true);
    TestBed.tick();
    await vi.advanceTimersByTimeAsync(AUTOSAVE_MAX_WAIT_MS);
    expect(storage.operations).toEqual(['write', 'clear']);
    expect(storage.snapshot).toBeNull();
  });

  it('opens the recovery dialog for a stored snapshot and writes or deletes nothing until the choice', async () => {
    storage.snapshot = savedSnapshot('Isle of Mist');
    const { store, autosave } = setup(storage);
    await autosave.start();
    TestBed.tick();
    expect(store.recoveryDialogOpen()).toBe(true);
    expect(store.modalDialogOpen()).toBe(true);
    expect(autosave.snapshot()?.name).toBe('Isle of Mist');
    store.newProject();
    TestBed.tick();
    await vi.advanceTimersByTimeAsync(AUTOSAVE_MAX_WAIT_MS * 2);
    expect(storage.operations).toEqual([]);
    expect(storage.snapshot?.name).toBe('Isle of Mist');
  });

  it('restores the snapshot as an unsaved document and deletes it once saved', async () => {
    storage.snapshot = savedSnapshot('Isle of Mist');
    const { store, autosave } = setup(storage);
    await autosave.start();
    autosave.restore();
    TestBed.tick();
    expect(store.project.settings.name).toBe('Isle of Mist');
    expect(store.documentDirty()).toBe(true);
    expect(store.recoveryDialogOpen()).toBe(false);
    expect(autosave.snapshot()).toBeNull();
    expect(store.markDocumentSaved(store.documentRevision())).toBe(true);
    TestBed.tick();
    await vi.advanceTimersByTimeAsync(AUTOSAVE_MAX_WAIT_MS);
    expect(storage.operations).toEqual(['clear']);
    expect(storage.snapshot).toBeNull();
  });

  it('reports an unreadable snapshot, closes the dialog and deletes the snapshot', async () => {
    storage.snapshot = { name: 'Broken', savedAt: '2026-12-01T10:00:00.000Z', text: '{not json' };
    const { store, autosave } = setup(storage);
    const before = store.project;
    await autosave.start();
    autosave.restore();
    TestBed.tick();
    await vi.advanceTimersByTimeAsync(0);
    expect(store.recoveryDialogOpen()).toBe(false);
    expect(store.canvasMessage().startsWith(RESTORE_FAILED_PREFIX)).toBe(true);
    expect(store.canvasMessage().length).toBeGreaterThan(RESTORE_FAILED_PREFIX.length);
    expect(store.project).toBe(before);
    expect(store.documentDirty()).toBe(false);
    expect(storage.snapshot).toBeNull();
  });

  it('discards the snapshot and leaves the current map unchanged', async () => {
    storage.snapshot = savedSnapshot('Isle of Mist');
    const { store, autosave } = setup(storage);
    const before = store.project;
    await autosave.start();
    autosave.discard();
    TestBed.tick();
    await vi.advanceTimersByTimeAsync(0);
    expect(store.recoveryDialogOpen()).toBe(false);
    expect(store.project).toBe(before);
    expect(store.documentDirty()).toBe(false);
    expect(storage.operations).toEqual(['clear']);
    expect(storage.snapshot).toBeNull();
  });

  it('keeps the editor working without a dialog when storage throws or rejects', async () => {
    const { store, autosave } = setup(new BrokenStorage());
    await expect(autosave.start()).resolves.toBeUndefined();
    TestBed.tick();
    expect(store.recoveryDialogOpen()).toBe(false);
    paint(store);
    await vi.advanceTimersByTimeAsync(AUTOSAVE_MAX_WAIT_MS);
    store.markDocumentSaved(store.documentRevision());
    TestBed.tick();
    await vi.advanceTimersByTimeAsync(0);
    expect(store.documentDirty()).toBe(false);
  });

  it('treats a missing IndexedDB as an empty, failing storage', async () => {
    const missing = new IndexedDbAutosaveStorage(null);
    await expect(missing.read()).rejects.toThrow();
    const { store, autosave } = setup(missing);
    await autosave.start();
    TestBed.tick();
    expect(store.recoveryDialogOpen()).toBe(false);
  });

  it('flushes a pending write at once when the page is hidden or unloaded', async () => {
    const { store, autosave } = setup(storage);
    await autosave.start();
    TestBed.tick();
    window.dispatchEvent(new Event('pagehide'));
    await vi.advanceTimersByTimeAsync(0);
    expect(storage.operations).toEqual([]);
    paint(store);
    window.dispatchEvent(new Event('pagehide'));
    await vi.advanceTimersByTimeAsync(0);
    expect(storage.operations).toEqual(['write']);
    paint(store, 100, 100, 'sea');
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    try {
      document.dispatchEvent(new Event('visibilitychange'));
    } finally {
      delete (document as unknown as Record<string, unknown>)['visibilityState'];
    }
    await vi.advanceTimersByTimeAsync(0);
    expect(storage.operations).toEqual(['write', 'write']);
    expect(storage.snapshot?.text).toBe(serializeProject(store.project));
    await vi.advanceTimersByTimeAsync(AUTOSAVE_MAX_WAIT_MS);
    expect(storage.operations).toEqual(['write', 'write']);
  });

  it('stops listening for page hide after destroy', async () => {
    const { store, autosave } = setup(storage);
    await autosave.start();
    TestBed.tick();
    autosave.destroy();
    paint(store);
    window.dispatchEvent(new Event('pagehide'));
    await vi.advanceTimersByTimeAsync(AUTOSAVE_MAX_WAIT_MS);
    expect(storage.operations).toEqual([]);
  });

  it('does not rewrite a restored snapshot until the next edit', async () => {
    storage.snapshot = savedSnapshot('Isle of Mist');
    const stored = storage.snapshot;
    const { store, autosave } = setup(storage);
    await autosave.start();
    autosave.restore();
    TestBed.tick();
    await vi.advanceTimersByTimeAsync(AUTOSAVE_MAX_WAIT_MS * 2);
    expect(storage.operations).toEqual([]);
    expect(storage.snapshot).toBe(stored);
    paint(store);
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS);
    expect(storage.operations).toEqual(['write']);
  });

  it('round-trips a snapshot through IndexedDB and reads a cleared or malformed record as null', async () => {
    const factory = new FakeIdbFactory();
    const idb = new IndexedDbAutosaveStorage(factory as unknown as IDBFactory);
    const snapshot = savedSnapshot('Isle of Mist');
    // The fake fires its callbacks from real timers.
    vi.useRealTimers();
    expect(await idb.read()).toBeNull();
    await idb.write(snapshot);
    expect(await idb.read()).toEqual(snapshot);
    await idb.clear();
    expect(await idb.read()).toBeNull();
    factory.records.get('snapshots')!.set('current', { name: 'Broken', savedAt: 5, text: null });
    expect(await idb.read()).toBeNull();
  });

  it('clears its timers on destroy', async () => {
    const { store, autosave } = setup(storage);
    await autosave.start();
    TestBed.tick();
    paint(store);
    autosave.destroy();
    await vi.advanceTimersByTimeAsync(AUTOSAVE_MAX_WAIT_MS);
    expect(storage.operations).toEqual([]);
  });
});
