import { ComponentFixture, TestBed } from '@angular/core/testing';
import { mapToScreen } from '../map/coordinates';
import { createMapProject } from '../map/map-project';
import { serializeProject } from '../map/project-file';
import type { PlacedLabel } from '../map/labels';
import type { PlacedRegion } from '../map/regions';
import {
  EditorStore, type PlaceNavigation, type ItemNotes, type RegionEditing,
  type LabelEditing, type LayerLocking, type LayerVisibility, type PathEditing,
  type StrokeActivity, type MapDetailsChoice,
} from './editor-store';
import type { PlaceTarget } from './place-navigation';
import { MapEditor } from './map-editor/map-editor';

function navigationLabel(): PlacedLabel {
  return {
    text: 'Drawn label', x: 120, y: 100, size: 16, font: 'serif', color: 'ink',
    bold: true, italic: false, halo: true, letterSpacing: 1, name: 'Same', description: 'Label notes',
  };
}

function navigationRegion(): PlacedRegion {
  return {
    kind: 'kingdom', color: 'gold', borderStyle: 'dashed', name: 'Same', description: 'Region notes',
    points: [{ x: 80, y: 60 }, { x: 180, y: 60 }, { x: 180, y: 160 }, { x: 80, y: 160 }],
  };
}

describe('M3 navigation through the app-scoped store', () => {
  let fixture: ComponentFixture<MapEditor>;
  let store: EditorStore;
  let navigation: PlaceNavigation;
  let notes: ItemNotes;
  let regions: RegionEditing;
  let labels: LabelEditing;

  beforeEach(async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null);
    await TestBed.configureTestingModule({ imports: [MapEditor] }).compileComponents();
    fixture = TestBed.createComponent(MapEditor);
    fixture.detectChanges();
    await fixture.whenStable();
    store = fixture.debugElement.injector.get(EditorStore);
    const project = createMapProject({ width: 512, height: 512 });
    project.symbols.push(
      { kind: 'castle', x: 120, y: 100, scale: 1, name: 'Same', description: 'First notes' },
      { kind: 'city', x: 120, y: 100, scale: 1, name: 'Same', description: 'Second notes' },
    );
    project.labels.push(navigationLabel(), { ...navigationLabel(), description: 'Top label' });
    project.regions.push(navigationRegion(), { ...navigationRegion(), description: 'Top region' });
    store.loadProject(project);
    store.setViewportSize(320, 180);
    navigation = store as unknown as PlaceNavigation;
    notes = store as unknown as ItemNotes;
    regions = store as unknown as RegionEditing;
    labels = store as unknown as LabelEditing;
  });

  afterEach(() => {
    fixture.destroy();
    vi.restoreAllMocks();
  });

  function targets(): PlaceTarget[] {
    return [
      { kind: 'symbol', item: store.project.symbols[0] },
      { kind: 'label', item: store.project.labels[0] },
      { kind: 'region', item: store.project.regions[0] },
    ];
  }

  function selection(): number[] {
    return [store.selectedSymbolIndex(), labels.selectedLabelIndex(), regions.selectedRegionIndex()];
  }

  it('M3 go-to selects exact overlapping objects with duplicate names and preserves saved bytes and redo', () => {
    store.selectTool('place-symbol');
    store.placeSymbol({ x: 400, y: 400 });
    store.undo();
    expect(store.canRedo()).toBe(true);
    const before = serializeProject(store.project);
    const expectedTools = { symbol: 'select-symbol', label: 'select-label', region: 'select-region' };
    const expectedSelections = { symbol: [0, -1, -1], label: [-1, 0, -1], region: [-1, -1, 0] };
    for (const target of targets()) {
      navigation.goToPlace(target);
      expect(store.activeToolId()).toBe(expectedTools[target.kind]);
      expect(selection()).toEqual(expectedSelections[target.kind]);
      expect(notes.selectedItemNotes()).toEqual({ name: 'Same', description: target.item.description });
      expect(serializeProject(store.project)).toBe(before);
      expect(store.canUndo()).toBe(false);
      expect(store.canRedo()).toBe(true);
      expect(navigation.selectedItemNotesReadOnly()).toBe(false);
    }
    expect(labels.labelText()).toBe(store.project.labels[0].text);
    // Label controls retain the values loaded when that row was visited.
    expect(labels.labelBold()).toBe(true);
    store.redo();
    expect(store.project.symbols.length).toBe(3);
  });

  it('M3 a hidden target centres without changing the visible selection tool or layer state', () => {
    navigation.goToPlace({ kind: 'label', item: store.project.labels[0] });
    (store as unknown as LayerVisibility).setLayerVisible('symbols', false);
    const before = serializeProject(store.project);
    const selected = selection();
    const tool = store.activeToolId();
    const scale = store.view().scale;
    store.panBy(-1000, -1000);
    navigation.goToPlace({ kind: 'symbol', item: store.project.symbols[0] });
    const screen = mapToScreen(store.view(), store.project.symbols[0]);
    expect(screen.x).toBeCloseTo(160);
    expect(screen.y).toBeCloseTo(90);
    expect(store.view().scale).toBe(scale);
    expect(store.isLayerHidden('symbols')).toBe(true);
    expect(store.activeToolId()).toBe(tool);
    expect(selection()).toEqual(selected);
    expect(serializeProject(store.project)).toBe(before);
    expect(store.canUndo()).toBe(false);
  });

  it('M3 locked targets expose notes for reading but refuse notes styles moves and deletion', () => {
    const layerFor = { symbol: 'symbols', label: 'labels', region: 'regions' } as const;
    for (const target of targets()) {
      (store as unknown as LayerLocking).setLayerLocked(layerFor[target.kind], true);
      navigation.goToPlace(target);
      expect(notes.selectedItemNotes()).toEqual({ name: 'Same', description: target.item.description });
      expect(navigation.selectedItemNotesReadOnly()).toBe(true);
      const before = serializeProject(store.project);
      notes.setSelectedItemName('Forbidden');
      notes.setSelectedItemDescription('Forbidden');
      if (target.kind === 'symbol') {
        store.selectSymbolAt(target.item);
        store.dragSymbol({ x: 200, y: 200 });
        store.endSymbolDrag();
        expect(store.deleteSelectedSymbol()).toBe(false);
      } else if (target.kind === 'label') {
        labels.setLabelText('Forbidden');
        labels.setLabelSize(60);
        labels.setLabelBold(false);
        labels.selectLabelAt(target.item);
        labels.dragLabel({ x: 200, y: 200 });
        labels.endLabelDrag();
        expect(labels.deleteSelectedLabel()).toBe(false);
      } else {
        regions.setRegionKind('province');
        regions.setRegionColor('rose');
        regions.setRegionBorderStyle('solid');
        regions.selectRegionAt(target.item.points[0]);
        regions.dragRegionPoint({ x: 200, y: 200 });
        regions.endRegionDrag();
        expect(regions.deleteSelectedRegion()).toBe(false);
      }
      expect(serializeProject(store.project)).toBe(before);
      expect(store.canUndo()).toBe(false);
      (store as unknown as LayerLocking).setLayerLocked(layerFor[target.kind], false);
      expect(navigation.selectedItemNotesReadOnly()).toBe(false);
    }
  });

  it('M3 draft navigation leaves both path and region drafts view selection and history untouched', () => {
    const paths = store as unknown as PathEditing;
    for (const kind of ['path', 'region'] as const) {
      store.selectTool(kind === 'path' ? 'draw-path' : 'draw-region');
      const points = [{ x: 20, y: 20 }, { x: 60, y: 20 }, { x: 60, y: 60 }];
      for (const point of points) {
        if (kind === 'path') paths.addPathPoint(point);
        else regions.addRegionPoint(point);
      }
      const draft = kind === 'path' ? paths.draftPath() : regions.draftRegion();
      expect(draft).not.toBeNull();
      const before = serializeProject(store.project);
      const view = { ...store.view() };
      const selected = selection();
      const tool = store.activeToolId();
      const undo = store.canUndo(), redo = store.canRedo();
      navigation.goToPlace({ kind: 'symbol', item: store.project.symbols[0] });
      expect(kind === 'path' ? paths.draftPath() : regions.draftRegion()).toEqual(draft);
      expect(store.view()).toEqual(view);
      expect(store.activeToolId()).toBe(tool);
      expect(selection()).toEqual(selected);
      expect(serializeProject(store.project)).toBe(before);
      expect(store.canUndo()).toBe(undo);
      expect(store.canRedo()).toBe(redo);
      if (kind === 'path') paths.cancelPath();
      else regions.cancelRegion();
    }
  });

  it('M3 navigation refuses an active terrain stroke without committing it', () => {
    store.selectTool('land');
    store.beginStroke({ x: 300, y: 300 });
    store.extendStroke({ x: 320, y: 300 });
    expect((store as unknown as StrokeActivity).strokeActive()).toBe(true);
    const before = serializeProject(store.project), view = { ...store.view() };
    navigation.goToPlace({ kind: 'symbol', item: store.project.symbols[0] });
    expect((store as unknown as StrokeActivity).strokeActive()).toBe(true);
    expect(store.view()).toEqual(view);
    expect(store.activeToolId()).toBe('land');
    expect(serializeProject(store.project)).toBe(before);
    expect(store.canUndo()).toBe(false);
    store.extendStroke({ x: 360, y: 300 });
    expect(serializeProject(store.project)).not.toBe(before);
    store.endStroke();
  });

  it('M3 navigation refuses symbol label path and region drags without settling their previews', () => {
    const paths = store as unknown as PathEditing;
    store.project.paths.push({ kind: 'road', width: 4, points: [{ x: 250, y: 250 }, { x: 350, y: 250 }] });
    const kinds = ['symbol', 'label', 'path', 'region'] as const;
    const operations = {
      symbol: {
        start: () => { store.selectTool('select-symbol'); store.selectSymbolAt({ x: 120, y: 100 }); },
        move: (x: number) => store.dragSymbol({ x, y: 120 }), end: () => store.endSymbolDrag(),
      },
      label: {
        start: () => { store.selectTool('select-label'); labels.selectLabelAt({ x: 120, y: 100 }); },
        move: (x: number) => labels.dragLabel({ x, y: 120 }), end: () => labels.endLabelDrag(),
      },
      path: {
        start: () => { store.selectTool('select-path'); paths.selectPathAt({ x: 250, y: 250 }); },
        move: (x: number) => paths.dragPath({ x, y: 270 }), end: () => paths.endPathDrag(),
      },
      region: {
        start: () => {
          store.selectTool('select-region');
          regions.selectRegionAt({ x: 130, y: 100 });
          regions.selectRegionAt({ x: 80, y: 60 });
        },
        move: (x: number) => regions.dragRegionPoint({ x, y: 80 }), end: () => regions.endRegionDrag(),
      },
    };
    for (const kind of kinds) {
      const operation = operations[kind];
      operation.start();
      const initial = serializeProject(store.project);
      operation.move(280);
      const current = serializeProject(store.project);
      const preview = regions.regionDragPreview();
      const view = { ...store.view() }, tool = store.activeToolId(), selected = selection();
      const undo = store.canUndo(), redo = store.canRedo();
      navigation.goToPlace({ kind: 'symbol', item: store.project.symbols[0] });
      expect(store.view()).toEqual(view);
      expect(store.activeToolId()).toBe(tool);
      expect(selection()).toEqual(selected);
      expect(serializeProject(store.project)).toBe(current);
      expect(regions.regionDragPreview()).toEqual(preview);
      expect(store.canUndo()).toBe(undo);
      expect(store.canRedo()).toBe(redo);
      operation.move(300);
      if (kind === 'region') expect(regions.regionDragPreview()).not.toEqual(preview);
      else expect(serializeProject(store.project)).not.toBe(current);
      operation.end();
      expect(serializeProject(store.project)).not.toBe(initial);
    }
  });

  it('M3 rejects stale objects and modal navigation without changing view or selection', () => {
    const stale: PlaceTarget = { kind: 'symbol', item: { ...store.project.symbols[0] } };
    const before = serializeProject(store.project), view = { ...store.view() }, selected = selection();
    navigation.goToPlace(stale);
    expect(store.view()).toEqual(view);
    expect(selection()).toEqual(selected);
    (store as unknown as MapDetailsChoice).openMapDetails();
    expect(store.modalDialogOpen()).toBe(true);
    navigation.goToPlace({ kind: 'symbol', item: store.project.symbols[0] });
    expect(store.view()).toEqual(view);
    expect(selection()).toEqual(selected);
    expect(serializeProject(store.project)).toBe(before);
    expect(store.canUndo()).toBe(false);
  });
});
