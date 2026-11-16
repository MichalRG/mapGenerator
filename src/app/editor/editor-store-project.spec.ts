import { DEFAULT_BRUSH_RADIUS } from '../map/brush';
import { BiomeCode, TerrainCode } from '../map/catalog';
import { COORDINATE_PLACEHOLDER, fitView } from '../map/coordinates';
import { createMapProject, type CellRect, type MapProject } from '../map/map-project';
import { EditorStore } from './editor-store';

// Deep-comparing two full 512 x 512 maps is slow on a loaded machine; keep the assertion, allow more time.
const FULL_MAP_COMPARE_TIMEOUT_MS = 30_000;

function paint(store: EditorStore, x = 100, y = 100): void {
  store.selectTool('land');
  store.beginStroke({ x, y });
  store.endStroke();
}

function allBytes(bytes: Uint8Array, value: number): boolean {
  return bytes.every((v) => v === value);
}

function rects(store: EditorStore): CellRect[] {
  const seen: CellRect[] = [];
  store.regionChanged.subscribe((r) => seen.push(r));
  return seen;
}

function replacements(store: EditorStore): MapProject[] {
  const seen: MapProject[] = [];
  store.projectReplaced.subscribe((p) => seen.push(p));
  return seen;
}

function insideGrid(rect: CellRect, project: MapProject): boolean {
  return (
    rect.minCol >= 0 &&
    rect.minRow >= 0 &&
    rect.maxCol < project.columns &&
    rect.maxRow < project.rows &&
    rect.minCol <= rect.maxCol &&
    rect.minRow <= rect.maxRow
  );
}

function loaded(width = 1000, height = 600): MapProject {
  const p = createMapProject({ width, height });
  p.settings.name = 'Loaded';
  return p;
}

