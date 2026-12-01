import type { Observable } from 'rxjs';
import { BiomeCode, TerrainCode } from '../map/catalog';
import { createMapProject, type MapProject } from '../map/map-project';
import {
  ProjectHistory,
  historyEntryBytes,
  type HistoryEntry,
} from '../map/project-history';
import { serializeProject } from '../map/project-file';
import type { MapTexture } from '../map/textures';
import { mapThemePalette } from '../map/themes';
import { EditorStore } from './editor-store';
import type { GenerationClient } from './generation-client';

type Look =
  | { mode: 'built-in'; png?: MapTexture; overrideLandTexture?: true }
  | { mode: 'manual'; color: string; png?: MapTexture; overrideLandTexture?: true }
  | { mode: 'png'; png: MapTexture; overrideLandTexture?: true };
type Edit =
  | { type: 'select'; mode: Look['mode'] }
  | { type: 'color'; color: string }
  | { type: 'install-png'; png: MapTexture }
  | { type: 'remove-png' };
interface LookChoice {
  biomeLooks(): Readonly<Partial<Record<BiomeCode, Look>>>;
  biomeLooksChanged: Observable<unknown>;
  setBiomeLook(project: MapProject, biome: BiomeCode, edit: Edit): boolean;
}
const replacementData =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAYAAACddGYaAAAAEUlEQVR4nGOIkrvUAMMMyBwAiDQKvdr5HGoAAAAASUVORK5CYII=';
const image = (name: string, data?: string): MapTexture => ({
  name,
  data:
    data ??
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==',
});

