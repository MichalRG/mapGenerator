import { BiomeCode, TerrainCode } from '../map/catalog';
import { createMapProject } from '../map/map-project';
import { serializeProject } from '../map/project-file';
import { isSymbolKind, MAX_SYMBOLS, type PlacedSymbol } from '../map/symbols';
import { EditorStore } from './editor-store';
import type { GenerationClientRequest } from './generation-client';

const size = { width: 512, height: 512 };
const options = { seed: 42, style: 'pangaea', landAmount: 0.7, decorate: true } as const;
function symbol(kind: string, index = 0): PlacedSymbol {
  expect(isSymbolKind(kind), `registered generation kind ${kind}`).toBe(true);
  if (!isSymbolKind(kind)) throw new Error(`Missing S4 generation kind ${kind}`);
  return { kind, x: 20 + index * 30, y: 30, scale: 1 };
}
function setup(retained: number) {
  const store = new EditorStore();
  const project = createMapProject(size);
  project.symbols = Array.from({ length: retained }, (_, i) => symbol('oasis', i));
  store.loadProject(project);
  const calls: { request: GenerationClientRequest; resolve(value: unknown): void }[] = [];
  store.setGenerationClient({
    generate: (request) => new Promise((resolve) => calls.push({ request, resolve })),
    dispose: () => undefined,
  });
  return { store, calls };
}
function result(target = size) {
  const project = createMapProject(target);
  project.terrain.fill(TerrainCode.Land);
  project.biome.fill(BiomeCode.Sand);
  return { columns: project.columns, rows: project.rows,
    terrain: project.terrain, biome: project.biome,
    symbols: [symbol('mountain'), symbol('ship', 1), symbol('oasis', 2),
      symbol('desert-bush', 3), symbol('oasis', 4), symbol('oasis', 5), symbol('desert-bush', 6)] };
}

describe('S4 Generate apply semantics', () => {
  it('S4 Generate counts retained and pending oases before capacity and preserves locks replacement and atomic history', async () => {
    for (const count of [0, 1, 2, 4]) {
      for (const keep of [false, true]) {
        const { store, calls } = setup(count);
        const before = serializeProject(store.project);
        const old = store.project.symbols.map((record) => ({ ...record }));
        const pending = store.generateMapFromDialog(options, keep);
        const generated = result();
        calls.at(-1)!.resolve(generated);
        expect(await pending).toBe('applied');
        let allowance = Math.max(0, 2 - (keep ? count : 0));
        const accepted = generated.symbols.filter((record) => !['oasis'].includes(record.kind) || allowance-- > 0);
        expect(store.project.symbols).toEqual([...(keep ? old : []), ...accepted]);
        const after = serializeProject(store.project);
        store.undo();
        expect(serializeProject(store.project)).toBe(before);
        expect(store.canUndo()).toBe(false);
        store.redo();
        expect(serializeProject(store.project)).toBe(after);
        const again = store.generateMapFromDialog(options, true);
        calls.at(-1)!.resolve(result());
        expect(await again).toBe('applied');
        expect(store.project.symbols.filter((record) => ['oasis'].includes(record.kind))).toHaveLength(keep && count > 2 ? count : 2);
      }
    }
    for (const layer of ['land', 'water', 'symbols']) {
      const { store, calls } = setup(1);
      const before = serializeProject(store.project);
      store.setLayerLocked(layer, true);
      expect(await store.generateMapFromDialog(options, true)).toBe('locked');
      expect(calls).toEqual([]);
      store.setLayerLocked(layer, false);
      const pending = store.generateMapFromDialog(options, true);
      store.setLayerLocked(layer, true);
      const locked = serializeProject(store.project);
      calls.at(-1)!.resolve(result());
      expect(await pending).toBe('locked');
      expect(serializeProject(store.project)).toBe(locked);
      expect(store.canUndo()).toBe(false);
      store.setLayerLocked(layer, false);
      expect(serializeProject(store.project)).toBe(before);
    }
    for (const room of [1, 3, 5]) {
      const { store, calls } = setup(2);
      store.project.symbols.push(...Array.from({ length: MAX_SYMBOLS - room - 2 }, () => symbol('mountain')));
      const prefix = store.project.symbols.map((record) => ({ ...record }));
      const pending = store.generateMapFromDialog(options, true);
      calls.at(-1)!.resolve(result());
      expect(await pending).toBe('applied');
      const nonOases = result().symbols.filter((record) => !['oasis'].includes(record.kind));
      expect(store.project.symbols).toEqual([...prefix, ...nonOases.slice(0, room)]);
      expect(store.generationMessage()).toBe(room < nonOases.length
        ? 'Map generated without some decorations: the map already has 10000 symbols.'
        : '');
    }
    const resized = setup(4);
    const target = { width: 768, height: 512 };
    const pendingResize = resized.store.generateMapFromDialog(options, true, target);
    resized.calls.at(-1)!.resolve(result(target));
    expect(await pendingResize).toBe('applied');
    expect(resized.store.project.symbols.filter((record) => ['oasis'].includes(record.kind))).toHaveLength(2);
    expect(resized.store.canUndo()).toBe(false);
    const draft = setup(1);
    draft.store.selectTool('place-symbol');
    draft.store.selectSymbolKind(symbol('oasis').kind);
    draft.store.setSymbolPlacementMode('scatter');
    draft.store.setScatterOnlyOnLand(false);
    draft.store.setScatterRadius(4);
    draft.store.setScatterDensity(1);
    const pendingDraft = draft.store.generateMapFromDialog(options, true);
    expect(draft.store.beginScatterStroke({ x: 256, y: 256 })).toBe(true);
    expect(draft.store.project.symbols.filter((record) => ['oasis'].includes(record.kind))).toHaveLength(2);
    draft.calls.at(-1)!.resolve(result());
    expect(await pendingDraft).toBe('applied');
    expect(draft.store.project.symbols.filter((record) => ['oasis'].includes(record.kind))).toHaveLength(2);
    draft.store.setSymbolPlacementMode('single');
    draft.store.placeSymbol({ x: 300, y: 300 });
    expect(draft.store.project.symbols.filter((record) => ['oasis'].includes(record.kind))).toHaveLength(3);
  }, 120000);

  it('S4 Generate counts retained 3D oases toward the same quota as 2D oases', async () => {
    const isOasis = (record: PlacedSymbol) => record.kind === 'oasis' || record.kind === 'iso-oasis';
    for (const retained of [['iso-oasis'], ['oasis', 'iso-oasis'], ['iso-oasis', 'iso-oasis']]) {
      for (const generatedKind of ['oasis', 'iso-oasis']) {
        const { store, calls } = setup(0);
        store.project.symbols = retained.map((kind, i) => symbol(kind, i));
        const old = store.project.symbols.map((record) => ({ ...record }));
        const pending = store.generateMapFromDialog(options, true);
        const generated = result();
        generated.symbols = generated.symbols.map((record) =>
          record.kind === 'oasis' ? { ...record, kind: generatedKind as PlacedSymbol['kind'] } : record);
        calls.at(-1)!.resolve(generated);
        expect(await pending).toBe('applied');
        let allowance = Math.max(0, 2 - retained.length);
        const accepted = generated.symbols.filter((record) => !isOasis(record) || allowance-- > 0);
        expect(store.project.symbols, `${retained.join('+')} kept, ${generatedKind} generated`)
          .toEqual([...old, ...accepted]);
        expect(store.project.symbols.filter(isOasis)).toHaveLength(2);
      }
    }
  });
});
