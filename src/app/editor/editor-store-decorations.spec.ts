import type { Subscription } from 'rxjs';
import {
  projectBorderFrame,
  projectCompassRose,
  setProjectBorderFrame,
  setProjectCompassRose,
} from '../map/map-decorations';
import { createMapProject, type MapProject } from '../map/map-project';
import { parseProjectFile, serializeProject } from '../map/project-file';
import { projectTheme } from '../map/themes';
import {
  EditorStore,
  type GenerateKeepChoice,
  type LabelEditing,
  type MapDecorationsChoice,
  type MapGeneration,
  type PathEditing,
} from './editor-store';
import type { GenerationClient, GenerationClientRequest } from './generation-client';
import type { ToolId } from './tools';

/**
 * The store contract of the map decorations (MapDecorationsChoice): two boolean signals, two setters
 * that accept only a different boolean, one decorationsChanged emission per accepted change, no undo
 * step, a silent resync on New and Open. New members are reached through
 * `store as unknown as MapDecorationsChoice`; settings are read through the map-decorations helpers.
 * State is read from signals and project fields. Undo and redo are used only where no draft, drag or
 * edit is open.
 */

const OPTS = { seed: 7, style: 'islands', landAmount: 0.4, decorate: true };
const tid = (id: string): ToolId => id as unknown as ToolId;

interface PendingRequest {
  request: GenerationClientRequest;
  resolve(value: unknown): void;
  reject(error: unknown): void;
}

class FakeGenerationClient {
  readonly calls: PendingRequest[] = [];
  readonly generate = vi.fn((request: GenerationClientRequest): Promise<unknown> => {
    return new Promise((resolve, reject) => {
      this.calls.push({ request, resolve, reject });
    });
  });
  readonly dispose = vi.fn();
}

interface LooseDialogGeneration {
  generateMapFromDialog(options: unknown, keepExisting?: unknown): Promise<string>;
}

/** What a listener sees at the moment decorationsChanged emits. */
interface EmissionSeen {
  frameSignal: boolean;
  compassSignal: boolean;
  frameStored: boolean;
  compassStored: boolean;
}

