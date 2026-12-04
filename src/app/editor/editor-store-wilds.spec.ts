import { BiomeCode, TerrainCode } from '../map/catalog';
import { createMapProject, type MapProject } from '../map/map-project';
import { parseProjectFile, serializeProject } from '../map/project-file';
import { EditorStore, type MapGeneration } from './editor-store';
import type { GenerationClient, GenerationClientRequest } from './generation-client';
import { buildMapLayers, drawMapLayers, snapshotProject, type MapLayersContext } from './png-export';

/**
 * The Wilds brush in the store: strokes over Land only as one undo step, the Mode and Style choices,
 * Brush paint mode only, the Land lock, terrain changes and generation clearing Wilds, New and Open,
 * and every export drawing them. The map is 64 x 48 units (16 x 12 cells): columns 0 to 7 Grass land,
 * 8 to 15 Sea. The brush covers the whole map, so one press paints everything.
 */

const CENTRE = { x: 32, y: 24 };
const COLUMNS = 16;

function fixture(): MapProject {
  const project = createMapProject({ width: 64, height: 48 });
  for (let i = 0; i < project.terrain.length; i++) {
    if (i % COLUMNS < 8) {
      project.terrain[i] = TerrainCode.Land;
      project.biome[i] = BiomeCode.Grass;
    }
  }
  return project;
}

const isLand = (project: MapProject, i: number): boolean => project.terrain[i] === TerrainCode.Land;

async function flush(): Promise<void> {
  for (let i = 0; i < 20; i++) await Promise.resolve();
}

describe('EditorStore Wilds brush', () => {
  let store: EditorStore;

  beforeEach(() => {
    store = new EditorStore();
    store.loadProject(fixture());
    store.setBrushRadius(256);
  });

  function stroke(tool: Parameters<EditorStore['selectTool']>[0] = 'wilds'): void {
    store.selectTool(tool);
    store.beginStroke(CENTRE);
    store.extendStroke({ x: 30, y: 20 });
    store.endStroke();
  }

  it('paints the chosen style on Land only, keeps the biome and makes one undo step', () => {
    const biome = store.project.biome.slice();
    store.setWildsStyle(2);
    stroke();
    const wilds = store.project.wilds!;
    for (let i = 0; i < wilds.length; i++) expect(wilds[i], `cell ${i}`).toBe(isLand(store.project, i) ? 2 : 0);
    expect(store.project.biome).toEqual(biome);
    expect(store.canUndo()).toBe(true);
    store.undo();
    expect(store.project.wilds).toBeUndefined();
    expect(store.canUndo()).toBe(false);
    store.redo();
    expect(store.project.wilds?.[0]).toBe(2);
  });

  it('erases painted cells in Erase mode, whatever the style', () => {
    stroke();
    store.setWildsMode('erase');
    store.setWildsStyle(3);
    stroke();
    expect(store.project.wilds).toBeUndefined();
    store.undo();
    expect(store.project.wilds?.[0]).toBe(1);
  });

  it('ignores invalid Mode and Style values', () => {
    store.setWildsMode('paint');
    store.setWildsStyle(4);
    store.setWildsStyle('0');
    expect(store.wildsMode()).toBe('add');
    expect(store.wildsStyle()).toBe(1);
    store.setWildsStyle('3');
    expect(store.wildsStyle()).toBe(3);
  });

  it('paints with the brush even while Paint mode is Bucket fill', () => {
    store.setPaintMode('bucket');
    store.selectTool('wilds');
    expect(store.bucketFillActive()).toBe(false);
    store.fillAt(CENTRE);
    expect(store.project.wilds).toBeUndefined();
    stroke();
    expect(store.project.wilds?.[0]).toBe(1);
    store.selectTool('grass');
    expect(store.bucketFillActive()).toBe(true);
  });

  it('is blocked by the Land lock like a biome brush', () => {
    expect(store.setLayerLocked('land', true)).toBe(true);
    stroke();
    expect(store.project.wilds).toBeUndefined();
    expect(store.canUndo()).toBe(false);
    expect(store.statusText()).toContain('Land layer locked');
  });

  it('clears Wilds under a Sea stroke in the same undo step', () => {
    stroke();
    store.setBrushRadius(4);
    store.selectTool('sea');
    store.beginStroke({ x: 2, y: 2 });
    store.endStroke();
    expect(store.project.terrain[0]).toBe(TerrainCode.Sea);
    expect(store.project.wilds![0]).toBe(0);
    store.undo();
    expect(store.project.terrain[0]).toBe(TerrainCode.Land);
    expect(store.project.wilds![0]).toBe(1);
  });

  it('shows the Wilds status text', () => {
    store.selectTool('wilds');
    expect(store.statusText()).toBe('Wilds brush: Tufts and dust · Size 256');
    store.setWildsMode('erase');
    expect(store.statusText()).toBe('Wilds brush: Erase · Size 256');
  });

  it('clears Wilds on New and loads them on Open', () => {
    stroke();
    const text = serializeProject(store.project);
    store.newProject();
    expect(store.project.wilds).toBeUndefined();
    const parsed = parseProjectFile(text);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) store.loadProject(parsed.project);
    expect(store.project.wilds?.[0]).toBe(1);
  });

  it('clears Wilds where a generation leaves no Land, within its undo step', async () => {
    stroke();
    const pending: { resolve(value: unknown): void }[] = [];
    const client = {
      generate: (_: GenerationClientRequest) => new Promise((resolve) => pending.push({ resolve })),
      dispose: () => undefined,
    } as unknown as GenerationClient;
    const gen = store as unknown as MapGeneration;
    gen.setGenerationClient(client);
    const outcome = gen.generateMap({ seed: 1, style: 'islands', landAmount: 0.4, decorate: false });
    await flush();
    const p = store.project;
    const terrain = p.terrain.slice();
    const biome = p.biome.slice();
    // Cell 0 turns to Sea; cell 1 stays Land.
    terrain[0] = TerrainCode.Sea;
    biome[0] = BiomeCode.None;
    pending[0].resolve({ columns: p.columns, rows: p.rows, terrain, biome, symbols: [] });
    expect(await outcome).toBe('applied');
    expect(store.project.wilds![0]).toBe(0);
    expect(store.project.wilds![1]).toBe(1);
    store.undo();
    expect(store.project.terrain[0]).toBe(TerrainCode.Land);
    expect(store.project.wilds![0]).toBe(1);
  });
});

