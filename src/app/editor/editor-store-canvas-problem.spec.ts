import { createMapProject } from '../map/map-project';
import { serializeProject } from '../map/project-file';
import { EditorStore, type CanvasProblemReport, type LayerVisibility } from './editor-store';

/**
 * P1 DEBT D2 (AC16, AC18): the canvas reports a problem (a hidden-terrain mask that could not be
 * allocated) through the store, because MapCanvas and the Toolbar are siblings. canvasMessage is '' while
 * there is none; only a non-blank string is accepted; New and Open clear it; a report never changes the
 * hidden layers, the file settings or the undo history. New members come through the exported interface.
 */

const MASK_MESSAGE = 'Could not show the hidden Land layer: no memory.';

describe('EditorStore canvas problem report', () => {
  let store: EditorStore;
  let report: CanvasProblemReport;
  let layers: LayerVisibility;

  beforeEach(() => {
    store = new EditorStore();
    report = store as unknown as CanvasProblemReport;
    layers = store as unknown as LayerVisibility;
  });

  it('starts without a canvas message', () => {
    expect(report.canvasMessage()).toBe('');
  });

  it('shows the message that is reported and replaces it with a later one', () => {
    report.reportCanvasProblem(MASK_MESSAGE);
    expect(report.canvasMessage()).toBe(MASK_MESSAGE);
    report.reportCanvasProblem('Could not show the hidden Water layer: no memory.');
    expect(report.canvasMessage()).toBe('Could not show the hidden Water layer: no memory.');
  });

  it('ignores input that is not a non-blank string and keeps the earlier message', () => {
    report.reportCanvasProblem(MASK_MESSAGE);
    for (const bad of [undefined, null, 42, true, {}, ['x'], '', '   ', '\n\t']) {
      report.reportCanvasProblem(bad);
      expect(report.canvasMessage(), String(bad)).toBe(MASK_MESSAGE);
    }
  });

  it('leaves the hidden layers, the saved hiddenLayers and the undo history as they were', () => {
    expect(layers.setLayerVisible('land', false)).toBe(true);
    report.reportCanvasProblem(MASK_MESSAGE);
    expect(report.canvasMessage()).toBe(MASK_MESSAGE);
    expect([...layers.hiddenLayers()]).toEqual(['land']);
    expect(layers.isLayerHidden('land')).toBe(true);
    const saved = JSON.parse(serializeProject(store.project)) as { settings: { hiddenLayers?: string[] } };
    expect(saved.settings.hiddenLayers).toEqual(['land']);
    expect(store.canUndo()).toBe(false);
    expect(store.canRedo()).toBe(false);
  });

  it('keeps editing working after a report', () => {
    report.reportCanvasProblem(MASK_MESSAGE);
    expect(report.canvasMessage()).toBe(MASK_MESSAGE);
    store.selectTool('land');
    store.beginStroke({ x: 100, y: 100 });
    store.endStroke();
    expect(store.canUndo()).toBe(true);
    store.undo();
    expect(store.canUndo()).toBe(false);
    expect(store.canRedo()).toBe(true);
  });

  it('clears the message on New', () => {
    report.reportCanvasProblem(MASK_MESSAGE);
    expect(report.canvasMessage()).toBe(MASK_MESSAGE);
    store.newProject();
    expect(report.canvasMessage()).toBe('');
  });

  it('clears the message when a project is loaded, as Open does', () => {
    report.reportCanvasProblem(MASK_MESSAGE);
    expect(report.canvasMessage()).toBe(MASK_MESSAGE);
    store.loadProject(createMapProject({ width: 64, height: 48 }));
    expect(report.canvasMessage()).toBe('');
  });
});
