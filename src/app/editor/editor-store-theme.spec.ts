import type { Subscription } from 'rxjs';
import { createMapProject } from '../map/map-project';
import { parseProjectFile, serializeProject } from '../map/project-file';
import type { PlacedSymbol } from '../map/symbols';
import { projectTheme, setProjectTheme, type MapTheme } from '../map/themes';
import {
  EditorStore,
  type GenerateKeepChoice,
  type GenerationOutcome,
  type MapGeneration,
  type PathEditing,
  type ThemeChoice,
} from './editor-store';
import type { GenerationClient, GenerationClientRequest } from './generation-client';
import type { ToolId } from './tools';

/**
 * The store contract of the theme (ThemeChoice): the signal, setTheme, the themeChanged stream, that a
 * theme change is not an undo step and touches nothing else, that New and Open set the theme without
 * emitting themeChanged, and that generation never changes the theme. New members are reached through
 * `store as unknown as ThemeChoice`. State is read from signals and project fields; nothing inspects
 * state through undo or redo while a draft or drag is open.
 */

const OPTS = { seed: 7, style: 'islands', landAmount: 0.4, decorate: true };
const tid = (id: string): ToolId => id as unknown as ToolId;

interface Call {
  request: GenerationClientRequest;
  resolve(value: unknown): void;
  reject(error: unknown): void;
}

class FakeClient {
  readonly calls: Call[] = [];
  readonly generate = vi.fn((request: GenerationClientRequest): Promise<unknown> => {
    return new Promise((resolve, reject) => {
      this.calls.push({ request, resolve, reject });
    });
  });
  readonly dispose = vi.fn();
}

interface LooseDialogCall {
  generateMapFromDialog(options: unknown, keepExisting?: unknown): Promise<GenerationOutcome>;
}