describe('EditorStore project replacement', () => {
  let store: EditorStore;

  beforeEach(() => {
    store = new EditorStore();
  });

  describe('project getter', () => {
    it('returns the same project object until it is replaced', () => {
      expect(store.project).toBe(store.project);
      const first = store.project;
      store.newProject();
      expect(store.project).not.toBe(first);
      expect(store.project).toBe(store.project);
    });
  });

  describe('newProject', () => {
    it('installs a project object different from the old one', () => {
      const old = store.project;
      store.newProject();
      expect(store.project).not.toBe(old);
    });

    it('installs a project deep-equal to createMapProject() after painting', () => {
      paint(store);
      expect(allBytes(store.project.terrain, TerrainCode.Sea)).toBe(false);
      store.newProject();
      expect(store.project).toEqual(createMapProject());
      expect(store.project.width).toBe(2048);
      expect(store.project.height).toBe(2048);
      expect(store.project.settings.name).toBe('Untitled map');
      expect(allBytes(store.project.terrain, TerrainCode.Sea)).toBe(true);
      expect(allBytes(store.project.biome, BiomeCode.None)).toBe(true);
    }, FULL_MAP_COMPARE_TIMEOUT_MS);

    it('replaces a loaded project of another size with the default size', () => {
      store.loadProject(loaded(1000, 600));
      store.newProject();
      expect(store.project.width).toBe(2048);
      expect(store.project.height).toBe(2048);
      expect(store.project.columns).toBe(512);
    });

    it('installs a different project each time it is called', () => {
      store.newProject();
      const first = store.project;
      store.newProject();
      expect(store.project).not.toBe(first);
    });

    it('creates a fresh history so Undo and Redo are unavailable', () => {
      paint(store);
      store.undo();
      paint(store, 300, 300);
      expect(store.canUndo()).toBe(true);
      store.undo();
      expect(store.canRedo()).toBe(true);
      store.newProject();
      expect(store.canUndo()).toBe(false);
      expect(store.canRedo()).toBe(false);
    });

    it('does not change the active tool or the brush radius', () => {
      store.selectTool('forest');
      store.setBrushRadius(48);
      store.newProject();
      expect(store.activeToolId()).toBe('forest');
      expect(store.brushRadius()).toBe(48);
    });

    it('does not reset the brush radius to the default', () => {
      store.setBrushRadius(DEFAULT_BRUSH_RADIUS + 10);
      store.newProject();
      expect(store.brushRadius()).toBe(DEFAULT_BRUSH_RADIUS + 10);
    });
  });

  describe('loadProject', () => {
    it('installs the given object as-is', () => {
      const project = loaded();
      store.loadProject(project);
      expect(store.project).toBe(project);
    });

    it('installs a project different from the old one', () => {
      const old = store.project;
      store.loadProject(loaded());
      expect(store.project).not.toBe(old);
    });

    it('creates a fresh history so Undo and Redo are unavailable', () => {
      paint(store);
      store.undo();
      paint(store, 300, 300);
      store.loadProject(loaded());
      expect(store.canUndo()).toBe(false);
      expect(store.canRedo()).toBe(false);
    });

    it('does not change the active tool or the brush radius', () => {
      store.selectTool('sand');
      store.setBrushRadius(12);
      store.loadProject(loaded());
      expect(store.activeToolId()).toBe('sand');
      expect(store.brushRadius()).toBe(12);
    });

    it('does not mutate the project it is given', () => {
      const project = loaded();
      const terrain = new Uint8Array(project.terrain);
      store.loadProject(project);
      expect(Array.from(project.terrain)).toEqual(Array.from(terrain));
      expect(project.settings.name).toBe('Loaded');
    });
  });

  describe('pointer and view', () => {
    it('shows the coordinate placeholder right after newProject', () => {
      store.setPointer({ x: 10, y: 10 });
      expect(store.coordinateText()).not.toBe(COORDINATE_PLACEHOLDER);
      store.newProject();
      expect(store.pointerMapPosition()).toBeNull();
      expect(store.coordinateText()).toBe(COORDINATE_PLACEHOLDER);
    });

    it('shows the coordinate placeholder right after loadProject', () => {
      store.setPointer({ x: 10, y: 10 });
      store.loadProject(loaded());
      expect(store.pointerMapPosition()).toBeNull();
      expect(store.coordinateText()).toBe(COORDINATE_PLACEHOLDER);
    });

    it('uses the loaded project dimensions for the coordinate text', () => {
      expect(store.coordinateText()).toBe(COORDINATE_PLACEHOLDER);
      store.setPointer({ x: 1500, y: 1500 });
      expect(store.coordinateText()).toBe('x: 1500, y: 1500');
      store.loadProject(loaded(1000, 600));
      store.setPointer({ x: 999, y: 599 });
      expect(store.coordinateText()).toBe('x: 999, y: 599');
      store.setPointer({ x: 1000, y: 0 });
      expect(store.coordinateText()).toBe(COORDINATE_PLACEHOLDER);
      store.setPointer({ x: 0, y: 600 });
      expect(store.coordinateText()).toBe(COORDINATE_PLACEHOLDER);
      store.setPointer({ x: 1500, y: 100 });
      expect(store.coordinateText()).toBe(COORDINATE_PLACEHOLDER);
    });

    it('uses the default dimensions again after newProject replaces a smaller project', () => {
      store.loadProject(loaded(1000, 600));
      store.newProject();
      store.setPointer({ x: 1500, y: 1500 });
      expect(store.coordinateText()).toBe('x: 1500, y: 1500');
    });

    it('fits the loaded project to the viewport', () => {
      store.setViewportSize(800, 600);
      store.zoomIn();
      store.panBy(50, 70);
      store.loadProject(loaded(1000, 600));
      expect(store.view()).toEqual(fitView(1000, 600, 800, 600));
    });

    it('fits the new default project to the viewport after the view was moved', () => {
      store.setViewportSize(800, 600);
      store.zoomIn();
      store.panBy(50, 70);
      store.newProject();
      expect(store.view()).toEqual(fitView(2048, 2048, 800, 600));
    });

    it('keeps the viewport size so a later resetView fits the replaced project', () => {
      store.setViewportSize(900, 500);
      store.loadProject(loaded(1000, 600));
      store.zoomOut();
      store.resetView();
      expect(store.view()).toEqual(fitView(1000, 600, 900, 500));
    });

    it('updates the zoom text to the fitted view of the replaced project', () => {
      store.setViewportSize(1000, 1000);
      store.loadProject(createMapProject({ width: 500, height: 500 }));
      expect(store.zoomText()).toBe(`${Math.round(fitView(500, 500, 1000, 1000).scale * 100)}%`);
      expect(store.zoomText()).toBe('200%');
    });
  });

  describe('projectReplaced', () => {
    it('emits exactly once with the new project for newProject', () => {
      const seen = replacements(store);
      store.newProject();
      expect(seen.length).toBe(1);
      expect(seen[0]).toBe(store.project);
    });

    it('emits exactly once with the given project for loadProject', () => {
      const seen = replacements(store);
      const project = loaded();
      store.loadProject(project);
      expect(seen.length).toBe(1);
      expect(seen[0]).toBe(project);
    });

    it('emits once per replacement', () => {
      const seen = replacements(store);
      store.newProject();
      store.loadProject(loaded());
      store.newProject();
      expect(seen.length).toBe(3);
      expect(seen[0]).not.toBe(seen[2]);
    });

    it('does not emit for painting, undo, redo or view changes', () => {
      const seen = replacements(store);
      paint(store);
      store.undo();
      store.redo();
      store.setViewportSize(800, 600);
      store.zoomIn();
      store.panBy(5, 5);
      store.resetView();
      expect(seen.length).toBe(0);
    });

    it('has the new project, fitted view, fresh history and cleared pointer when a subscriber runs', () => {
      store.setViewportSize(800, 600);
      paint(store);
      store.setPointer({ x: 5, y: 5 });
      const project = loaded(1000, 600);
      const states: {
        project: MapProject;
        view: unknown;
        canUndo: boolean;
        canRedo: boolean;
        coordinates: string;
      }[] = [];
      store.projectReplaced.subscribe(() => {
        states.push({
          project: store.project,
          view: store.view(),
          canUndo: store.canUndo(),
          canRedo: store.canRedo(),
          coordinates: store.coordinateText(),
        });
      });
      store.loadProject(project);
      expect(states.length).toBe(1);
      expect(states[0].project).toBe(project);
      expect(states[0].view).toEqual(fitView(1000, 600, 800, 600));
      expect(states[0].canUndo).toBe(false);
      expect(states[0].canRedo).toBe(false);
      expect(states[0].coordinates).toBe(COORDINATE_PLACEHOLDER);
    });

    it('has the default project and fitted view when a subscriber runs after newProject', () => {
      store.setViewportSize(800, 600);
      store.loadProject(loaded(1000, 600));
      let seenWidth = 0;
      let seenView: unknown = null;
      store.projectReplaced.subscribe(() => {
        seenWidth = store.project.width;
        seenView = store.view();
      });
      store.newProject();
      expect(seenWidth).toBe(2048);
      expect(seenView).toEqual(fitView(2048, 2048, 800, 600));
    });
  });

  describe('strokes across a replacement', () => {
    it('drops an in-progress stroke on newProject without adding an undo step', () => {
      store.selectTool('land');
      store.beginStroke({ x: 100, y: 100 });
      store.newProject();
      expect(store.canUndo()).toBe(false);
      store.extendStroke({ x: 200, y: 200 });
      store.endStroke();
      expect(store.canUndo()).toBe(false);
      expect(allBytes(store.project.terrain, TerrainCode.Sea)).toBe(true);
    });

    it('leaves a loaded project unchanged when a stroke begun before is extended and ended after', () => {
      const project = loaded(200, 200);
      store.selectTool('land');
      store.beginStroke({ x: 50, y: 50 });
      store.loadProject(project);
      const seen = rects(store);
      store.extendStroke({ x: 120, y: 120 });
      store.extendStroke({ x: 150, y: 50 });
      store.endStroke();
      expect(seen).toEqual([]);
      expect(allBytes(project.terrain, TerrainCode.Sea)).toBe(true);
      expect(allBytes(project.biome, BiomeCode.None)).toBe(true);
      expect(store.canUndo()).toBe(false);
      expect(store.canRedo()).toBe(false);
    });

    it('does not let a stroke from before the replacement undo anything in the new project', () => {
      store.selectTool('land');
      store.beginStroke({ x: 50, y: 50 });
      store.loadProject(loaded(200, 200));
      store.endStroke();
      const seen = rects(store);
      store.undo();
      expect(seen).toEqual([]);
      expect(store.canUndo()).toBe(false);
    });

    it('paints into the new project with rects inside the new grid', () => {
      const project = loaded(100, 60);
      store.loadProject(project);
      const seen = rects(store);
      store.selectTool('land');
      store.setBrushRadius(32);
      store.beginStroke({ x: 50, y: 30 });
      store.extendStroke({ x: 99, y: 59 });
      store.endStroke();
      expect(seen.length).toBeGreaterThan(0);
      for (const rect of seen) expect(insideGrid(rect, project), JSON.stringify(rect)).toBe(true);
      expect(project.terrain.some((v) => v === TerrainCode.Land)).toBe(true);
      expect(store.canUndo()).toBe(true);
    });

    it('paints near the edge of a loaded 1000x600 project and undoes it', () => {
      const project = loaded(1000, 600);
      store.loadProject(project);
      const seen = rects(store);
      store.selectTool('land');
      store.setBrushRadius(32);
      store.beginStroke({ x: 999, y: 599 });
      store.endStroke();
      expect(project.terrain[project.terrain.length - 1]).toBe(TerrainCode.Land);
      for (const rect of seen) expect(insideGrid(rect, project)).toBe(true);
      store.undo();
      expect(allBytes(project.terrain, TerrainCode.Sea)).toBe(true);
      expect(store.canUndo()).toBe(false);
      expect(store.canRedo()).toBe(true);
    });

    it('emits no rect and changes nothing when undo is called straight after a replacement', () => {
      paint(store);
      const project = loaded(200, 200);
      store.loadProject(project);
      const seen = rects(store);
      store.undo();
      store.redo();
      expect(seen).toEqual([]);
      expect(allBytes(project.terrain, TerrainCode.Sea)).toBe(true);
      expect(store.canUndo()).toBe(false);
      expect(store.canRedo()).toBe(false);
    });

    it('emits no rect when undo is called straight after newProject', () => {
      paint(store);
      store.newProject();
      const seen = rects(store);
      store.undo();
      expect(seen).toEqual([]);
      expect(allBytes(store.project.terrain, TerrainCode.Sea)).toBe(true);
    });

    it('only undoes the stroke made after the replacement', () => {
      paint(store);
      const project = loaded(200, 200);
      store.loadProject(project);
      paint(store, 100, 100);
      expect(project.terrain.some((v) => v === TerrainCode.Land)).toBe(true);
      store.undo();
      expect(allBytes(project.terrain, TerrainCode.Sea)).toBe(true);
      expect(store.canUndo()).toBe(false);
    });

    it('does not touch the old project when painting after the replacement', () => {
      const old = store.project;
      const before = new Uint8Array(old.terrain);
      store.newProject();
      paint(store, 300, 300);
      expect(Array.from(old.terrain)).toEqual(Array.from(before));
    });
  });
});
