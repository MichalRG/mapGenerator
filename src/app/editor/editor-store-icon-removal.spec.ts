import type { Subscription } from 'rxjs';
import { TerrainCode } from '../map/catalog';
import { MAX_HISTORY } from '../map/history';
import { createMapProject, type MapProject } from '../map/map-project';
import type { MapAsset, IconData } from '../map/assets';
import { parseProjectFile, serializeProject } from '../map/project-file';
import { CUSTOM_SYMBOL_KIND, type PlacedSymbol } from '../map/symbols';
import {
  EditorStore,
  type GenerateKeepChoice,
  type IconChoice,
  type IconRemoval,
  type MapGeneration,
} from './editor-store';
import type { GenerationClient, GenerationClientRequest } from './generation-client';

/**
 * A1 T14 (AC31 to AC37): removing an unused imported icon. An icon is in use while a placed symbol or
 * any undo or redo step refers to it. Every step is compared with its own expected state; no spec
 * reads state through undo or redo while a drag is open. New members come through exported interfaces.
 */

const pngData = (n: number): string =>
  'data:image/png;base64,' + btoa(String.fromCharCode(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, n));
const icon = (name: string, n: number): IconData => ({ name, data: pngData(n) });
const custom = (asset: string, x: number, y: number, scale = 1): PlacedSymbol =>
  ({ kind: CUSTOM_SYMBOL_KIND, asset, x, y, scale }) as unknown as PlacedSymbol;
const slotOf = (p: MapProject): MapAsset[] | undefined => (p as unknown as { assets?: MapAsset[] }).assets;
const assetOf = (s: PlacedSymbol): unknown => (s as unknown as { asset?: unknown }).asset;

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

class FakeClient {
  readonly calls: { resolve(value: unknown): void }[] = [];
  readonly generate = vi.fn((_request: GenerationClientRequest): Promise<unknown> => {
    return new Promise((resolve) => {
      this.calls.push({ resolve });
    });
  });
  readonly dispose = vi.fn();
}

