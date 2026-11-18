import type { Subscription } from 'rxjs';
import type { IconData } from '../map/assets';
import { createMapProject, type MapProject } from '../map/map-project';
import { parseProjectFile, serializeProject } from '../map/project-file';
import type { MapTexture, ProjectTextures, TextureArea } from '../map/textures';
import { EditorStore, type IconChoice, type IconRemoval, type MapGeneration, type TextureChoice, type ThemeChoice } from './editor-store';
import type { GenerationClient, GenerationClientRequest } from './generation-client';

/**
 * A2 T7 (AC8, AC9, AC11, AC12, AC14, AC15): the store's texture state. New members are reached through
 * the exported TextureChoice interface and a cast. Importing and removing a texture is not an undo
 * step; undo and redo never change textures; theme changes and both Generate keep modes keep them.
 */

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const pngData = (n: number): string => 'data:image/png;base64,' + btoa(String.fromCharCode(...SIGNATURE, n));
const svgData = (): string => 'data:image/svg+xml;base64,' + btoa('<svg xmlns="http://www.w3.org/2000/svg"/>');
const tex = (name: string, n = 1): MapTexture => ({ name, data: pngData(n) });
const slotOf = (p: MapProject): ProjectTextures | undefined => (p as unknown as { textures?: ProjectTextures }).textures;

class FakeClient {
  readonly calls: { resolve(value: unknown): void }[] = [];
  readonly generate = vi.fn((_request: GenerationClientRequest): Promise<unknown> => {
    return new Promise((resolve) => {
      this.calls.push({ resolve });
    });
  });
  readonly dispose = vi.fn();
}

/** The dialog call with an argument typed loosely. */
interface LooseGenerate {
  generateMapFromDialog(options: unknown, keepExisting?: unknown): Promise<string>;
}

