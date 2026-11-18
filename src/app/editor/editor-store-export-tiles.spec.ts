import { TerrainCode } from '../map/catalog';
import { createMapProject } from '../map/map-project';
import { serializeProject } from '../map/project-file';
import { EditorStore, type ExportDialogState, type ExportRunState } from './editor-store';
import type { ToolId } from './tools';

/**
 * The store contract of the tiled export (P1 EXPORT X2, AC7, AC8, AC24, AC27): the remembered Layout and
 * Tile size with setters that ignore invalid input, 8x accepted only while the layout is Tiles (a
 * remembered 8x stands when the layout goes back to Single image), the choices surviving Close, New and
 * Open without being undo steps or saved, and Cancel refused when no tiled export runs. New members are
 * reached through local interfaces and `store as unknown as` casts, so no assertion depends on the
 * declared types of the not-yet-widened scale signal.
 */

interface TileChoiceShape {
  readonly exportLayout: () => unknown;
  readonly exportTileSize: () => unknown;
  setExportLayout(input: unknown): void;
  setExportTileSize(input: unknown): void;
}

interface CancelShape {
  requestExportCancel(): boolean;
}

interface ScaleShape {
  readonly exportScale: () => unknown;
  setExportScale(input: unknown): void;
}

const tid = (id: string): ToolId => id as unknown as ToolId;