describe('EditorStore icon removal', () => {
  let store: EditorStore;
  let choice: IconChoice;
  let removal: IconRemoval;
  const subscriptions: Subscription[] = [];

  beforeEach(() => {
    store = new EditorStore();
    choice = store as unknown as IconChoice;
    removal = store as unknown as IconRemoval;
    store.selectTool('place-symbol');
  });

  afterEach(() => {
    for (const s of subscriptions.splice(0)) s.unsubscribe();
    vi.restoreAllMocks();
  });

  /** Imports Dragon, Tree and Spare as icon-1, icon-2 and icon-3; Dragon is active. */
  function importThree(): void {
    choice.addIcons(store.project, [icon('Dragon', 1), icon('Tree', 2), icon('Spare', 3)]);
  }

  function strokeOnce(): void {
    store.selectTool('land');
    store.beginStroke({ x: 100, y: 100 });
    store.endStroke();
    store.selectTool('place-symbol');
  }

  describe('the state of the active choice', () => {
    it('is no-icon for a built-in choice and removable for a freshly imported icon', () => {
      expect(removal.activeIconRemoval()).toBe('no-icon');
      choice.addIcons(store.project, [icon('Dragon', 1)]);
      expect(removal.activeIconRemoval()).toBe('removable');
      store.selectSymbolKind('castle');
      expect(removal.activeIconRemoval()).toBe('no-icon');
    });

    it('follows selectIcon between a used and an unused icon', () => {
      importThree();
      store.placeSymbol({ x: 100, y: 100 });
      expect(removal.activeIconRemoval()).toBe('in-use');
      choice.selectIcon('icon-2');
      expect(removal.activeIconRemoval()).toBe('removable');
      choice.selectIcon('icon-1');
      expect(removal.activeIconRemoval()).toBe('in-use');
    });

    it('is in-use after placing, stays in-use after undo, and becomes removable when an edit clears the redo stack', () => {
      choice.addIcons(store.project, [icon('Dragon', 1)]);
      expect(removal.activeIconRemoval()).toBe('removable');
      store.placeSymbol({ x: 100, y: 100 });
      expect(removal.activeIconRemoval()).toBe('in-use');
      store.undo();
      expect(store.project.symbols).toEqual([]);
      expect(store.canRedo()).toBe(true);
      expect(removal.activeIconRemoval()).toBe('in-use');
      strokeOnce();
      expect(store.canRedo()).toBe(false);
      expect(removal.activeIconRemoval()).toBe('removable');
    });

    it('stays in-use after redo instead of such an edit', () => {
      choice.addIcons(store.project, [icon('Dragon', 1)]);
      store.placeSymbol({ x: 100, y: 100 });
      store.undo();
      store.redo();
      expect(store.project.symbols.length).toBe(1);
      expect(removal.activeIconRemoval()).toBe('in-use');
    });

    it('becomes removable when a built-in placement clears the redo stack', () => {
      choice.addIcons(store.project, [icon('Dragon', 1)]);
      store.placeSymbol({ x: 100, y: 100 });
      store.undo();
      expect(removal.isIconInUse('icon-1')).toBe(true);
      store.selectSymbolKind('castle');
      store.placeSymbol({ x: 300, y: 300 });
      expect(removal.isIconInUse('icon-1')).toBe(false);
      choice.selectIcon('icon-1');
      expect(removal.activeIconRemoval()).toBe('removable');
    });

    it('stays in-use after the only placed symbol is erased, because the delete step refers to it', () => {
      choice.addIcons(store.project, [icon('Dragon', 1)]);
      store.placeSymbol({ x: 100, y: 100 });
      store.selectTool('erase-symbol');
      store.eraseSymbolAt({ x: 100, y: 100 });
      expect(store.project.symbols).toEqual([]);
      expect(removal.isIconInUse('icon-1')).toBe(true);
      choice.selectIcon('icon-1');
      expect(removal.activeIconRemoval()).toBe('in-use');
    });

    it('stays in-use after the only placed symbol is deleted with Delete', () => {
      choice.addIcons(store.project, [icon('Dragon', 1)]);
      store.placeSymbol({ x: 100, y: 100 });
      store.selectTool('select-symbol');
      store.selectSymbolAt({ x: 100, y: 100 });
      store.endSymbolDrag();
      expect(store.deleteSelectedSymbol()).toBe(true);
      expect(store.project.symbols).toEqual([]);
      expect(removal.isIconInUse('icon-1')).toBe(true);
    });

    it('is freed once later edits push every step that refers to the icon out of the history', () => {
      choice.addIcons(store.project, [icon('Dragon', 1)]);
      store.placeSymbol({ x: 100, y: 100 });
      store.selectTool('erase-symbol');
      store.eraseSymbolAt({ x: 100, y: 100 });
      store.selectTool('place-symbol');
      store.selectSymbolKind('castle');
      // The add and the delete step are two of MAX_HISTORY steps; fill up the rest.
      for (let i = 0; i < MAX_HISTORY - 2; i++) store.placeSymbol({ x: 10 + i * 5, y: 600 });
      expect(removal.isIconInUse('icon-1')).toBe(true);
      // One more pushes the add step out; the delete step still refers to the icon.
      store.placeSymbol({ x: 900, y: 700 });
      expect(removal.isIconInUse('icon-1')).toBe(true);
      // And one more pushes the delete step out as well.
      store.placeSymbol({ x: 950, y: 700 });
      expect(store.project.symbols.every((s) => assetOf(s) === undefined)).toBe(true);
      expect(removal.isIconInUse('icon-1')).toBe(false);
      choice.selectIcon('icon-1');
      expect(removal.activeIconRemoval()).toBe('removable');
    });

    it('keeps an icon in-use while a keep-off generation that removed its symbol is in the history', async () => {
      choice.addIcons(store.project, [icon('Dragon', 1)]);
      store.placeSymbol({ x: 100, y: 100 });
      const client = new FakeClient();
      (store as unknown as MapGeneration).setGenerationClient(client as unknown as GenerationClient);
      const p = store.project;
      const pending = (store as unknown as GenerateKeepChoice).generateMapFromDialog(
        { seed: 7, style: 'islands', landAmount: 0.4, decorate: true },
        false,
      );
      const terrain = p.terrain.slice();
      terrain[5] = TerrainCode.Land;
      client.calls[0].resolve({
        columns: p.columns,
        rows: p.rows,
        terrain,
        biome: new Uint8Array(p.biome.length),
        symbols: [],
      });
      await expect(pending).resolves.toBe('applied');
      expect(store.project.symbols).toEqual([]);
      expect(removal.isIconInUse('icon-1')).toBe(true);
      expect(removal.activeIconRemoval()).toBe('in-use');
      store.undo();
      expect(store.project.symbols.length).toBe(1);
      expect(removal.isIconInUse('icon-1')).toBe(true);
      store.redo();
      expect(store.project.symbols).toEqual([]);
      expect(removal.isIconInUse('icon-1')).toBe(true);
    });

    it('starts from a fresh history after Open: removable without a placed symbol, in-use with one', () => {
      const opened = createMapProject({ width: 128, height: 96 });
      (opened as unknown as { assets: MapAsset[] }).assets = [
        { id: 'icon-1', name: 'Dragon', data: pngData(1) },
        { id: 'icon-2', name: 'Tree', data: pngData(2) },
      ];
      opened.symbols.push(custom('icon-2', 20, 20));
      store.loadProject(opened);
      expect(store.canUndo()).toBe(false);
      expect(removal.isIconInUse('icon-1')).toBe(false);
      expect(removal.isIconInUse('icon-2')).toBe(true);
      choice.selectIcon('icon-1');
      expect(removal.activeIconRemoval()).toBe('removable');
      choice.selectIcon('icon-2');
      expect(removal.activeIconRemoval()).toBe('in-use');
    });

    it('is removable again after New, which has no icons at all', () => {
      choice.addIcons(store.project, [icon('Dragon', 1)]);
      store.placeSymbol({ x: 100, y: 100 });
      store.newProject();
      expect(removal.activeIconRemoval()).toBe('no-icon');
      expect(removal.isIconInUse('icon-1')).toBe(false);
    });
  });

  describe('isIconInUse', () => {
    it('is true for an icon of a placed symbol and false for another icon', () => {
      importThree();
      store.placeSymbol({ x: 100, y: 100 });
      expect(removal.isIconInUse('icon-1')).toBe(true);
      expect(removal.isIconInUse('icon-2')).toBe(false);
    });

    it('is false for ids that are not icons of the project, even when a step refers to them', () => {
      importThree();
      store.placeSymbol({ x: 100, y: 100 });
      for (const id of ['icon-9', '', '__proto__', 'toString', 'constructor', 7, null, undefined, {}, ['icon-1']]) {
        expect(removal.isIconInUse(id), String(id)).toBe(false);
      }
    });

    it('does not count a move step or a terrain stroke as a reference', () => {
      importThree();
      store.selectSymbolKind('castle');
      store.placeSymbol({ x: 100, y: 100 });
      store.selectTool('select-symbol');
      store.selectSymbolAt({ x: 100, y: 100 });
      store.dragSymbol({ x: 200, y: 200 });
      store.endSymbolDrag();
      strokeOnce();
      for (const id of ['icon-1', 'icon-2', 'icon-3']) expect(removal.isIconInUse(id), id).toBe(false);
    });
  });

  describe('removeIcon', () => {
    it('removes exactly the named unused icon, keeps the order of the others and keeps another active icon', () => {
      importThree();
      expect(removal.removeIcon('icon-2')).toBe(true);
      expect(choice.icons().map((a: MapAsset) => a.id)).toEqual(['icon-1', 'icon-3']);
      expect(slotOf(store.project)?.map((a: MapAsset) => a.id)).toEqual(['icon-1', 'icon-3']);
      expect(choice.icons()).not.toBe(slotOf(store.project));
      expect(choice.activeIconId()).toBe('icon-1');
      expect(removal.isIconInUse('icon-2')).toBe(false);
    });

    it('returns the choice to the last built-in kind when the active icon is removed', () => {
      store.selectSymbolKind('castle');
      importThree();
      choice.selectIcon('icon-3');
      expect(removal.removeIcon('icon-3')).toBe(true);
      expect(choice.activeIconId()).toBeNull();
      expect(store.activeSymbolKind()).toBe('castle');
      expect(removal.activeIconRemoval()).toBe('no-icon');
      expect(store.statusText()).toBe('Place symbol: Castle · Scale 1');
    });

    it('leaves no assets key when the last icon is removed, and Save writes no assets slot', () => {
      choice.addIcons(store.project, [icon('Dragon', 1)]);
      expect(serializeProject(store.project).includes('"assets"')).toBe(true);
      expect(removal.removeIcon('icon-1')).toBe(true);
      expect('assets' in store.project).toBe(false);
      expect(choice.icons()).toEqual([]);
      expect(serializeProject(store.project).includes('"assets"')).toBe(false);
    });

    it('is not an undo step and changes neither history nor the rest of the project', () => {
      importThree();
      strokeOnce();
      store.undo();
      const before = {
        canUndo: store.canUndo(),
        canRedo: store.canRedo(),
        terrain: store.project.terrain.slice(),
        symbols: store.project.symbols.map((s) => ({ ...s })),
        name: store.project.settings.name,
        theme: store.theme(),
        project: store.project,
      };
      const emitted: string[] = [];
      subscriptions.push(
        store.symbolsChanged.subscribe(() => emitted.push('symbols')),
        store.pathsChanged.subscribe(() => emitted.push('paths')),
        store.labelsChanged.subscribe(() => emitted.push('labels')),
        store.regionChanged.subscribe(() => emitted.push('region')),
        store.projectReplaced.subscribe(() => emitted.push('replaced')),
      );
      expect(removal.removeIcon('icon-3')).toBe(true);
      expect(emitted).toEqual([]);
      expect(store.canUndo()).toBe(before.canUndo);
      expect(store.canRedo()).toBe(before.canRedo);
      expect(bytesEqual(store.project.terrain, before.terrain)).toBe(true);
      expect(store.project.symbols).toEqual(before.symbols);
      expect(store.project.settings.name).toBe(before.name);
      expect(store.theme()).toBe(before.theme);
      expect(store.project).toBe(before.project);
      store.redo();
      expect(store.canRedo()).toBe(false);
      expect(choice.icons().map((a: MapAsset) => a.id)).toEqual(['icon-1', 'icon-2']);
    });

    it('refuses an icon that is in use and changes nothing', () => {
      importThree();
      store.placeSymbol({ x: 100, y: 100 });
      const steps = store.canUndo();
      expect(removal.removeIcon('icon-1')).toBe(false);
      expect(choice.icons().length).toBe(3);
      expect(slotOf(store.project)?.length).toBe(3);
      expect(choice.activeIconId()).toBe('icon-1');
      expect(store.canUndo()).toBe(steps);
      expect(removal.activeIconRemoval()).toBe('in-use');
    });

    it('refuses an icon that is only referenced by the redo stack', () => {
      choice.addIcons(store.project, [icon('Dragon', 1)]);
      store.placeSymbol({ x: 100, y: 100 });
      store.undo();
      expect(removal.removeIcon('icon-1')).toBe(false);
      expect(choice.icons().length).toBe(1);
    });

    it('refuses unknown ids, non-strings and prototype names, and changes nothing', () => {
      importThree();
      for (const id of ['icon-9', '', '__proto__', 'toString', 'constructor', 7, null, undefined, {}, ['icon-1']]) {
        expect(removal.removeIcon(id), String(id)).toBe(false);
      }
      expect(choice.icons().map((a: MapAsset) => a.id)).toEqual(['icon-1', 'icon-2', 'icon-3']);
      expect(choice.activeIconId()).toBe('icon-1');
      expect(store.canUndo()).toBe(false);
      expect(removal.removeIcon('icon-1')).toBe(true);
      expect(removal.removeIcon('icon-1')).toBe(false);
    });

    it('lets the next import reuse a freed id with its own data', () => {
      choice.addIcons(store.project, [icon('Dragon', 1), icon('Tree', 2)]);
      expect(removal.removeIcon('icon-2')).toBe(true);
      const added = choice.addIcons(store.project, [icon('Other', 9)]);
      expect(added).toEqual([{ id: 'icon-2', name: 'Other', data: pngData(9) }]);
      expect(choice.icons()).toEqual([
        { id: 'icon-1', name: 'Dragon', data: pngData(1) },
        { id: 'icon-2', name: 'Other', data: pngData(9) },
      ]);
    });
  });

  describe('after a removal', () => {
    it('leaves every custom symbol pointing at an existing icon through all undo and redo steps', () => {
      importThree();
      store.placeSymbol({ x: 100, y: 100 });
      choice.selectIcon('icon-2');
      store.placeSymbol({ x: 300, y: 100 });
      store.selectTool('erase-symbol');
      store.eraseSymbolAt({ x: 100, y: 100 });
      store.selectTool('place-symbol');
      expect(removal.removeIcon('icon-3')).toBe(true);

      const danglingAfterEveryStep = (): void => {
        const ids = new Set((slotOf(store.project) ?? []).map((a: MapAsset) => a.id));
        for (const s of store.project.symbols) {
          const ref = assetOf(s);
          if (ref !== undefined) expect(ids.has(ref as string), `symbol refers to ${String(ref)}`).toBe(true);
        }
      };
      let guard = 0;
      while (store.canUndo() && guard++ < 50) {
        store.undo();
        danglingAfterEveryStep();
      }
      expect(store.canUndo()).toBe(false);
      guard = 0;
      while (store.canRedo() && guard++ < 50) {
        store.redo();
        danglingAfterEveryStep();
      }
      expect(store.canRedo()).toBe(false);
    });

    it('saves and reopens only the remaining icons, in order', () => {
      importThree();
      choice.selectIcon('icon-3');
      store.placeSymbol({ x: 100, y: 100 });
      expect(removal.removeIcon('icon-2')).toBe(true);
      const parsed = parseProjectFile(serializeProject(store.project));
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) return;
      expect(slotOf(parsed.project)).toEqual([
        { id: 'icon-1', name: 'Dragon', data: pngData(1) },
        { id: 'icon-3', name: 'Spare', data: pngData(3) },
      ]);
      expect(parsed.project.symbols).toEqual([custom('icon-3', 100, 100)]);
    });
  });
});