describe('EditorStore map decorations', () => {
  let store: EditorStore;
  let choice: MapDecorationsChoice;
  let emitted: EmissionSeen[];
  let subscriptions: Subscription[];

  beforeEach(() => {
    store = new EditorStore();
    store.loadProject(createMapProject({ width: 256, height: 192 }));
    choice = store as unknown as MapDecorationsChoice;
    emitted = [];
    subscriptions = [
      choice.decorationsChanged.subscribe(() => {
        // Captured at emission time: the state must already reflect the change.
        emitted.push({
          frameSignal: choice.borderFrame(),
          compassSignal: choice.compassRose(),
          frameStored: projectBorderFrame(store.project),
          compassStored: projectCompassRose(store.project),
        });
      }),
    ];
  });

  afterEach(() => {
    for (const s of subscriptions.splice(0)) s.unsubscribe();
    vi.restoreAllMocks();
  });

  function projectWith(frame: boolean, compass: boolean): MapProject {
    const source = createMapProject({ width: 256, height: 192 });
    setProjectBorderFrame(source, frame);
    setProjectCompassRose(source, compass);
    const result = parseProjectFile(serializeProject(source));
    if (!result.ok) throw new Error(result.error);
    return result.project;
  }

  describe('the setters', () => {
    it('starts with both signals false and settings of only the name', () => {
      expect(choice.borderFrame()).toBe(false);
      expect(choice.compassRose()).toBe(false);
      expect(Object.keys(store.project.settings)).toEqual(['name']);
    });

    it('turns the frame on: updates the project and the signal, emits once and returns true', () => {
      expect(choice.setBorderFrame(true)).toBe(true);
      expect(choice.borderFrame()).toBe(true);
      expect(choice.compassRose()).toBe(false);
      expect(projectBorderFrame(store.project)).toBe(true);
      expect(emitted).toEqual([{ frameSignal: true, compassSignal: false, frameStored: true, compassStored: false }]);
    });

    it('turns the compass on: updates the project and the signal, emits once and returns true', () => {
      expect(choice.setCompassRose(true)).toBe(true);
      expect(choice.compassRose()).toBe(true);
      expect(choice.borderFrame()).toBe(false);
      expect(projectCompassRose(store.project)).toBe(true);
      expect(emitted).toEqual([{ frameSignal: false, compassSignal: true, frameStored: false, compassStored: true }]);
    });

    it('turns each one off again and leaves settings with exactly the name', () => {
      choice.setBorderFrame(true);
      choice.setCompassRose(true);
      emitted.length = 0;
      expect(choice.setBorderFrame(false)).toBe(true);
      expect(Object.keys(store.project.settings)).toEqual(['name', 'compassRose']);
      expect(choice.setCompassRose(false)).toBe(true);
      expect(Object.keys(store.project.settings)).toEqual(['name']);
      expect(choice.borderFrame()).toBe(false);
      expect(choice.compassRose()).toBe(false);
      expect(emitted.length).toBe(2);
    });

    it('rejects every value that is not a boolean without change or emission, and never throws', () => {
      const values: unknown[] = ['true', 'false', 'on', '', 1, 0, null, undefined, {}, [], [true], { checked: true }];
      for (const value of values) {
        expect(() => choice.setBorderFrame(value), JSON.stringify(value)).not.toThrow();
        expect(choice.setBorderFrame(value), JSON.stringify(value)).toBe(false);
        expect(() => choice.setCompassRose(value), JSON.stringify(value)).not.toThrow();
        expect(choice.setCompassRose(value), JSON.stringify(value)).toBe(false);
      }
      expect(choice.borderFrame()).toBe(false);
      expect(choice.compassRose()).toBe(false);
      expect(Object.keys(store.project.settings)).toEqual(['name']);
      expect(emitted).toEqual([]);
    });

    it('treats the current value as a no-op without emission', () => {
      expect(choice.setBorderFrame(false)).toBe(false);
      expect(choice.setCompassRose(false)).toBe(false);
      expect(choice.setBorderFrame(true)).toBe(true);
      expect(choice.setBorderFrame(true)).toBe(false);
      expect(choice.setCompassRose(true)).toBe(true);
      expect(choice.setCompassRose(true)).toBe(false);
      expect(emitted.length).toBe(2);
    });

    it('keeps a value after a rejected one', () => {
      choice.setBorderFrame(true);
      expect(choice.setBorderFrame('no')).toBe(false);
      expect(choice.borderFrame()).toBe(true);
      expect(projectBorderFrame(store.project)).toBe(true);
    });

    it('leaves the theme and the name alone', () => {
      store.project.settings.name = 'Kept';
      expect(store.setTheme('parchment')).toBe(true);
      choice.setBorderFrame(true);
      choice.setCompassRose(true);
      choice.setBorderFrame(false);
      expect(store.project.settings.name).toBe('Kept');
      expect(projectTheme(store.project)).toBe('parchment');
      expect(store.theme()).toBe('parchment');
      expect(projectCompassRose(store.project)).toBe(true);
    });
  });

  describe('a toggle is not an undo step', () => {
    it('adds no undo step to a fresh map when a decoration is toggled', () => {
      choice.setBorderFrame(true);
      choice.setCompassRose(true);
      expect(store.canUndo()).toBe(false);
      expect(store.canRedo()).toBe(false);
    });

    it('keeps the undo and redo stacks, and undo and redo leave both settings alone', () => {
      store.selectTool(tid('place-symbol'));
      store.placeSymbol({ x: 20, y: 20 });
      expect(store.canUndo()).toBe(true);

      choice.setBorderFrame(true);
      expect(store.canUndo()).toBe(true);
      expect(store.canRedo()).toBe(false);

      // The one undo step is the symbol, not the toggle.
      store.undo();
      expect(store.project.symbols.length).toBe(0);
      expect(choice.borderFrame()).toBe(true);
      expect(projectBorderFrame(store.project)).toBe(true);
      expect(store.canUndo()).toBe(false);
      expect(store.canRedo()).toBe(true);

      // A toggle leaves the redo stack alone.
      choice.setCompassRose(true);
      expect(store.canRedo()).toBe(true);
      store.redo();
      expect(store.project.symbols.length).toBe(1);
      expect(choice.borderFrame()).toBe(true);
      expect(choice.compassRose()).toBe(true);
      expect(projectCompassRose(store.project)).toBe(true);
      expect(emitted.length).toBe(2);
    });

    it('leaves the rasters, symbols, selection, tool and view unchanged by a decoration toggle', () => {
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

      choice.setBorderFrame(true);
      choice.setCompassRose(true);

      expect(Array.from(store.project.terrain)).toEqual(Array.from(terrain));
      expect(Array.from(store.project.biome)).toEqual(Array.from(biome));
      expect(JSON.stringify(store.project.symbols)).toBe(symbols);
      expect(store.selectedSymbolIndex()).toBe(0);
      expect(store.activeToolId()).toBe('select-symbol');
      expect({ ...store.view() }).toEqual(view);
    });

    it('keeps a selected label', () => {
      const labels = store as unknown as LabelEditing;
      store.selectTool(tid('add-label'));
      labels.placeLabel({ x: 60, y: 60 });
      store.selectTool(tid('select-label'));
      labels.selectLabelAt({ x: 60, y: 60 });
      labels.endLabelDrag();
      expect(labels.selectedLabelIndex()).toBe(0);

      choice.setBorderFrame(true);

      expect(labels.selectedLabelIndex()).toBe(0);
      expect(store.activeToolId()).toBe('select-label');
      expect(store.project.labels.length).toBe(1);
    });

    it('keeps an open path draft when a decoration is toggled', () => {
      const paths = store as unknown as PathEditing;
      store.selectTool(tid('draw-path'));
      store.addPathPoint({ x: 10, y: 10 });
      store.addPathPoint({ x: 40, y: 30 });
      const draft = JSON.stringify(paths.draftPath());
      expect(paths.draftPath()?.length).toBe(2);

      choice.setCompassRose(true);
      choice.setBorderFrame(true);

      expect(JSON.stringify(paths.draftPath())).toBe(draft);
      expect(store.project.paths.length).toBe(0);
      expect(store.activeToolId()).toBe('draw-path');
    });
  });

  describe('edits never change the settings', () => {
    it('keeps both settings through a terrain stroke, a symbol, a path and a label edit and their undo', () => {
      choice.setBorderFrame(true);
      choice.setCompassRose(true);
      store.selectTool(tid('land'));
      store.beginStroke({ x: 40, y: 40 });
      store.endStroke();
      store.selectTool(tid('place-symbol'));
      store.placeSymbol({ x: 50, y: 50 });
      store.selectTool(tid('draw-path'));
      store.addPathPoint({ x: 10, y: 10 });
      store.addPathPoint({ x: 80, y: 40 });
      store.finishPath();
      const labels = store as unknown as LabelEditing;
      store.selectTool(tid('add-label'));
      labels.placeLabel({ x: 90, y: 90 });
      expect(store.project.labels.length).toBe(1);
      expect(choice.borderFrame()).toBe(true);
      expect(choice.compassRose()).toBe(true);

      while (store.canUndo()) store.undo();
      expect(choice.borderFrame()).toBe(true);
      expect(choice.compassRose()).toBe(true);
      expect(projectBorderFrame(store.project)).toBe(true);
      expect(projectCompassRose(store.project)).toBe(true);
      while (store.canRedo()) store.redo();
      expect(choice.borderFrame()).toBe(true);
      expect(projectCompassRose(store.project)).toBe(true);
      expect(emitted.length).toBe(2);
    });
  });

  describe('New and Open', () => {
    it('starts New with both off without emitting decorationsChanged', () => {
      choice.setBorderFrame(true);
      choice.setCompassRose(true);
      emitted.length = 0;
      store.newProject();
      expect(choice.borderFrame()).toBe(false);
      expect(choice.compassRose()).toBe(false);
      expect(Object.keys(store.project.settings)).toEqual(['name']);
      expect(emitted).toEqual([]);
    });

    it('restores the values of an opened project without emitting decorationsChanged', () => {
      const cases: Array<[boolean, boolean]> = [
        [true, false],
        [false, true],
        [true, true],
        [false, false],
      ];
      for (const [frame, compass] of cases) {
        store.loadProject(projectWith(frame, compass));
        expect(choice.borderFrame(), `${frame} ${compass}`).toBe(frame);
        expect(choice.compassRose(), `${frame} ${compass}`).toBe(compass);
        expect(projectBorderFrame(store.project), `${frame} ${compass}`).toBe(frame);
        expect(projectCompassRose(store.project), `${frame} ${compass}`).toBe(compass);
      }
      expect(emitted).toEqual([]);
    });

    it('already reflects the new values when projectReplaced emits', () => {
      const seen: Array<[boolean, boolean]> = [];
      subscriptions.push(store.projectReplaced.subscribe(() => seen.push([choice.borderFrame(), choice.compassRose()])));
      store.loadProject(projectWith(true, false));
      store.newProject();
      store.loadProject(projectWith(false, true));
      expect(seen).toEqual([
        [true, false],
        [false, false],
        [false, true],
      ]);
    });

    it('switches on the new project after New', () => {
      choice.setBorderFrame(true);
      store.newProject();
      expect(choice.setBorderFrame(true)).toBe(true);
      expect(projectBorderFrame(store.project)).toBe(true);
    });

    it('opens an old project with both off after a decorated one', () => {
      store.loadProject(projectWith(true, true));
      store.loadProject(createMapProject({ width: 256, height: 192 }));
      expect(choice.borderFrame()).toBe(false);
      expect(choice.compassRose()).toBe(false);
    });
  });

  describe('generation never changes the settings', () => {
    let client: FakeGenerationClient;
    let nextCell: number;

    beforeEach(() => {
      client = new FakeGenerationClient();
      (store as unknown as MapGeneration).setGenerationClient(client as unknown as GenerationClient);
      nextCell = 0;
    });

    function result(): Record<string, unknown> {
      const p = store.project;
      const terrain = p.terrain.slice();
      terrain[nextCell] = (terrain[nextCell] + 1) % 3;
      nextCell++;
      return { columns: p.columns, rows: p.rows, terrain, biome: p.biome.slice(), symbols: [] };
    }

    const lastCall = (): PendingRequest => client.calls[client.calls.length - 1];

    it('keeps both settings through generateMap and through the dialog generation with keep on and off', async () => {
      choice.setBorderFrame(true);
      choice.setCompassRose(true);
      const first = (store as unknown as MapGeneration).generateMap(OPTS);
      lastCall().resolve(result());
      expect(await first).toBe('applied');
      for (const keep of [true, false]) {
        const pending = (store as unknown as LooseDialogGeneration).generateMapFromDialog(OPTS, keep);
        lastCall().resolve(result());
        expect(await pending, `keep ${keep}`).toBe('applied');
      }
      expect(choice.borderFrame()).toBe(true);
      expect(choice.compassRose()).toBe(true);
      expect(projectBorderFrame(store.project)).toBe(true);
      expect(projectCompassRose(store.project)).toBe(true);
    });

    it('leaves the dialog markers alone when a decoration changes after a dialog generation', async () => {
      const keep = store as unknown as GenerateKeepChoice;
      const dialog = store as unknown as { dialogGenerationOnTop: () => boolean };
      const pending = (store as unknown as LooseDialogGeneration).generateMapFromDialog(OPTS, false);
      lastCall().resolve(result());
      await pending;
      expect(dialog.dialogGenerationOnTop()).toBe(true);
      expect(keep.dialogGenerationClearedOnTop()).toBe(true);

      choice.setBorderFrame(true);
      choice.setCompassRose(true);

      expect(dialog.dialogGenerationOnTop()).toBe(true);
      expect(keep.dialogGenerationClearedOnTop()).toBe(true);
      expect(store.canUndo()).toBe(true);
    });
  });
});