describe('Wilds in exports', () => {
  function recording(): { ctx: MapLayersContext; log: string[] } {
    const log: string[] = [];
    const target: Record<string, unknown> = {};
    const ctx = new Proxy(target, {
      get(_, key: string) {
        if (key in target) return target[key];
        return (...args: unknown[]) => {
          log.push(`${key}(${args.join(',')})`);
          return { setTransform: () => undefined };
        };
      },
      set(_, key: string, value: unknown) {
        log.push(`${key}=${String(value)}`);
        return true;
      },
    });
    return { ctx: ctx as unknown as MapLayersContext, log };
  }

  for (const theme of ['coloured', 'parchment'] as const) {
    it(`draws the dust and tufts through the shared export drawing (${theme})`, () => {
      const project = fixture();
      project.wilds = new Uint8Array(project.terrain.length).map((_, i) => (isLand(project, i) ? 1 : 0));
      const snapshot = snapshotProject(project);
      expect(snapshot.wilds).not.toBe(project.wilds);
      const { ctx, log } = recording();
      drawMapLayers(ctx, { project: snapshot, theme, visibility: null, lookup: null, loaded: null, ...buildMapLayers(snapshot, theme) });
      const dust = theme === 'coloured' ? '78,71,43' : '107,86,56';
      expect(log.some((entry) => entry.includes(`rgba(${dust},`))).toBe(true);
      const plain = recording();
      const bare = fixture();
      drawMapLayers(plain.ctx, { project: bare, theme, visibility: null, lookup: null, loaded: null, ...buildMapLayers(bare, theme) });
      expect(plain.log.some((entry) => entry.includes(`rgba(${dust},`))).toBe(false);
    });
  }
});
