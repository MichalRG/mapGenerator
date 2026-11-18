import { TerrainCode } from '../map/catalog';
import { createMapProject } from '../map/map-project';
import { serializeProject } from '../map/project-file';
import { EditorStore, type ExportDialogState, type ExportRunState, type GenerateDialogState } from './editor-store';
import type { ToolId } from './tools';

/**
 * The store contract of the Export dialog (P1 EXPORT X1, AC8, AC20): the dialog flag, the remembered
 * choices (format, JPEG quality, scale) with setters that ignore invalid input, that the choices are not
 * undo steps and never reach the project file, that they survive Close, New and Open, and the run state
 * (exporting, exportStatus, beginExport, finishExport) that carries an export outcome across Close and
 * reopen. New members are reached through the exported interfaces and `store as unknown as` casts.
 * Nothing here inspects state through undo or redo while a draft or drag is open.
 */

const tid = (id: string): ToolId => id as unknown as ToolId;

describe('EditorStore export dialog state', () => {
  let store: EditorStore;
  let ex: ExportDialogState;
  let run: ExportRunState;
  let gen: GenerateDialogState;

  beforeEach(() => {
    store = new EditorStore();
    store.loadProject(createMapProject({ width: 256, height: 192 }));
    ex = store as unknown as ExportDialogState;
    run = store as unknown as ExportRunState;
    gen = store as unknown as GenerateDialogState;
  });

  const setters = (): {
    format: (input: unknown) => void;
    quality: (input: unknown) => void;
    scale: (input: unknown) => void;
  } => ({
    format: (input: unknown) => (ex as unknown as { setExportFormat(i: unknown): void }).setExportFormat(input),
    quality: (input: unknown) => (ex as unknown as { setExportQuality(i: unknown): void }).setExportQuality(input),
    scale: (input: unknown) => (ex as unknown as { setExportScale(i: unknown): void }).setExportScale(input),
  });

  describe('the dialog flag', () => {
    it('starts closed, opens idempotently and closes', () => {
      expect(ex.exportDialogOpen()).toBe(false);
      ex.openExportDialog();
      expect(ex.exportDialogOpen()).toBe(true);
      ex.openExportDialog();
      expect(ex.exportDialogOpen()).toBe(true);
      ex.closeExportDialog();
      expect(ex.exportDialogOpen()).toBe(false);
      ex.closeExportDialog();
      expect(ex.exportDialogOpen()).toBe(false);
    });

    it('is never open together with the Generate dialog, whichever is opened first', () => {
      ex.openExportDialog();
      gen.openGenerateDialog();
      expect(ex.exportDialogOpen()).toBe(true);
      expect(gen.generateDialogOpen()).toBe(false);
      ex.closeExportDialog();

      gen.openGenerateDialog();
      ex.openExportDialog();
      expect(gen.generateDialogOpen()).toBe(true);
      expect(ex.exportDialogOpen()).toBe(false);
      gen.closeGenerateDialog();

      // Anchor: with the other dialog closed, each opens normally.
      ex.openExportDialog();
      expect(ex.exportDialogOpen()).toBe(true);
    });
  });

  describe('the remembered choices', () => {
    it('start as PNG, quality 0.9 and scale 1', () => {
      expect(ex.exportFormat()).toBe('png');
      expect(ex.exportQuality()).toBe(0.9);
      expect(ex.exportScale()).toBe(1);
    });

    it('accept valid format, quality and scale values', () => {
      const set = setters();
      set.format('jpeg');
      expect(ex.exportFormat()).toBe('jpeg');
      set.format('png');
      expect(ex.exportFormat()).toBe('png');
      set.scale(4);
      expect(ex.exportScale()).toBe(4);
      set.scale(2);
      expect(ex.exportScale()).toBe(2);
      set.quality(0.8);
      expect(ex.exportQuality()).toBeCloseTo(0.8, 8);
    });

    it('snap and clamp a quality through the normaliser', () => {
      const set = setters();
      set.quality(0.77);
      expect(ex.exportQuality()).toBeCloseTo(0.75, 8);
      set.quality('0.52');
      expect(ex.exportQuality()).toBeCloseTo(0.5, 8);
      set.quality(7);
      expect(ex.exportQuality()).toBe(1);
      set.quality(0.1);
      expect(ex.exportQuality()).toBe(0.5);
    });

    it('ignore invalid input and leave the values unchanged', () => {
      const set = setters();
      set.format('jpeg');
      set.scale(2);
      set.quality(0.7);
      for (const bad of ['gif', 'jpg', '', 'constructor', '__proto__', 5, null, undefined, {}]) {
        set.format(bad);
        expect(ex.exportFormat(), `format ${String(bad)}`).toBe('jpeg');
      }
      for (const bad of [0, 3, 8, -1, 1.5, NaN, Infinity, null, undefined, {}, 'abc']) {
        set.scale(bad);
        expect(ex.exportScale(), `scale ${String(bad)}`).toBe(2);
      }
      for (const bad of ['', '   ', 'abc', NaN, Infinity, null, undefined, {}]) {
        set.quality(bad);
        expect(ex.exportQuality(), `quality ${String(bad)}`).toBeCloseTo(0.7, 8);
      }
    });

    it('are kept when the dialog is closed and reopened, and across New and Open', () => {
      const set = setters();
      set.format('jpeg');
      set.scale(4);
      set.quality(0.6);
      ex.openExportDialog();
      ex.closeExportDialog();
      ex.openExportDialog();
      expect([ex.exportFormat(), ex.exportScale()]).toEqual(['jpeg', 4]);
      expect(ex.exportQuality()).toBeCloseTo(0.6, 8);

      store.newProject();
      expect([ex.exportFormat(), ex.exportScale()]).toEqual(['jpeg', 4]);
      expect(ex.exportQuality()).toBeCloseTo(0.6, 8);

      store.loadProject(createMapProject({ width: 128, height: 128 }));
      expect([ex.exportFormat(), ex.exportScale()]).toEqual(['jpeg', 4]);
      expect(ex.exportQuality()).toBeCloseTo(0.6, 8);
    });

    it('are not undo steps, and undo and redo do not change them', () => {
      const set = setters();
      expect(store.canUndo()).toBe(false);
      set.format('jpeg');
      set.scale(2);
      set.quality(0.65);
      ex.openExportDialog();
      ex.closeExportDialog();
      expect(store.canUndo()).toBe(false);
      expect(store.canRedo()).toBe(false);

      store.selectTool(tid('land'));
      store.beginStroke({ x: 32, y: 32 });
      store.endStroke();
      expect(store.canUndo()).toBe(true);
      set.scale(4);
      store.undo();
      expect(store.project.terrain.some((t: number) => t === TerrainCode.Land)).toBe(false);
      expect(ex.exportFormat()).toBe('jpeg');
      expect(ex.exportScale()).toBe(4);
      expect(ex.exportQuality()).toBeCloseTo(0.65, 8);
      store.redo();
      expect(ex.exportScale()).toBe(4);
    });

    it('never change what Save writes', () => {
      const set = setters();
      const before = serializeProject(store.project);
      set.format('jpeg');
      set.scale(4);
      set.quality(0.55);
      ex.openExportDialog();
      expect(serializeProject(store.project)).toBe(before);
      // Anchor: the choices really changed, so the equality above says something.
      expect(ex.exportFormat()).toBe('jpeg');
      expect(ex.exportScale()).toBe(4);
    });
  });

  describe('the run state', () => {
    it('starts idle with no status', () => {
      expect(run.exporting()).toBe(false);
      expect(run.exportStatus()).toBe('');
    });

    it('begins an export once, shows Exporting… and ends with the given status', () => {
      expect(run.beginExport()).toBe(true);
      expect(run.exporting()).toBe(true);
      expect(run.exportStatus()).toBe('Exporting…');
      expect(run.beginExport()).toBe(false);
      expect(run.exporting()).toBe(true);
      run.finishExport('Exported untitled-map.png (2048 × 2048 px).');
      expect(run.exporting()).toBe(false);
      expect(run.exportStatus()).toBe('Exported untitled-map.png (2048 × 2048 px).');
      expect(run.beginExport()).toBe(true);
      expect(run.exportStatus()).toBe('Exporting…');
      run.finishExport('Could not export image: the map is too large to encode.');
      expect(run.exportStatus()).toBe('Could not export image: the map is too large to encode.');
    });

    it('keeps a running export and its final status when the dialog is closed and reopened', () => {
      ex.openExportDialog();
      expect(run.beginExport()).toBe(true);
      ex.closeExportDialog();
      expect(run.exporting()).toBe(true);
      expect(run.exportStatus()).toBe('Exporting…');
      ex.openExportDialog();
      expect(run.exporting()).toBe(true);
      run.finishExport('Exported untitled-map.png (256 × 192 px).');
      ex.closeExportDialog();
      ex.openExportDialog();
      expect(run.exporting()).toBe(false);
      expect(run.exportStatus()).toBe('Exported untitled-map.png (256 × 192 px).');
    });
  });
});