describe('T2 biome look project transactions', () => {
  let store: EditorStore;
  let choice: LookChoice;
  beforeEach(() => {
    store = new EditorStore();
    store.loadProject(createMapProject({ width: 128, height: 128 }));
    choice = store as unknown as LookChoice;
  });
  afterEach(() => {
    store.setGenerationClient(null);
    vi.restoreAllMocks();
  });

  function edit(biome: BiomeCode, value: Edit): void {
    expect(typeof choice.setBiomeLook, 'public undoable biome look edit').toBe(
      'function',
    );
    expect(choice.setBiomeLook(store.project, biome, value)).toBe(true);
  }
  const looks = () => Reflect.get(store.project.settings, 'biomeLooks') ?? {};

  it('T2 Manual starts at the current flat theme colour and committing it leaves cells and other biome choices untouched', () => {
    store.setTheme('parchment');
    const terrain = Array.from(store.project.terrain),
      biome = Array.from(store.project.biome);
    edit(BiomeCode.Forest, { type: 'select', mode: 'manual' });
    expect(choice.biomeLooks()[BiomeCode.Forest]).toEqual({
      mode: 'manual',
      color: mapThemePalette('parchment').biomeColors[BiomeCode.Forest],
    });
    edit(BiomeCode.Forest, { type: 'color', color: '#13579b' });
    edit(BiomeCode.Sand, { type: 'select', mode: 'manual' });
    expect(choice.biomeLooks()[BiomeCode.Forest]).toEqual({
      mode: 'manual',
      color: '#13579b',
    });
    expect(choice.biomeLooks()[BiomeCode.Sand]).toEqual({
      mode: 'manual',
      color: mapThemePalette('parchment').biomeColors[BiomeCode.Sand],
    });
    expect(Array.from(store.project.terrain)).toEqual(terrain);
    expect(Array.from(store.project.biome)).toEqual(biome);
  });

  it('T2 every committed selection colour replacement and inactive removal is one exact Undo and Redo step', () => {
    const a = image('First'),
      b = image('Replacement', replacementData);
    const snapshots = [serializeProject(store.project)];
    const changed = vi.fn();
    expect(typeof choice.setBiomeLook, 'public undoable biome look edit').toBe(
      'function',
    );
    const subscription = choice.biomeLooksChanged.subscribe(changed);
    for (const change of [
      { type: 'install-png', png: a },
      { type: 'install-png', png: b },
      { type: 'select', mode: 'manual' },
      { type: 'color', color: '#123456' },
      { type: 'remove-png' },
      { type: 'select', mode: 'built-in' },
    ] satisfies Edit[]) {
      const revision = store.documentRevision(),
        emissions = changed.mock.calls.length;
      edit(BiomeCode.Forest, change);
      expect(store.documentRevision()).toBe(revision + 1);
      expect(changed.mock.calls.length).toBe(emissions + 1);
      snapshots.push(serializeProject(store.project));
    }
    expect(
      choice.setBiomeLook(store.project, BiomeCode.Forest, {
        type: 'select',
        mode: 'built-in',
      }),
    ).toBe(false);
    for (let i = snapshots.length - 2; i >= 0; i--) {
      store.undo();
      expect(serializeProject(store.project)).toBe(snapshots[i]);
    }
    expect(store.canUndo()).toBe(false);
    for (let i = 1; i < snapshots.length; i++) {
      store.redo();
      expect(serializeProject(store.project)).toBe(snapshots[i]);
    }
    expect(store.canRedo()).toBe(false);
    const before = serializeProject(store.project);
    const stale = store.project;
    store.newProject();
    expect(
      choice.setBiomeLook(stale, BiomeCode.Forest, {
        type: 'install-png',
        png: a,
      }),
    ).toBe(false);
    expect(serializeProject(stale)).toBe(before);
    subscription.unsubscribe();
  });

  it('T2 imported replacement retention and selected or inactive removal isolate biomes and A2 textures', () => {
    store.setTexture(store.project, 'land', image('A2'));
    edit(BiomeCode.Sand, { type: 'install-png', png: image('Sand') });
    edit(BiomeCode.Forest, { type: 'install-png', png: image('Old') });
    const newPng = image('New', replacementData);
    edit(BiomeCode.Forest, { type: 'install-png', png: newPng });
    expect(choice.biomeLooks()[BiomeCode.Forest]).toEqual({
      mode: 'png',
      png: newPng,
    });
    edit(BiomeCode.Forest, { type: 'select', mode: 'built-in' });
    expect(choice.biomeLooks()[BiomeCode.Forest]).toEqual({
      mode: 'built-in',
      png: newPng,
      overrideLandTexture: true,
    });
    edit(BiomeCode.Forest, { type: 'select', mode: 'manual' });
    const manual = choice.biomeLooks()[BiomeCode.Forest];
    edit(BiomeCode.Forest, { type: 'remove-png' });
    expect(choice.biomeLooks()[BiomeCode.Forest]).toEqual({
      mode: 'manual',
      color:
        manual?.mode === 'manual' ? manual.color : 'missing Manual selection',
      overrideLandTexture: true,
    });
    store.undo();
    expect(choice.biomeLooks()[BiomeCode.Forest]).toEqual(manual);
    edit(BiomeCode.Forest, { type: 'select', mode: 'png' });
    edit(BiomeCode.Forest, { type: 'remove-png' });
    expect(
      choice.biomeLooks()[BiomeCode.Forest] ?? { mode: 'built-in' },
    ).toEqual({ mode: 'built-in', overrideLandTexture: true });
    expect(choice.biomeLooks()[BiomeCode.Sand]).toEqual({
      mode: 'png',
      png: image('Sand'),
    });
    expect(store.textures()).toEqual({ land: image('A2') });
  });

  it('T2 PNG history payloads consume the byte budget and evict an older entry without corrupting replay', () => {
    const before: Look = {
      mode: 'built-in',
      png: image('Inactive original'),
      overrideLandTexture: true,
    };
    const after: Look = {
      mode: 'png',
      png: image('Replacement', replacementData),
      overrideLandTexture: true,
    };
    const pushed = vi.spyOn(ProjectHistory.prototype, 'push');
    edit(BiomeCode.Forest, { type: 'select', mode: 'manual' });
    const small: HistoryEntry = pushed.mock.calls.at(-1)![0];
    edit(BiomeCode.Forest, { type: 'install-png', png: before.png! });
    edit(BiomeCode.Forest, { type: 'select', mode: 'built-in' });
    edit(BiomeCode.Forest, { type: 'install-png', png: after.png });
    const entry: HistoryEntry = pushed.mock.calls.at(-1)![0];
    expect(historyEntryBytes(entry)).toBeGreaterThan(historyEntryBytes(small));
    const largerData =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAYAAACddGYaAAAAJUlEQVR4AQEaAOX/AFoe0oBaHtKAWh7SgABaHtKAWh7SgFoe0oCINAq9N7d0fAAAAABJRU5ErkJggg==';
    const largerImage = JSON.parse(
      JSON.stringify(entry, (_key, value: unknown) =>
        value === after.png.data ? largerData : value,
      ),
    ) as HistoryEntry;
    const longerName = JSON.parse(
      JSON.stringify(entry, (_key, value: unknown) =>
        value === after.png.name ? `${after.png.name} extended` : value,
      ),
    ) as HistoryEntry;
    expect(historyEntryBytes(largerImage)).toBeGreaterThan(
      historyEntryBytes(entry),
    );
    expect(historyEntryBytes(longerName)).toBeGreaterThan(
      historyEntryBytes(entry),
    );
    const budget = historyEntryBytes(entry);
    expect(budget).toBeGreaterThan(0);
    const history = new ProjectHistory(100, budget);
    history.push({
      type: 'details-edit',
      field: 'title',
      before: '',
      after: 'Earlier title',
    });
    history.push(entry);
    Object.assign(store.project.settings, {
      biomeLooks: { [BiomeCode.Forest]: after },
    });
    history.undo(store.project);
    expect(looks()).toEqual({ [BiomeCode.Forest]: before });
    expect(history.canUndo).toBe(false);
    history.redo(store.project);
    expect(looks()).toEqual({ [BiomeCode.Forest]: after });
  });

  it('T2 New and successful Generate clear choices including a look-only same-size transaction while failure and cancellation preserve them', async () => {
    edit(BiomeCode.Forest, {
      type: 'install-png',
      png: image('Before Generate'),
    });
    store.setBiomeTextures(true);
    store.setSoftCoast(true);
    const saved = serializeProject(store.project);
    store.openGenerateDialog();
    store.closeGenerateDialog();
    expect(serializeProject(store.project)).toBe(saved);
    const project = store.project;
    store.setGenerationClient({
      generate: async () => ({
        columns: project.columns,
        rows: project.rows,
        terrain: project.terrain.slice(),
        biome: project.biome.slice(),
        symbols: [],
      }),
      dispose() {},
    });
    expect(
      await store.generateMapFromDialog(
        { seed: 7, style: 'islands', landAmount: 0.4, decorate: false },
        false,
      ),
    ).toBe('applied');
    expect(looks()).toEqual({});
    expect(store.biomeTextures()).toBe(true);
    expect(store.softCoast()).toBe(true);
    store.undo();
    expect(serializeProject(store.project)).toBe(saved);
    store.redo();
    expect(looks()).toEqual({});
    store.undo();
    store.setGenerationClient({
      generate: async () => {
        throw new Error('forced generation failure');
      },
      dispose() {},
    });
    await store.generateMapFromDialog(
      { seed: 7, style: 'islands', landAmount: 0.4, decorate: false },
      false,
    );
    expect(serializeProject(store.project)).toBe(saved);
    // A replaced project must not receive the result of a pending generation.
    let finish!: (
      value: Awaited<ReturnType<GenerationClient['generate']>>,
    ) => void;
    store.setGenerationClient({
      generate: () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
      dispose() {},
    });
    const pending = store.generateMapFromDialog(
      { seed: 9, style: 'islands', landAmount: 0.4, decorate: false },
      false,
    );
    store.newProject({ width: 128, height: 128 });
    const fresh = store.project;
    finish({
      columns: project.columns,
      rows: project.rows,
      terrain: project.terrain.slice(),
      biome: project.biome.slice(),
      symbols: [],
    });
    await pending;
    expect(store.project).toBe(fresh);
    expect(looks()).toEqual({});
    edit(BiomeCode.Forest, {
      type: 'install-png',
      png: image('Before resize'),
    });
    store.setGenerationClient({
      generate: async (request) => {
        const next = createMapProject({
          width: request.width,
          height: request.height,
        });
        next.terrain.fill(TerrainCode.Land);
        return {
          columns: next.columns,
          rows: next.rows,
          terrain: next.terrain,
          biome: next.biome,
          symbols: [],
        };
      },
      dispose() {},
    });
    expect(
      await store.generateMapFromDialog(
        { seed: 7, style: 'islands', landAmount: 0.4, decorate: false },
        false,
        { width: 256, height: 128 },
      ),
    ).toBe('applied');
    expect(looks()).toEqual({});
  });
});