describe('EditorStore tiled export choices', () => {
  let store: EditorStore;
  let tiles: TileChoiceShape;
  let scale: ScaleShape;
  let ex: ExportDialogState;
  let run: ExportRunState;
  let cancel: CancelShape;

  beforeEach(() => {
    store = new EditorStore();
    store.loadProject(createMapProject({ width: 256, height: 192 }));
    tiles = store as unknown as TileChoiceShape;
    scale = store as unknown as ScaleShape;
    ex = store as unknown as ExportDialogState;
    run = store as unknown as ExportRunState;
    cancel = store as unknown as CancelShape;
  });

  describe('Layout and Tile size', () => {
    it('start as Single image and 4096 px', () => {
      expect(tiles.exportLayout()).toBe('single');
      expect(tiles.exportTileSize()).toBe(4096);
    });

    it('accept the two layouts and the two tile sizes', () => {
      tiles.setExportLayout('tiles');
      expect(tiles.exportLayout()).toBe('tiles');
      tiles.setExportLayout('single');
      expect(tiles.exportLayout()).toBe('single');
      tiles.setExportTileSize(2048);
      expect(tiles.exportTileSize()).toBe(2048);
      tiles.setExportTileSize(4096);
      expect(tiles.exportTileSize()).toBe(4096);
    });

    it('ignore invalid input, including prototype keys, and leave the values unchanged', () => {
      tiles.setExportLayout('tiles');
      tiles.setExportTileSize(2048);
      for (const bad of ['Tiles', 'tile', '', 'constructor', '__proto__', 'toString', 1, null, undefined, {}, ['single']]) {
        tiles.setExportLayout(bad);
        expect(tiles.exportLayout(), `layout ${String(bad)}`).toBe('tiles');
      }
      for (const bad of [0, 1024, 8192, 4095, 2048.5, -2048, NaN, Infinity, '4096', 'constructor', null, undefined, {}]) {
        tiles.setExportTileSize(bad);
        expect(tiles.exportTileSize(), `tile size ${String(bad)}`).toBe(2048);
      }
    });

    it('keep Layout and Tile size when the dialog is closed and reopened, and across New and Open', () => {
      tiles.setExportLayout('tiles');
      tiles.setExportTileSize(2048);
      ex.openExportDialog();
      ex.closeExportDialog();
      ex.openExportDialog();
      expect([tiles.exportLayout(), tiles.exportTileSize()]).toEqual(['tiles', 2048]);
      store.newProject();
      expect([tiles.exportLayout(), tiles.exportTileSize()]).toEqual(['tiles', 2048]);
      store.loadProject(createMapProject({ width: 128, height: 128 }));
      expect([tiles.exportLayout(), tiles.exportTileSize()]).toEqual(['tiles', 2048]);
    });

    it('make no undo step for Layout or Tile size, and undo and redo leave them as they are', () => {
      expect(store.canUndo()).toBe(false);
      tiles.setExportLayout('tiles');
      tiles.setExportTileSize(2048);
      ex.openExportDialog();
      ex.closeExportDialog();
      expect(store.canUndo()).toBe(false);
      expect(store.canRedo()).toBe(false);

      store.selectTool(tid('land'));
      store.beginStroke({ x: 32, y: 32 });
      store.endStroke();
      expect(store.canUndo()).toBe(true);
      tiles.setExportTileSize(4096);
      store.undo();
      expect(store.project.terrain.some((t: number) => t === TerrainCode.Land)).toBe(false);
      expect([tiles.exportLayout(), tiles.exportTileSize()]).toEqual(['tiles', 4096]);
      store.redo();
      expect([tiles.exportLayout(), tiles.exportTileSize()]).toEqual(['tiles', 4096]);
    });

    it('leave what Save writes unchanged for Layout and Tile size', () => {
      const before = serializeProject(store.project);
      tiles.setExportLayout('tiles');
      tiles.setExportTileSize(2048);
      scale.setExportScale(1);
      ex.openExportDialog();
      expect(serializeProject(store.project)).toBe(before);
      // Anchor: the choices really changed, so the equality above says something.
      expect(tiles.exportLayout()).toBe('tiles');
      expect(tiles.exportTileSize()).toBe(2048);
    });
  });

  describe('the 8x scale', () => {
    it('is ignored while the layout is Single image and accepted while it is Tiles', () => {
      scale.setExportScale(2);
      scale.setExportScale(8);
      expect(scale.exportScale()).toBe(2);

      tiles.setExportLayout('tiles');
      scale.setExportScale(8);
      expect(scale.exportScale()).toBe(8);
    });

    it('stands as remembered when the layout goes back to Single image, until another scale is chosen', () => {
      tiles.setExportLayout('tiles');
      scale.setExportScale(8);
      tiles.setExportLayout('single');
      expect(scale.exportScale()).toBe(8);

      // 8 cannot be chosen again in Single image, but an allowed scale replaces it.
      scale.setExportScale(8);
      expect(scale.exportScale()).toBe(8);
      scale.setExportScale(4);
      expect(scale.exportScale()).toBe(4);
      scale.setExportScale(8);
      expect(scale.exportScale()).toBe(4);
    });

    it('still ignores every other invalid scale in Tiles', () => {
      tiles.setExportLayout('tiles');
      scale.setExportScale(4);
      for (const bad of [0, 3, 16, -1, 1.5, NaN, Infinity, '8', '8x', null, undefined, {}, 'constructor']) {
        scale.setExportScale(bad);
        expect(scale.exportScale(), `scale ${String(bad)}`).toBe(4);
      }
    });

    it('is kept across Close, New and Open like the other choices', () => {
      tiles.setExportLayout('tiles');
      scale.setExportScale(8);
      ex.openExportDialog();
      ex.closeExportDialog();
      store.newProject();
      store.loadProject(createMapProject({ width: 128, height: 128 }));
      expect(scale.exportScale()).toBe(8);
      expect(tiles.exportLayout()).toBe('tiles');
    });
  });

  describe('Cancel', () => {
    it('is refused while no export runs', () => {
      expect(cancel.requestExportCancel()).toBe(false);
      expect(run.exporting()).toBe(false);
      expect(run.exportStatus()).toBe('');
    });

    it('is refused for a running single-image export and changes nothing', () => {
      expect(run.beginExport()).toBe(true);
      expect(cancel.requestExportCancel()).toBe(false);
      expect(run.exporting()).toBe(true);
      expect(run.exportStatus()).toBe('Exporting…');
      run.finishExport('Exported untitled-map.png (256 × 192 px).');
      expect(cancel.requestExportCancel()).toBe(false);
      expect(run.exportStatus()).toBe('Exported untitled-map.png (256 × 192 px).');
    });
  });
});