describe('EditorStore theme', () => {
  let store: EditorStore;
  let choice: ThemeChoice;
  let emitted: { theme: MapTheme; signal: MapTheme; stored: MapTheme }[];
  let subscriptions: Subscription[];

  beforeEach(() => {
    store = new EditorStore();
    store.loadProject(createMapProject({ width: 64, height: 48 }));
    choice = store as unknown as ThemeChoice;
    emitted = [];
    subscriptions = [
      choice.themeChanged.subscribe((theme: MapTheme) => {
        // Captured at emission time: the state must already reflect the change.
        emitted.push({ theme, signal: choice.theme(), stored: projectTheme(store.project) });
      }),
    ];
  });

  afterEach(() => {
    for (const s of subscriptions.splice(0)) s.unsubscribe();
    vi.restoreAllMocks();
  });

  describe('setTheme', () => {
    it('starts in Coloured', () => {
      expect(choice.theme()).toBe('coloured');
      expect(projectTheme(store.project)).toBe('coloured');
    });

    it('switches to a different theme, updates the project and signal, emits once and returns true', () => {
      expect(choice.setTheme('parchment')).toBe(true);
      expect(choice.theme()).toBe('parchment');
      expect(projectTheme(store.project)).toBe('parchment');
      expect(emitted).toEqual([{ theme: 'parchment', signal: 'parchment', stored: 'parchment' }]);
    });

    it('walks through all three themes, and Coloured leaves settings with exactly the name', () => {
      for (const theme of ['parchment', 'monochrome', 'coloured'] as const) {
        expect(choice.setTheme(theme), theme).toBe(true);
        expect(choice.theme(), theme).toBe(theme);
        expect(projectTheme(store.project), theme).toBe(theme);
      }
      expect(emitted.map((e) => e.theme)).toEqual(['parchment', 'monochrome', 'coloured']);
      expect(Object.keys(store.project.settings)).toEqual(['name']);
    });

    it('rejects every value that is not a theme id without change or emission, and never throws', () => {
      const values: unknown[] = [
        'dark',
        'Parchment',
        'COLOURED',
        '',
        'toString',
        '__proto__',
        'constructor',
        null,
        undefined,
        0,
        1,
        true,
        {},
        [],
        ['parchment'],
      ];
      for (const value of values) {
        expect(() => choice.setTheme(value), JSON.stringify(value)).not.toThrow();
        expect(choice.setTheme(value), JSON.stringify(value)).toBe(false);
      }
      expect(choice.theme()).toBe('coloured');
      expect(projectTheme(store.project)).toBe('coloured');
      expect(Object.keys(store.project.settings)).toEqual(['name']);
      expect(emitted).toEqual([]);
    });

    it('treats the current theme as a no-op without emission', () => {
      expect(choice.setTheme('coloured')).toBe(false);
      expect(choice.setTheme('parchment')).toBe(true);
      expect(choice.setTheme('parchment')).toBe(false);
      expect(choice.theme()).toBe('parchment');
      expect(emitted.map((e) => e.theme)).toEqual(['parchment']);
    });

    it('does not keep a rejected value after a valid theme', () => {
      choice.setTheme('monochrome');
      expect(choice.setTheme('dark')).toBe(false);
      expect(choice.theme()).toBe('monochrome');
      expect(projectTheme(store.project)).toBe('monochrome');
    });
  });

  describe('a theme change is not an undo step', () => {
    it('adds no undo step to a fresh map', () => {
      choice.setTheme('parchment');
      expect(store.canUndo()).toBe(false);
      expect(store.canRedo()).toBe(false);
    });

    it('keeps the undo and redo stacks and lets undo and redo leave the theme alone', () => {
      store.selectTool(tid('place-symbol'));
      store.placeSymbol({ x: 20, y: 20 });
      expect(store.project.symbols.length).toBe(1);
      expect(store.canUndo()).toBe(true);

      choice.setTheme('parchment');
      expect(store.canUndo()).toBe(true);
      expect(store.canRedo()).toBe(false);

      // The one undo step is the symbol, not the theme.
      store.undo();
      expect(store.project.symbols.length).toBe(0);
      expect(choice.theme()).toBe('parchment');
      expect(store.canUndo()).toBe(false);
      expect(store.canRedo()).toBe(true);

      // A theme change leaves the redo stack alone.
      choice.setTheme('monochrome');
      expect(store.canRedo()).toBe(true);
      store.redo();
      expect(store.project.symbols.length).toBe(1);
      expect(choice.theme()).toBe('monochrome');
      expect(projectTheme(store.project)).toBe('monochrome');
      expect(emitted.map((e) => e.theme)).toEqual(['parchment', 'monochrome']);
    });

    it('leaves the rasters, symbols, selection, tool and view unchanged', () => {
      store.selectTool(tid('land'));
      store.beginStroke({ x: 20, y: 20 });
      store.endStroke();
      store.selectTool(tid('place-symbol'));
      store.placeSymbol({ x: 30, y: 30 });
      store.selectTool(tid('select-symbol'));
      store.selectSymbolAt({ x: 30, y: 30 });
      store.endSymbolDrag();
      store.setViewportSize(800, 600);
      store.zoomIn();

      const terrain = store.project.terrain.slice();
      const biome = store.project.biome.slice();
      const symbols = JSON.stringify(store.project.symbols);
      const view = { ...store.view() };
      expect(store.selectedSymbolIndex()).toBe(0);

      choice.setTheme('parchment');

      expect(Array.from(store.project.terrain)).toEqual(Array.from(terrain));
      expect(Array.from(store.project.biome)).toEqual(Array.from(biome));
      expect(JSON.stringify(store.project.symbols)).toBe(symbols);
      expect(store.selectedSymbolIndex()).toBe(0);
      expect(store.activeToolId()).toBe('select-symbol');
      expect({ ...store.view() }).toEqual(view);
    });

    it('keeps an open path draft', () => {
      const paths = store as unknown as PathEditing;
      store.selectTool(tid('draw-path'));
      store.addPathPoint({ x: 10, y: 10 });
      store.addPathPoint({ x: 40, y: 30 });
      const draft = JSON.stringify(paths.draftPath());
      expect(paths.draftPath()?.length).toBe(2);

      choice.setTheme('monochrome');

      expect(JSON.stringify(paths.draftPath())).toBe(draft);
      expect(store.project.paths.length).toBe(0);
      expect(store.activeToolId()).toBe('draw-path');
    });
  });

  describe('New and Open', () => {
    it('starts New in Coloured without emitting themeChanged', () => {
      choice.setTheme('parchment');
      emitted.length = 0;
      store.newProject();
      expect(choice.theme()).toBe('coloured');
      expect(projectTheme(store.project)).toBe('coloured');
      expect(Object.keys(store.project.settings)).toEqual(['name']);
      expect(emitted).toEqual([]);
    });

    it('restores the theme of an opened project without emitting themeChanged', () => {
      for (const theme of ['parchment', 'monochrome'] as const) {
        const source = createMapProject({ width: 64, height: 48 });
        setProjectTheme(source, theme);
        const result = parseProjectFile(serializeProject(source));
        if (!result.ok) throw new Error(result.error);
        store.loadProject(result.project);
        expect(choice.theme(), theme).toBe(theme);
        expect(projectTheme(store.project), theme).toBe(theme);
      }
      expect(emitted).toEqual([]);
    });

    it('opens an old Coloured project as Coloured after a themed one', () => {
      const themed = createMapProject({ width: 64, height: 48 });
      setProjectTheme(themed, 'monochrome');
      store.loadProject(themed);
      expect(choice.theme()).toBe('monochrome');
      store.loadProject(createMapProject({ width: 64, height: 48 }));
      expect(choice.theme()).toBe('coloured');
    });

    it('already reflects the new theme when projectReplaced emits', () => {
      const seen: MapTheme[] = [];
      subscriptions.push(store.projectReplaced.subscribe(() => seen.push(choice.theme())));
      const source = createMapProject({ width: 64, height: 48 });
      setProjectTheme(source, 'parchment');
      store.loadProject(source);
      store.newProject();
      expect(seen).toEqual(['parchment', 'coloured']);
    });

    it('switches theme on the new project after New', () => {
      choice.setTheme('parchment');
      store.newProject();
      expect(choice.setTheme('parchment')).toBe(true);
      expect(projectTheme(store.project)).toBe('parchment');
    });
  });

  describe('generation never changes the theme', () => {
    let client: FakeClient;
    let nextCell: number;

    beforeEach(() => {
      client = new FakeClient();
      (store as unknown as MapGeneration).setGenerationClient(client as unknown as GenerationClient);
      nextCell = 0;
    });

    function result(symbols: PlacedSymbol[] = []): Record<string, unknown> {
      const p = store.project;
      const terrain = p.terrain.slice();
      const biome = p.biome.slice();
      terrain[nextCell] = (terrain[nextCell] + 1) % 3;
      nextCell++;
      return { columns: p.columns, rows: p.rows, terrain, biome, symbols: symbols.map((s) => ({ ...s })) };
    }

    const lastCall = (): Call => client.calls[client.calls.length - 1];

    it('keeps the theme through generateMap', async () => {
      choice.setTheme('parchment');
      const pending = (store as unknown as MapGeneration).generateMap(OPTS);
      lastCall().resolve(result());
      expect(await pending).toBe('applied');
      expect(choice.theme()).toBe('parchment');
      expect(projectTheme(store.project)).toBe('parchment');
    });

    it('keeps the theme through generateMapFromDialog with keep on and with keep off', async () => {
      choice.setTheme('monochrome');
      for (const keep of [true, false]) {
        const pending = (store as unknown as LooseDialogCall).generateMapFromDialog(OPTS, keep);
        lastCall().resolve(result());
        expect(await pending, `keep ${keep}`).toBe('applied');
        expect(choice.theme(), `keep ${keep}`).toBe('monochrome');
        expect(projectTheme(store.project), `keep ${keep}`).toBe('monochrome');
      }
    });

    it('keeps a theme that is switched while the request is pending, and applies the result on top', async () => {
      const pending = (store as unknown as MapGeneration).generateMap(OPTS);
      choice.setTheme('parchment');
      lastCall().resolve(result());
      expect(await pending).toBe('applied');
      expect(choice.theme()).toBe('parchment');
      expect(projectTheme(store.project)).toBe('parchment');
    });

    it('leaves the dialog markers alone when the theme changes after a dialog generation', async () => {
      const keep = store as unknown as GenerateKeepChoice;
      const pending = (store as unknown as LooseDialogCall).generateMapFromDialog(OPTS, false);
      lastCall().resolve(result());
      await pending;
      const dialog = store as unknown as { dialogGenerationOnTop: () => boolean };
      expect(dialog.dialogGenerationOnTop()).toBe(true);
      expect(keep.dialogGenerationClearedOnTop()).toBe(true);

      choice.setTheme('parchment');

      expect(dialog.dialogGenerationOnTop()).toBe(true);
      expect(keep.dialogGenerationClearedOnTop()).toBe(true);
    });

    it('undoes a generation without touching the theme', async () => {
      const pending = (store as unknown as MapGeneration).generateMap(OPTS);
      lastCall().resolve(result());
      await pending;
      choice.setTheme('monochrome');
      store.undo();
      expect(choice.theme()).toBe('monochrome');
      store.redo();
      expect(choice.theme()).toBe('monochrome');
    });
  });
});
