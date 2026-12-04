import { createMapProject } from '../map/map-project';
import { MAP_LAYERS } from '../map/layers';
import { projectGrid } from '../map/map-grid';
import { projectMapScale, projectScaleBar } from '../map/map-scale';
import { parseProjectFile, serializeProject } from '../map/project-file';
import { EditorStore, type MapScaleGridChoice } from './editor-store';

describe('EditorStore map scale, scale bar, grid and Measure', () => {
  let store: EditorStore;
  let choice: MapScaleGridChoice;

  beforeEach(() => {
    store = new EditorStore();
    store.loadProject(createMapProject({ width: 2048, height: 1024 }));
    choice = store as unknown as MapScaleGridChoice;
  });

  it('sets the scale, marks the document dirty and adds no undo step', () => {
    let emitted = 0;
    const sub = choice.scaleGridChanged.subscribe(() => emitted++);
    expect(store.documentDirty()).toBe(false);
    expect(choice.setMapScale({ distance: 512, unit: ' km ' })).toBe(true);
    expect(choice.mapScale()).toEqual({ distance: 512, unit: 'km' });
    expect(projectMapScale(store.project)).toEqual({ distance: 512, unit: 'km' });
    expect(store.documentDirty()).toBe(true);
    expect(store.canUndo()).toBe(false);
    expect(emitted).toBe(1);
    sub.unsubscribe();
  });

  it('rejects a bad distance and keeps the old scale', () => {
    choice.setMapScale({ distance: 512, unit: 'km' });
    for (const distance of ['abc', 0, -3, Number.NaN]) {
      expect(choice.setMapScale({ distance, unit: 'km' }), String(distance)).toBe(false);
    }
    expect(choice.mapScale()).toEqual({ distance: 512, unit: 'km' });
  });

  it('enables the scale bar only with a scale, and clearing the scale turns it off', () => {
    expect(choice.setScaleBar(true)).toBe(false);
    choice.setMapScale({ distance: 10, unit: 'mi' });
    expect(choice.setScaleBar(true)).toBe(true);
    expect(projectScaleBar(store.project)).toBe(true);
    expect(choice.setMapScale(null)).toBe(true);
    expect(choice.scaleBar()).toBe(false);
    expect(Object.keys(store.project.settings)).toEqual(['name']);
  });

  it('clamps the grid size to 16 and 1024 and removes the grid for null', () => {
    expect(choice.setGrid({ shape: 'square', size: 5 })).toBe(true);
    expect(choice.grid()).toEqual({ shape: 'square', size: 16 });
    expect(choice.setGrid({ shape: 'square', size: 5000 })).toBe(true);
    expect(projectGrid(store.project)).toEqual({ shape: 'square', size: 1024 });
    expect(choice.setGrid({ shape: 'tri', size: 64 })).toBe(false);
    expect(choice.setGrid(null)).toBe(true);
    expect(choice.grid()).toBeNull();
    expect(store.canUndo()).toBe(false);
  });

  it('keeps the grid while any layer is hidden or shown', () => {
    choice.setGrid({ shape: 'hex', size: 64 });
    for (const layer of MAP_LAYERS) {
      store.setLayerVisible(layer, false);
      expect(choice.grid(), layer).toEqual({ shape: 'hex', size: 64 });
      store.setLayerVisible(layer, true);
    }
  });

  it('resyncs from the opened file and survives save and open', () => {
    choice.setMapScale({ distance: 512, unit: 'km' });
    choice.setScaleBar(true);
    choice.setGrid({ shape: 'hex', size: 48 });
    const result = parseProjectFile(serializeProject(store.project));
    if (!result.ok) throw new Error(result.error);
    const other = new EditorStore() as unknown as MapScaleGridChoice & EditorStore;
    other.loadProject(result.project);
    expect(other.mapScale()).toEqual({ distance: 512, unit: 'km' });
    expect(other.scaleBar()).toBe(true);
    expect(other.grid()).toEqual({ shape: 'hex', size: 48 });
    store.newProject({ width: 256, height: 256 });
    expect(choice.mapScale()).toBeNull();
    expect(choice.scaleBar()).toBe(false);
    expect(choice.grid()).toBeNull();
  });

  describe('Measure', () => {
    beforeEach(() => store.selectTool('measure'));

    it('shows "125 km" for a 500 px drag on a 2048 px map spanning 512 km', () => {
      choice.setMapScale({ distance: 512, unit: 'km' });
      store.markDocumentSaved(store.documentRevision());
      expect(choice.beginMeasure({ x: 0, y: 0 })).toBe(true);
      choice.extendMeasure({ x: 300, y: 400 });
      choice.endMeasure();
      expect(choice.measurement()?.text).toBe('125 km');
      expect(store.statusText()).toBe('Measure: 125 km');
      expect(store.documentDirty()).toBe(false);
    });

    it('shows px without a scale, and 0 for a press without a drag', () => {
      choice.beginMeasure({ x: 10, y: 10 });
      choice.endMeasure();
      expect(choice.measurement()?.text).toBe('0 px');
      choice.beginMeasure({ x: 0, y: 0 });
      choice.extendMeasure({ x: 500, y: 0 });
      expect(choice.measurement()?.text).toBe('500 px');
    });

    it('never changes the document, adds no undo step and leaves the document clean', () => {
      const before = serializeProject(store.project);
      choice.beginMeasure({ x: 5, y: 5 });
      choice.extendMeasure({ x: 900, y: 700 });
      choice.endMeasure();
      expect(serializeProject(store.project)).toBe(before);
      expect(store.documentDirty()).toBe(false);
      expect(store.canUndo()).toBe(false);
    });

    it('keeps the last measurement until the next press, Escape or a tool switch', () => {
      choice.beginMeasure({ x: 0, y: 0 });
      choice.extendMeasure({ x: 100, y: 0 });
      choice.endMeasure();
      choice.extendMeasure({ x: 999, y: 0 });
      expect(choice.measurement()?.text).toBe('100 px');
      choice.beginMeasure({ x: 50, y: 50 });
      expect(choice.measurement()?.text).toBe('0 px');
      expect(choice.clearMeasurement()).toBe(true);
      expect(choice.measurement()).toBeNull();
      expect(choice.clearMeasurement()).toBe(false);
      choice.beginMeasure({ x: 0, y: 0 });
      store.selectTool('pan');
      expect(choice.measurement()).toBeNull();
      expect(store.statusText()).toBe('Pan');
    });

    it('drops the measurement on New and Open', () => {
      for (const replace of [
        () => store.newProject({ width: 2048, height: 1024 }),
        () => store.loadProject(createMapProject({ width: 2048, height: 1024 })),
      ]) {
        store.selectTool('measure');
        choice.beginMeasure({ x: 0, y: 0 });
        choice.extendMeasure({ x: 100, y: 0 });
        expect(store.statusText()).toContain('Measure:');
        replace();
        expect(choice.measurement()).toBeNull();
        expect(store.statusText()).not.toContain('Measure:');
      }
    });

    it('updates the shown measurement when the scale is set afterwards', () => {
      choice.beginMeasure({ x: 0, y: 0 });
      choice.extendMeasure({ x: 300, y: 400 });
      choice.endMeasure();
      expect(choice.measurement()?.text).toBe('500 px');
      choice.setMapScale({ distance: 512, unit: 'km' });
      expect(choice.measurement()?.text).toBe('125 km');
    });

    it('starts no measurement under another tool', () => {
      store.selectTool('pan');
      expect(choice.beginMeasure({ x: 0, y: 0 })).toBe(false);
      expect(choice.measurement()).toBeNull();
    });
  });
});
