import type { Subscription } from 'rxjs';
import { MAX_ICONS, MAX_ICON_DATA_TOTAL, type IconData, type MapAsset } from '../map/assets';
import { TerrainCode } from '../map/catalog';
import { createMapProject, type MapProject } from '../map/map-project';
import { parseProjectFile, serializeProject } from '../map/project-file';
import { CUSTOM_SYMBOL_KIND, MAX_SYMBOLS, type PlacedSymbol } from '../map/symbols';
import { EditorStore, type GenerateKeepChoice, type IconChoice, type MapGeneration } from './editor-store';
import type { GenerationClient, GenerationClientRequest } from './generation-client';

/**
 * A1 T10 (AC9, AC12 to AC15, AC23): the store's icon choice. New members are reached through the
 * exported IconChoice interface and a cast. Custom symbols are built through an unknown cast.
 */

const pngData = (n: number): string =>
  'data:image/png;base64,' + btoa(String.fromCharCode(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, n));
const icon = (name: string, n = 1): IconData => ({ name, data: pngData(n) });
const custom = (asset: string, x: number, y: number, scale = 1): PlacedSymbol =>
  ({ kind: CUSTOM_SYMBOL_KIND, asset, x, y, scale }) as unknown as PlacedSymbol;
const assetOf = (s: PlacedSymbol | undefined): unknown => (s as unknown as { asset?: unknown } | undefined)?.asset;
const slotOf = (p: MapProject): MapAsset[] | undefined => (p as unknown as { assets?: MapAsset[] }).assets;

class FakeClient {
  readonly calls: { resolve(value: unknown): void }[] = [];
  readonly generate = vi.fn((_request: GenerationClientRequest): Promise<unknown> => {
    return new Promise((resolve) => {
      this.calls.push({ resolve });
    });
  });
  readonly dispose = vi.fn();
}

