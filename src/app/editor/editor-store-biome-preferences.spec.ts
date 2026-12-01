import { BiomeCode, TerrainCode } from '../map/catalog';
import { createMapProject, type MapProject } from '../map/map-project';
import { serializeProject } from '../map/project-file';
import { EditorStore } from './editor-store';

type PreferenceEdit =
  | { type: 'select-built-in'; variant: 1 | 2 | 3 }
  | { type: 'randomise'; enabled: boolean }
  | { type: 'select'; mode: 'built-in' | 'manual' | 'png' }
  | { type: 'install-png'; png: { name: string; data: string } }
  | { type: 'remove-png' };
interface PreferenceEditor {
  setBiomeLook(
    project: MapProject,
    biome: BiomeCode,
    edit: PreferenceEdit,
  ): boolean;
}
interface LookView {
  mode: string;
  builtInVariant?: number;
  randomiseTexture?: boolean;
  png?: { name: string; data: string };
}
const png = {
  name: 'First texture',
  data: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==',
};

describe('T3 undoable biome preferences', () => {
  let store: EditorStore;
  let editor: PreferenceEditor;
  beforeEach(() => {
    store = new EditorStore();
    const project = createMapProject({ width: 128, height: 128 });
    project.terrain.fill(TerrainCode.Land);
    project.biome.fill(BiomeCode.Grass);
    store.loadProject(project);
    editor = store as unknown as PreferenceEditor;
  });
  afterEach(() => store.setGenerationClient(null));
  function choice(project: MapProject, biome: BiomeCode): LookView {
    const looks: Readonly<Partial<Record<BiomeCode, LookView>>> | undefined =
      project.settings.biomeLooks;
    return looks?.[biome] ?? { mode: 'built-in' };
  }
  function edit(biome: BiomeCode, value: PreferenceEdit): void {
    expect(
      editor.setBiomeLook(store.project, biome, value),
      JSON.stringify(value),
    ).toBe(true);
  }
  function remembered(biome: BiomeCode): void {
    expect(choice(store.project, biome)).toMatchObject({
      builtInVariant: 3,
      randomiseTexture: true,
      overrideLandTexture: true,
    });
  }

  it('T3 mode changes PNG replacement removal and the map toggle retain each biome preference without editing cells', () => {
    const terrain = store.project.terrain.slice(),
      biomes = store.project.biome.slice();
    edit(BiomeCode.Forest, { type: 'select-built-in', variant: 3 });
    edit(BiomeCode.Forest, { type: 'randomise', enabled: true });
    edit(BiomeCode.Sand, { type: 'select-built-in', variant: 2 });
    edit(BiomeCode.Forest, { type: 'select', mode: 'manual' });
    remembered(BiomeCode.Forest);
    const beforeRejected = serializeProject(store.project);
    expect(
      editor.setBiomeLook(store.project, BiomeCode.Forest, {
        type: 'randomise',
        enabled: false,
      }),
    ).toBe(false);
    expect(serializeProject(store.project)).toBe(beforeRejected);
    edit(BiomeCode.Forest, { type: 'install-png', png });
    remembered(BiomeCode.Forest);
    const replacement = { ...png, name: 'Replacement' };
    edit(BiomeCode.Forest, { type: 'install-png', png: replacement });
    remembered(BiomeCode.Forest);
    edit(BiomeCode.Forest, { type: 'select', mode: 'manual' });
    edit(BiomeCode.Forest, { type: 'remove-png' });
    expect(choice(store.project, BiomeCode.Forest).mode).toBe('manual');
    expect(choice(store.project, BiomeCode.Forest).png).toBeUndefined();
    remembered(BiomeCode.Forest);
    edit(BiomeCode.Forest, { type: 'install-png', png });
    edit(BiomeCode.Forest, { type: 'select-built-in', variant: 3 });
    expect(choice(store.project, BiomeCode.Forest).mode).toBe('built-in');
    edit(BiomeCode.Forest, { type: 'select', mode: 'png' });
    edit(BiomeCode.Forest, { type: 'remove-png' });
    expect(choice(store.project, BiomeCode.Forest)).toEqual({
      mode: 'built-in',
      builtInVariant: 3,
      randomiseTexture: true,
      overrideLandTexture: true,
    });
    store.setBiomeTextures(true);
    store.setBiomeTextures(false);
    remembered(BiomeCode.Forest);
    store.setBiomeTextures(true);
    remembered(BiomeCode.Forest);
    expect(choice(store.project, BiomeCode.Sand)).toEqual({
      mode: 'built-in',
      builtInVariant: 2,
      overrideLandTexture: true,
    });
    expect(store.project.terrain).toEqual(terrain);
    expect(store.project.biome).toEqual(biomes);
    store.selectTool('forest');
    store.setBrushRadius(store.project.cellSize);
    store.beginStroke({ x: 66, y: 66 });
    store.endStroke();
    expect(
      store.project.biome[
        Math.floor(66 / store.project.cellSize) * store.project.columns +
          Math.floor(66 / store.project.cellSize)
      ],
    ).toBe(BiomeCode.Forest);
    remembered(BiomeCode.Forest);
  });

  it('T3 each effective preference is one history step and None New and Generate preserve the existing lifecycle rules', async () => {
    expect(
      editor.setBiomeLook(store.project, BiomeCode.Forest, {
        type: 'select-built-in',
        variant: 1,
      }),
    ).toBe(false);
    expect(
      editor.setBiomeLook(store.project, BiomeCode.Forest, {
        type: 'randomise',
        enabled: false,
      }),
    ).toBe(false);
    const snapshots = [serializeProject(store.project)];
    for (const [biome, value] of [
      [BiomeCode.Forest, { type: 'select-built-in', variant: 2 }],
      [BiomeCode.Forest, { type: 'randomise', enabled: true }],
      [BiomeCode.None, { type: 'select-built-in', variant: 3 }],
      [BiomeCode.None, { type: 'randomise', enabled: true }],
    ] as const) {
      const revision = store.documentRevision();
      edit(biome, value);
      expect(store.documentRevision()).toBe(revision + 1);
      snapshots.push(serializeProject(store.project));
      expect(editor.setBiomeLook(store.project, biome, value)).toBe(false);
      expect(store.documentRevision()).toBe(revision + 1);
    }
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
    for (const invalid of [
      { type: 'select', mode: 'manual' },
      { type: 'install-png', png },
      { type: 'select', mode: 'png' },
    ] as const)
      expect(editor.setBiomeLook(store.project, BiomeCode.None, invalid)).toBe(
        false,
      );
    const saved = serializeProject(store.project),
      project = store.project;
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
    expect(store.project.settings.biomeLooks).toBeUndefined();
    store.undo();
    expect(serializeProject(store.project)).toBe(saved);
    store.redo();
    expect(store.project.settings.biomeLooks).toBeUndefined();
    store.undo();
    store.newProject({ width: 128, height: 128 });
    expect(store.project.settings.biomeLooks).toBeUndefined();
    expect(store.project.terrain.every((t) => t === TerrainCode.Sea)).toBe(
      true,
    );
    expect(
      editor.setBiomeLook(project, BiomeCode.None, {
        type: 'select-built-in',
        variant: 2,
      }),
    ).toBe(false);
  });
});