describe('EditorStore texture choice', () => {
  let store: EditorStore;
  let textures: TextureChoice;
  const subscriptions: Subscription[] = [];
  let emitted: TextureArea[];

  beforeEach(() => {
    store = new EditorStore();
    textures = store as unknown as TextureChoice;
    emitted = [];
    subscriptions.push(textures.texturesChanged.subscribe((area: TextureArea) => emitted.push(area)));
  });

  afterEach(() => {
    for (const s of subscriptions.splice(0)) s.unsubscribe();
    vi.restoreAllMocks();
  });

  describe('a new store', () => {
    it('has no textures and no slot in the project', () => {
      expect(textures.textures()).toEqual({});
      expect(slotOf(store.project)).toBeUndefined();
    });
  });

  describe('setTexture', () => {
    it('sets the texture of an area, publishes it and emits the area once', () => {
      expect(textures.setTexture(store.project, 'land', tex('Grass', 1))).toBe(true);
      expect(slotOf(store.project)).toEqual({ land: tex('Grass', 1) });
      expect(textures.textures()).toEqual({ land: tex('Grass', 1) });
      expect(emitted).toEqual(['land']);
      expect(textures.setTexture(store.project, 'sea', tex('Waves', 2))).toBe(true);
      expect(textures.textures()).toEqual({ land: tex('Grass', 1), sea: tex('Waves', 2) });
      expect(Object.keys(slotOf(store.project) ?? {})).toEqual(['land', 'sea']);
      expect(emitted).toEqual(['land', 'sea']);
    });

    it('replaces the texture of an area in the store and leaves the other area alone', () => {
      textures.setTexture(store.project, 'land', tex('Old', 1));
      textures.setTexture(store.project, 'sea', tex('Waves', 2));
      emitted.length = 0;
      expect(textures.setTexture(store.project, 'land', tex('New', 3))).toBe(true);
      expect(textures.textures()).toEqual({ land: tex('New', 3), sea: tex('Waves', 2) });
      expect(emitted).toEqual(['land']);
    });

    it('does not add an undo step when a texture is set', () => {
      textures.setTexture(store.project, 'land', tex('Grass', 1));
      expect(store.canUndo()).toBe(false);
      expect(store.canRedo()).toBe(false);
    });

    it('stores its own copy, so changing the passed object later changes nothing', () => {
      const given = tex('Grass', 1);
      textures.setTexture(store.project, 'land', given);
      given.name = 'Changed';
      expect(slotOf(store.project)).toEqual({ land: tex('Grass', 1) });
      expect(textures.textures().land).not.toBe(given);
    });

    it('publishes a fresh object on every change and never the project slot itself', () => {
      textures.setTexture(store.project, 'land', tex('Grass', 1));
      const first = textures.textures();
      expect(first).not.toBe(slotOf(store.project));
      textures.setTexture(store.project, 'sea', tex('Waves', 2));
      expect(textures.textures()).not.toBe(first);
      expect(Object.keys(first)).toEqual(['land']);
    });

    it('does nothing for a project that is no longer the current one', () => {
      const old = store.project;
      store.newProject();
      emitted.length = 0;
      expect(textures.setTexture(old, 'land', tex('Grass', 1))).toBe(false);
      expect(slotOf(old)).toBeUndefined();
      expect(slotOf(store.project)).toBeUndefined();
      expect(textures.textures()).toEqual({});
      expect(emitted).toEqual([]);
    });

    it('rejects an area that is not land or sea and a value that is not a texture, changing nothing', () => {
      textures.setTexture(store.project, 'land', tex('Grass', 1));
      emitted.length = 0;
      for (const area of ['water', '', 'Land', '__proto__', 'toString', 'constructor', 5, null, undefined, {}]) {
        expect(textures.setTexture(store.project, area, tex('X', 9)), String(area)).toBe(false);
      }
      const bad: unknown[] = [
        null,
        undefined,
        'x',
        5,
        [],
        { name: '', data: pngData(2) },
        { name: 'n'.repeat(101), data: pngData(2) },
        { name: 'Svg', data: svgData() },
        { name: 'Gif', data: 'data:image/gif;base64,AAAA' },
        { name: 'NoData' },
        { data: pngData(2) },
      ];
      for (const value of bad) {
        expect(textures.setTexture(store.project, 'sea', value), JSON.stringify(value)).toBe(false);
      }
      expect(textures.textures()).toEqual({ land: tex('Grass', 1) });
      expect(slotOf(store.project)).toEqual({ land: tex('Grass', 1) });
      expect(emitted).toEqual([]);
    });
  });

  describe('removeTexture', () => {
    beforeEach(() => {
      textures.setTexture(store.project, 'land', tex('Grass', 1));
      textures.setTexture(store.project, 'sea', tex('Waves', 2));
      emitted.length = 0;
    });

    it('removes only the texture of that area, publishes it and emits the area', () => {
      expect(textures.removeTexture('land')).toBe(true);
      expect(slotOf(store.project)).toEqual({ sea: tex('Waves', 2) });
      expect(textures.textures()).toEqual({ sea: tex('Waves', 2) });
      expect(emitted).toEqual(['land']);
    });

    it('deletes the slot with the last texture, so the project saves without it', () => {
      textures.removeTexture('land');
      expect(textures.removeTexture('sea')).toBe(true);
      expect('textures' in store.project).toBe(false);
      expect(textures.textures()).toEqual({});
      expect(serializeProject(store.project).includes('"textures"')).toBe(false);
      expect(emitted).toEqual(['land', 'sea']);
    });

    it('returns false and emits nothing for an area without a texture or a value that is not an area', () => {
      textures.removeTexture('land');
      emitted.length = 0;
      expect(textures.removeTexture('land')).toBe(false);
      for (const area of ['water', '', '__proto__', 'toString', 5, null, undefined]) {
        expect(textures.removeTexture(area), String(area)).toBe(false);
      }
      expect(emitted).toEqual([]);
      expect(textures.textures()).toEqual({ sea: tex('Waves', 2) });
    });

    it('is not an undo step and does not change the undo or redo result', () => {
      store.selectTool('place-symbol');
      store.placeSymbol({ x: 10, y: 10 });
      store.undo();
      expect(store.canRedo()).toBe(true);
      textures.removeTexture('land');
      expect(store.canUndo()).toBe(false);
      expect(store.canRedo()).toBe(true);
      store.redo();
      expect(store.project.symbols.length).toBe(1);
    });
  });

  describe('undo and redo', () => {
    it('never change the textures', () => {
      store.selectTool('place-symbol');
      store.placeSymbol({ x: 10, y: 10 });
      textures.setTexture(store.project, 'land', tex('Grass', 1));
      textures.setTexture(store.project, 'sea', tex('Waves', 2));
      emitted.length = 0;
      store.undo();
      expect(store.project.symbols).toEqual([]);
      expect(textures.textures()).toEqual({ land: tex('Grass', 1), sea: tex('Waves', 2) });
      store.redo();
      expect(store.project.symbols.length).toBe(1);
      expect(textures.textures()).toEqual({ land: tex('Grass', 1), sea: tex('Waves', 2) });
      expect(emitted).toEqual([]);
    });

    it('do not undo a texture import: with no other step, there is nothing to undo', () => {
      textures.setTexture(store.project, 'land', tex('Grass', 1));
      store.undo();
      expect(textures.textures()).toEqual({ land: tex('Grass', 1) });
      expect(store.canUndo()).toBe(false);
    });
  });

  describe('New and Open', () => {
    it('gives no textures for New and emits no texture event', () => {
      textures.setTexture(store.project, 'land', tex('Grass', 1));
      emitted.length = 0;
      store.newProject();
      expect(textures.textures()).toEqual({});
      expect(slotOf(store.project)).toBeUndefined();
      expect(emitted).toEqual([]);
    });

    it('gives exactly the textures of an opened project, silently', () => {
      const project = createMapProject({ width: 64, height: 48 });
      (project as unknown as { textures?: ProjectTextures }).textures = { sea: tex('Waves', 2), land: tex('Grass', 1) };
      store.loadProject(project);
      expect(textures.textures()).toEqual({ land: tex('Grass', 1), sea: tex('Waves', 2) });
      expect(emitted).toEqual([]);
      const open = createMapProject({ width: 64, height: 48 });
      store.loadProject(open);
      expect(textures.textures()).toEqual({});
    });

    it('restores textures from a saved file', () => {
      textures.setTexture(store.project, 'land', tex('Grass', 1));
      textures.setTexture(store.project, 'sea', tex('Waves', 2));
      const parsed = parseProjectFile(serializeProject(store.project));
      if (!parsed.ok) throw new Error(parsed.error);
      store.newProject();
      store.loadProject(parsed.project);
      expect(textures.textures()).toEqual({ land: tex('Grass', 1), sea: tex('Waves', 2) });
    });
  });

  describe('theme changes', () => {
    it('keep the textures, including a switch to Coloured and back', () => {
      const theme = store as unknown as ThemeChoice;
      textures.setTexture(store.project, 'land', tex('Grass', 1));
      textures.setTexture(store.project, 'sea', tex('Waves', 2));
      emitted.length = 0;
      for (const next of ['parchment', 'monochrome', 'coloured', 'parchment']) {
        expect(theme.setTheme(next), next).toBe(true);
        expect(textures.textures(), next).toEqual({ land: tex('Grass', 1), sea: tex('Waves', 2) });
        expect(slotOf(store.project), next).toEqual({ land: tex('Grass', 1), sea: tex('Waves', 2) });
      }
      expect(emitted).toEqual([]);
      expect(store.canUndo()).toBe(false);
    });
  });

  describe('generation', () => {
    let client: FakeClient;
    let loose: LooseGenerate;

    beforeEach(() => {
      store.loadProject(createMapProject({ width: 64, height: 48 }));
      client = new FakeClient();
      (store as unknown as MapGeneration).setGenerationClient(client as unknown as GenerationClient);
      loose = store as unknown as LooseGenerate;
      textures.setTexture(store.project, 'land', tex('Grass', 1));
      textures.setTexture(store.project, 'sea', tex('Waves', 2));
    });

    async function generate(keepExisting: boolean | undefined): Promise<void> {
      const p = store.project;
      const terrain = p.terrain.slice();
      const biome = p.biome.slice();
      terrain[5] = (terrain[5] + 1) % 3;
      biome[5] = 0;
      const pending = loose.generateMapFromDialog(
        { seed: 7, style: 'islands', landAmount: 0.4, decorate: true },
        keepExisting,
      );
      client.calls[client.calls.length - 1].resolve({ columns: p.columns, rows: p.rows, terrain, biome, symbols: [] });
      expect(await pending).toBe('applied');
    }

    it('keeps the textures when the Generate dialog keeps existing items', async () => {
      await generate(true);
      expect(textures.textures()).toEqual({ land: tex('Grass', 1), sea: tex('Waves', 2) });
      expect(slotOf(store.project)).toEqual({ land: tex('Grass', 1), sea: tex('Waves', 2) });
      expect(store.canUndo()).toBe(true);
    });

    it('keeps the textures when the Generate dialog clears existing items, and after its undo and redo', async () => {
      await generate(false);
      expect(textures.textures()).toEqual({ land: tex('Grass', 1), sea: tex('Waves', 2) });
      store.undo();
      expect(textures.textures()).toEqual({ land: tex('Grass', 1), sea: tex('Waves', 2) });
      store.redo();
      expect(slotOf(store.project)).toEqual({ land: tex('Grass', 1), sea: tex('Waves', 2) });
    });

    it('keeps the textures when generating through generateMap', async () => {
      const p = store.project;
      const pending = (store as unknown as MapGeneration).generateMap({ seed: 3, style: 'islands', landAmount: 0.4, decorate: false });
      client.calls[client.calls.length - 1].resolve({
        columns: p.columns,
        rows: p.rows,
        terrain: p.terrain.slice(),
        biome: p.biome.slice(),
        symbols: [],
      });
      await pending;
      expect(textures.textures()).toEqual({ land: tex('Grass', 1), sea: tex('Waves', 2) });
    });
  });

  describe('independence from icons', () => {
    const icon: IconData = { name: 'Dragon', data: pngData(9) };

    it('does not show a texture as an icon or write it into the assets slot', () => {
      const icons = store as unknown as IconChoice;
      textures.setTexture(store.project, 'land', tex('Grass', 1));
      expect(icons.icons()).toEqual([]);
      expect(store.project.assets).toBeUndefined();
      expect(icons.activeIconId()).toBeNull();
    });

    it('leaves the textures alone when an icon is added or removed, and icons alone when a texture is set or removed', () => {
      const icons = store as unknown as IconChoice;
      const removal = store as unknown as IconRemoval;
      textures.setTexture(store.project, 'land', tex('Grass', 1));
      const added = icons.addIcons(store.project, [icon]);
      expect(added.length).toBe(1);
      expect(textures.textures()).toEqual({ land: tex('Grass', 1) });
      textures.setTexture(store.project, 'sea', tex('Waves', 2));
      expect(icons.icons()).toEqual(added);
      expect(removal.removeIcon(added[0].id)).toBe(true);
      expect(textures.textures()).toEqual({ land: tex('Grass', 1), sea: tex('Waves', 2) });
      textures.removeTexture('land');
      expect(icons.icons()).toEqual([]);
    });
  });
});