describe('EditorStore icon choice', () => {
  let store: EditorStore;
  let icons: IconChoice;
  const subscriptions: Subscription[] = [];

  beforeEach(() => {
    store = new EditorStore();
    icons = store as unknown as IconChoice;
    store.selectTool('place-symbol');
  });

  afterEach(() => {
    for (const s of subscriptions.splice(0)) s.unsubscribe();
    vi.restoreAllMocks();
  });

  describe('addIcons', () => {
    it('appends icons with ids icon-1, icon-2 and so on, in order, and makes the first one active', () => {
      const added = icons.addIcons(store.project, [icon('Dragon', 1), icon('Tree', 2)]);
      expect(added).toEqual([
        { id: 'icon-1', name: 'Dragon', data: pngData(1) },
        { id: 'icon-2', name: 'Tree', data: pngData(2) },
      ]);
      expect(slotOf(store.project)).toEqual(added);
      expect(icons.icons()).toEqual(added);
      expect(icons.activeIconId()).toBe('icon-1');
    });

    it('appends after the existing icons and counts on from the largest id', () => {
      icons.addIcons(store.project, [icon('Dragon', 1)]);
      icons.addIcons(store.project, [icon('Tree', 2)]);
      expect(icons.icons().map((a: MapAsset) => a.id)).toEqual(['icon-1', 'icon-2']);
      expect(icons.activeIconId()).toBe('icon-2');
    });

    it('publishes a fresh array on every change and never the project slot itself', () => {
      icons.addIcons(store.project, [icon('Dragon', 1)]);
      const first = icons.icons();
      expect(first).not.toBe(slotOf(store.project));
      icons.addIcons(store.project, [icon('Tree', 2)]);
      expect(icons.icons()).not.toBe(first);
      expect(first.length).toBe(1);
    });

    it('is not an undo step', () => {
      icons.addIcons(store.project, [icon('Dragon', 1)]);
      expect(store.canUndo()).toBe(false);
      expect(store.canRedo()).toBe(false);
    });

    it('adds nothing for a project that is no longer the current one', () => {
      const old = store.project;
      store.newProject();
      expect(icons.addIcons(old, [icon('Dragon', 1)])).toEqual([]);
      expect(slotOf(old)).toBeUndefined();
      expect(slotOf(store.project)).toBeUndefined();
      expect(icons.icons()).toEqual([]);
      expect(icons.activeIconId()).toBeNull();
    });

    it('adds all or none when the count limit would be passed', () => {
      const many = (n: number): IconData[] => Array.from({ length: n }, (_, i) => icon(`I${i}`, i % 200));
      expect(icons.addIcons(store.project, many(MAX_ICONS + 1))).toEqual([]);
      expect(icons.icons()).toEqual([]);
      expect(slotOf(store.project)).toBeUndefined();
      expect(icons.addIcons(store.project, many(MAX_ICONS - 1)).length).toBe(MAX_ICONS - 1);
      expect(icons.addIcons(store.project, many(2))).toEqual([]);
      expect(icons.icons().length).toBe(MAX_ICONS - 1);
      expect(icons.addIcons(store.project, many(1)).length).toBe(1);
    });

    it('adds all or none when the total data limit would be passed', () => {
      const huge: IconData = { name: 'Huge', data: 'x'.repeat(MAX_ICON_DATA_TOTAL + 1) };
      expect(icons.addIcons(store.project, [icon('Small', 1), huge])).toEqual([]);
      expect(icons.icons()).toEqual([]);
      expect(slotOf(store.project)).toBeUndefined();
    });
  });

  describe('the active choice', () => {
    beforeEach(() => {
      icons.addIcons(store.project, [icon('Dragon', 1), icon('Tree', 2)]);
    });

    it('selects an icon by id without a history step', () => {
      icons.selectIcon('icon-2');
      expect(icons.activeIconId()).toBe('icon-2');
      expect(store.canUndo()).toBe(false);
      expect(store.project.symbols).toEqual([]);
    });

    it('ignores ids that are not icons of the project and values that are not strings', () => {
      icons.selectIcon('icon-2');
      for (const id of ['icon-9', '', '__proto__', 'toString', 'constructor', 7, null, undefined, {}, ['icon-1']]) {
        icons.selectIcon(id);
        expect(icons.activeIconId(), String(id)).toBe('icon-2');
      }
    });

    it('returns to the built-in kind when a valid kind is chosen, and keeps the icon for an invalid one', () => {
      store.selectSymbolKind('castle');
      expect(icons.activeIconId()).toBeNull();
      expect(store.activeSymbolKind()).toBe('castle');
      icons.selectIcon('icon-1');
      store.selectSymbolKind('dragon');
      expect(icons.activeIconId()).toBe('icon-1');
      expect(store.activeSymbolKind()).toBe('castle');
    });

    it('shows the icon name in the status text, and the kind label again after a built-in choice', () => {
      icons.selectIcon('icon-2');
      expect(store.statusText()).toBe('Place symbol: Tree · Scale 1');
      store.setSymbolScale(1.5);
      expect(store.statusText()).toBe('Place symbol: Tree · Scale 1.5');
      store.selectSymbolKind('castle');
      expect(store.statusText()).toBe('Place symbol: Castle · Scale 1.5');
    });
  });

  describe('placing', () => {
    beforeEach(() => {
      icons.addIcons(store.project, [icon('Dragon', 1)]);
    });

    it('appends one symbol that refers to the active icon, at the press point and the symbol scale', () => {
      store.setSymbolScale(1.5);
      store.placeSymbol({ x: 300, y: 400 });
      expect(store.project.symbols).toEqual([custom('icon-1', 300, 400, 1.5)]);
      expect(assetOf(store.project.symbols[0])).toBe('icon-1');
      expect(store.selectedSymbolIndex()).toBe(-1);
    });

    it('makes the placement one undo step that undo removes and redo restores with its icon', () => {
      store.placeSymbol({ x: 300, y: 400 });
      expect(store.canUndo()).toBe(true);
      store.undo();
      expect(store.project.symbols).toEqual([]);
      expect(store.canUndo()).toBe(false);
      store.redo();
      expect(store.project.symbols).toEqual([custom('icon-1', 300, 400, 1)]);
      expect(slotOf(store.project)?.length).toBe(1);
    });

    it('ignores presses outside the map, like for a built-in symbol', () => {
      store.placeSymbol({ x: -1, y: 10 });
      store.placeSymbol({ x: 10, y: store.project.height + 1 });
      expect(store.project.symbols).toEqual([]);
      expect(store.canUndo()).toBe(false);
    });

    it('stops at MAX_SYMBOLS', () => {
      store.project.symbols.push(...Array.from({ length: MAX_SYMBOLS }, () => custom('icon-1', 5, 5)));
      store.placeSymbol({ x: 300, y: 400 });
      expect(store.project.symbols.length).toBe(MAX_SYMBOLS);
      expect(store.canUndo()).toBe(false);
    });

    it('places a built-in symbol with exactly kind, x, y and scale after the choice returns to a kind', () => {
      store.selectSymbolKind('castle');
      store.placeSymbol({ x: 10, y: 20 });
      expect(store.project.symbols).toEqual([{ kind: 'castle', x: 10, y: 20, scale: 1 }]);
      expect(Object.keys(store.project.symbols[0]).sort()).toEqual(['kind', 'scale', 'x', 'y']);
    });
  });

  describe('editing a custom symbol like a built-in', () => {
    beforeEach(() => {
      icons.addIcons(store.project, [icon('Dragon', 1)]);
      store.project.symbols.push(custom('icon-1', 500, 500, 2));
    });

    it('selects it inside the design square of its scale and not outside', () => {
      store.selectTool('select-symbol');
      store.selectSymbolAt({ x: 564, y: 436 });
      expect(store.selectedSymbolIndex()).toBe(0);
      store.selectSymbolAt({ x: 565, y: 500 });
      expect(store.selectedSymbolIndex()).toBe(-1);
    });

    it('drags it clamped into the map as one move step that undo and redo keep with its icon', () => {
      store.selectTool('select-symbol');
      store.selectSymbolAt({ x: 500, y: 500 });
      store.dragSymbol({ x: 5000, y: 500 });
      store.endSymbolDrag();
      expect(store.project.symbols).toEqual([custom('icon-1', store.project.width, 500, 2)]);
      expect(store.canUndo()).toBe(true);
      store.undo();
      expect(store.project.symbols).toEqual([custom('icon-1', 500, 500, 2)]);
      expect(store.canUndo()).toBe(false);
      store.redo();
      expect(assetOf(store.project.symbols[0])).toBe('icon-1');
      expect(store.project.symbols[0].x).toBe(store.project.width);
    });

    it('adds no step for a drag that does not move it', () => {
      store.selectTool('select-symbol');
      store.selectSymbolAt({ x: 500, y: 500 });
      store.dragSymbol({ x: 500, y: 500 });
      store.endSymbolDrag();
      expect(store.canUndo()).toBe(false);
    });

    it('erases it as one step and undo restores it with its icon', () => {
      store.selectTool('erase-symbol');
      store.eraseSymbolAt({ x: 500, y: 500 });
      expect(store.project.symbols).toEqual([]);
      store.undo();
      expect(store.project.symbols).toEqual([custom('icon-1', 500, 500, 2)]);
      expect(assetOf(store.project.symbols[0])).toBe('icon-1');
    });

    it('deletes the selected one as one step and undo restores it with its icon', () => {
      store.selectTool('select-symbol');
      store.selectSymbolAt({ x: 500, y: 500 });
      store.endSymbolDrag();
      expect(store.deleteSelectedSymbol()).toBe(true);
      expect(store.project.symbols).toEqual([]);
      store.undo();
      expect(store.project.symbols).toEqual([custom('icon-1', 500, 500, 2)]);
    });

    it('is restored with its icon when a keep-off generation that removed it is undone', async () => {
      const client = new FakeClient();
      (store as unknown as MapGeneration).setGenerationClient(client as unknown as GenerationClient);
      const p = store.project;
      const pending = (store as unknown as GenerateKeepChoice).generateMapFromDialog(
        { seed: 7, style: 'islands', landAmount: 0.4, decorate: true },
        false,
      );
      const terrain = p.terrain.slice();
      terrain[3] = TerrainCode.Land;
      client.calls[0].resolve({
        columns: p.columns,
        rows: p.rows,
        terrain,
        biome: new Uint8Array(p.biome.length),
        symbols: [],
      });
      await expect(pending).resolves.toBe('applied');
      expect(store.project.symbols).toEqual([]);
      store.undo();
      expect(store.project.symbols).toEqual([custom('icon-1', 500, 500, 2)]);
      expect(assetOf(store.project.symbols[0])).toBe('icon-1');
    });
  });

  describe('imports and history', () => {
    it('never lets undo or redo add or remove icons', () => {
      icons.addIcons(store.project, [icon('Dragon', 1), icon('Tree', 2)]);
      store.placeSymbol({ x: 100, y: 100 });
      store.undo();
      expect(icons.icons().length).toBe(2);
      store.redo();
      expect(icons.icons().length).toBe(2);
      expect(slotOf(store.project)?.length).toBe(2);
    });

    it('keeps an icon that no placed symbol uses', () => {
      icons.addIcons(store.project, [icon('Dragon', 1)]);
      store.placeSymbol({ x: 100, y: 100 });
      store.selectTool('erase-symbol');
      store.eraseSymbolAt({ x: 100, y: 100 });
      expect(store.project.symbols).toEqual([]);
      expect(slotOf(store.project)?.length).toBe(1);
      expect(icons.icons().length).toBe(1);
    });
  });

  describe('New and Open', () => {
    it('gives New a project without icons and returns the choice to the last built-in kind', () => {
      store.selectSymbolKind('castle');
      icons.addIcons(store.project, [icon('Dragon', 1)]);
      store.newProject();
      expect(icons.icons()).toEqual([]);
      expect(icons.activeIconId()).toBeNull();
      expect(store.activeSymbolKind()).toBe('castle');
      expect('assets' in store.project).toBe(false);
      expect(store.statusText()).toBe('Place symbol: Castle · Scale 1');
    });

    it('replaces the icons with those of an opened project and clears the active icon', () => {
      icons.addIcons(store.project, [icon('Old', 1)]);
      const opened = createMapProject({ width: 128, height: 96 });
      (opened as unknown as { assets: MapAsset[] }).assets = [
        { id: 'icon-4', name: 'Opened', data: pngData(4) },
        { id: 'icon-5', name: 'Other', data: pngData(5) },
      ];
      store.loadProject(opened);
      expect(icons.icons()).toEqual(slotOf(opened));
      expect(icons.icons()).not.toBe(slotOf(opened));
      expect(icons.activeIconId()).toBeNull();
      icons.selectIcon('icon-1');
      expect(icons.activeIconId()).toBeNull();
      icons.selectIcon('icon-5');
      expect(icons.activeIconId()).toBe('icon-5');
    });

    it('shows no icons after opening a project without any', () => {
      icons.addIcons(store.project, [icon('Old', 1)]);
      store.loadProject(createMapProject({ width: 128, height: 96 }));
      expect(icons.icons()).toEqual([]);
      expect(icons.activeIconId()).toBeNull();
    });

    it('round-trips icons and placed custom symbols through Save and Open', () => {
      icons.addIcons(store.project, [icon('Dragon', 1), icon('Tree', 2), icon('Unused', 3)]);
      icons.selectIcon('icon-1');
      store.placeSymbol({ x: 100, y: 100 });
      icons.selectIcon('icon-2');
      store.placeSymbol({ x: 200, y: 300 });
      const text = serializeProject(store.project);
      const parsed = parseProjectFile(text);
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) return;
      store.loadProject(parsed.project);
      expect(icons.icons()).toEqual([
        { id: 'icon-1', name: 'Dragon', data: pngData(1) },
        { id: 'icon-2', name: 'Tree', data: pngData(2) },
        { id: 'icon-3', name: 'Unused', data: pngData(3) },
      ]);
      expect(store.project.symbols).toEqual([custom('icon-1', 100, 100, 1), custom('icon-2', 200, 300, 1)]);
    });
  });
});
