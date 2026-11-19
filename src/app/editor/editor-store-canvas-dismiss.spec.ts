import { EditorStore, type CanvasProblemDismissal, type CanvasProblemReport } from './editor-store';
import { serializeProject } from '../map/project-file';

/**
 * P1 POLISH U1: dismissCanvasProblem clears the reported canvas problem so that the same text reported
 * again is a signal change again. New members are reached through the exported interface.
 */
describe('EditorStore canvas problem dismissal', () => {
  let store: EditorStore;
  let report: CanvasProblemReport;
  let dismissal: CanvasProblemDismissal;
  const TEXT = 'Could not show the hidden Land layer: no memory.';

  beforeEach(() => {
    store = new EditorStore();
    report = store as unknown as CanvasProblemReport;
    dismissal = store as unknown as CanvasProblemDismissal;
  });

  it('clears the reported canvas message', () => {
    report.reportCanvasProblem(TEXT);
    expect(report.canvasMessage()).toBe(TEXT);
    dismissal.dismissCanvasProblem();
    expect(report.canvasMessage()).toBe('');
  });

  it('lets the same problem be reported again after a dismissal', () => {
    report.reportCanvasProblem(TEXT);
    dismissal.dismissCanvasProblem();
    report.reportCanvasProblem(TEXT);
    expect(report.canvasMessage()).toBe(TEXT);
  });

  it('is harmless when no problem is reported', () => {
    dismissal.dismissCanvasProblem();
    expect(report.canvasMessage()).toBe('');
  });

  it('changes no history, project, settings or replacement event', () => {
    store.beginStroke({ x: 100, y: 100 });
    store.extendStroke({ x: 140, y: 100 });
    store.endStroke();
    expect(store.canUndo()).toBe(true);
    report.reportCanvasProblem(TEXT);
    const replaced: unknown[] = [];
    store.projectReplaced.subscribe((p) => replaced.push(p));
    const before = serializeProject(store.project);
    const hidden = store.hiddenLayers();
    const locked = store.lockedLayers();
    const order = store.layerOrder();
    dismissal.dismissCanvasProblem();
    expect(serializeProject(store.project)).toBe(before);
    expect(store.canUndo()).toBe(true);
    expect(store.canRedo()).toBe(false);
    expect(store.hiddenLayers()).toEqual(hidden);
    expect(store.lockedLayers()).toEqual(locked);
    expect(store.layerOrder()).toEqual(order);
    expect(replaced).toEqual([]);
  });
});
