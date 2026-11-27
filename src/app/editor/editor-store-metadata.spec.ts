import { ComponentFixture, TestBed } from '@angular/core/testing';
import { createMapProject, projectDescription } from '../map/map-project';
import { itemNotes, type PlaceNotes } from '../map/place-notes';
import type { PlacedLabel } from '../map/labels';
import { MAX_PROJECT_NAME_LENGTH, parseProjectFile, serializeProject } from '../map/project-file';
import { SYMBOL_CATALOG } from '../map/symbols';
import {
  EditorStore, type MapDetailsChoice, type ItemNotes, type LabelEditing,
  type LayerLocking, type LayerVisibility, type GenerateKeepChoice, type MapGeneration,
  type LabelCurveEditing,
} from './editor-store';
import type { GenerationClient } from './generation-client';
import type { GenerationResult } from './generation-protocol';
import { MapEditor } from './map-editor/map-editor';

const ANCHOR = { x: 24, y: 24 };
const NOTES: PlaceNotes = { name: 'Old Keep', description: 'First\nSecond\tline' };
function label(): PlacedLabel {
  return {
    text: 'Visible Harbour', ...ANCHOR, size: 32, font: 'serif',
    bold: false, italic: false, color: 'ink', halo: true, letterSpacing: 0,
  };
}

describe('M1 store metadata through the app-provided store', () => {
  let fixture: ComponentFixture<MapEditor>;
  let store: EditorStore;
  let details: MapDetailsChoice;
  let notes: ItemNotes;
  let labels: LabelEditing;

  beforeEach(async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null);
    await TestBed.configureTestingModule({ imports: [MapEditor] }).compileComponents();
    fixture = TestBed.createComponent(MapEditor);
    fixture.detectChanges();
    await fixture.whenStable();
    store = fixture.debugElement.injector.get(EditorStore);
    store.loadProject(createMapProject({ width: 64, height: 48 }));
    details = store as unknown as MapDetailsChoice;
    notes = store as unknown as ItemNotes;
    labels = store as unknown as LabelEditing;
  });

  afterEach(() => vi.restoreAllMocks());

  function select(target: 'symbol' | 'label'): void {
    if (target === 'symbol') {
      store.selectTool('select-symbol');
      store.selectSymbolAt((store.project.symbols[0]?.kind as string) === 'double-ring'
        ? { x: ANCHOR.x + 5, y: ANCHOR.y } : ANCHOR);
      store.endSymbolDrag();
      expect(store.selectedSymbolIndex()).toBe(0);
    } else {
      store.selectTool('select-label');
      labels.selectLabelAt(ANCHOR);
      labels.endLabelDrag();
      expect(labels.selectedLabelIndex()).toBe(0);
    }
  }

  function seed(target: 'symbol' | 'label', noted = false): void {
    if (target === 'symbol') store.project.symbols.push({ kind: 'castle', ...ANCHOR, scale: 1, ...(noted ? NOTES : {}) });
    else store.project.labels.push({ ...label(), ...(noted ? NOTES : {}) });
    select(target);
  }

  const current = (target: 'symbol' | 'label'): PlaceNotes =>
    itemNotes(target === 'symbol' ? store.project.symbols[0] : store.project.labels[0]);

  it('M1 commits details once rejects oversized titles and restores each history value', () => {
    expect(details.mapTitle()).toBe('Untitled map');
    expect(details.mapDescription()).toBe('');
    details.setMapTitle('Journey');
    details.setMapTitle('Journey');
    details.setMapDescription('First\nSecond');
    details.setMapDescription('First\nSecond');
    details.setMapTitle('n'.repeat(MAX_PROJECT_NAME_LENGTH + 1));
    expect(store.project.settings.name).toBe('Journey');
    expect(projectDescription(store.project)).toBe('First\nSecond');
    store.undo();
    expect(details.mapDescription()).toBe('');
    expect(details.mapTitle()).toBe('Journey');
    store.undo();
    expect(details.mapTitle()).toBe('Untitled map');
    expect(store.canUndo()).toBe(false);
    store.redo();
    expect(details.mapTitle()).toBe('Journey');
    store.redo();
    expect(details.mapDescription()).toBe('First\nSecond');
    expect(store.canRedo()).toBe(false);
  });

  it('M1 edits every selected symbol kind custom icon and label once per committed note', () => {
    const targets = [...SYMBOL_CATALOG.map((s) => s.kind), 'custom', 'label'];
    for (const kind of targets) {
      store.loadProject(createMapProject({ width: 64, height: 48 }));
      const target = kind === 'label' ? 'label' : 'symbol';
      if (kind === 'custom') store.project.assets = [{
        id: 'icon-1', name: 'Owner icon',
        data: 'data:image/svg+xml;base64,' + btoa('<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0L4 4"/></svg>'),
      }];
      if (kind === 'label') store.project.labels.push(label());
      else store.project.symbols.push({
        kind: kind as typeof store.project.symbols[number]['kind'],
        ...(kind === 'custom' ? { asset: 'icon-1' } : {}), ...ANCHOR, scale: 1,
      });
      select(target);
      expect(notes.selectedItemNotes()).toEqual({});
      notes.setSelectedItemName('Old Keep');
      notes.setSelectedItemName('Old Keep');
      notes.setSelectedItemDescription('First\nSecond\tline');
      notes.setSelectedItemDescription('First\nSecond\tline');
      expect(current(target)).toEqual(NOTES);
      store.undo();
      expect(current(target)).toEqual({ name: 'Old Keep' });
      store.undo();
      expect(current(target)).toEqual({});
      expect(store.canUndo()).toBe(false);
      store.redo();
      expect(current(target)).toEqual({ name: 'Old Keep' });
      store.redo();
      expect(current(target)).toEqual(NOTES);
      expect(store.canRedo()).toBe(false);
    }
    store.loadProject(createMapProject({ width: 64, height: 48 }));
    expect(notes.selectedItemNotes()).toBeNull();
    notes.setSelectedItemName('No target');
    notes.setSelectedItemDescription('No target');
    expect(store.canUndo()).toBe(false);
    expect(store.project.symbols).toEqual([]);
    expect(store.project.labels).toEqual([]);
  });

  it('M1 preserves notes through moves deletes and label style and curve history', () => {
    for (const target of ['symbol', 'label'] as const) {
      store.loadProject(createMapProject({ width: 64, height: 48 }));
      seed(target, true);
      select(target);
      // Selection arms the drag; start it again after the helper's explicit end.
      if (target === 'symbol') {
        store.selectSymbolAt(ANCHOR);
        store.dragSymbol({ x: 32, y: 28 });
        store.endSymbolDrag();
      } else {
        labels.selectLabelAt(ANCHOR);
        labels.dragLabel({ x: 32, y: 28 });
        labels.endLabelDrag();
      }
      expect(current(target)).toEqual(NOTES);
      store.undo();
      expect(current(target)).toEqual(NOTES);
      expect((target === 'symbol' ? store.project.symbols[0] : store.project.labels[0]).x).toBe(ANCHOR.x);
      select(target);
      expect(target === 'symbol' ? store.deleteSelectedSymbol() : labels.deleteSelectedLabel()).toBe(true);
      expect(target === 'symbol' ? store.project.symbols : store.project.labels).toEqual([]);
      store.undo();
      expect(current(target)).toEqual(NOTES);
      if (target === 'label') {
        select(target);
        labels.setLabelBold(true);
        (store as unknown as LabelCurveEditing).setLabelCurve(40);
        expect(current(target)).toEqual(NOTES);
        expect(store.project.labels[0].bold).toBe(true);
        store.undo();
        expect(current(target)).toEqual(NOTES);
        store.undo();
        expect(current(target)).toEqual(NOTES);
        expect(store.project.labels[0].bold).toBe(false);
      }
    }
  });

  it('M1 blocks locked item note edits and preserves hidden notes in saved projects', () => {
    for (const target of ['symbol', 'label'] as const) {
      store.loadProject(createMapProject({ width: 64, height: 48 }));
      seed(target, true);
      const layer = target === 'symbol' ? 'symbols' : 'labels';
      (store as unknown as LayerLocking).setLayerLocked(layer, true);
      notes.setSelectedItemName('Forbidden');
      notes.setSelectedItemDescription('Forbidden');
      expect(current(target)).toEqual(NOTES);
      expect(store.canUndo()).toBe(false);
      (store as unknown as LayerVisibility).setLayerVisible(layer, false);
      expect(current(target)).toEqual(NOTES);
      const result = parseProjectFile(serializeProject(store.project));
      if (!result.ok) throw new Error(result.error);
      expect(itemNotes(target === 'symbol' ? result.project.symbols[0] : result.project.labels[0])).toEqual(NOTES);
    }
  });

  it('M1 resets details on New and installs all metadata on Open', () => {
    seed('symbol', true);
    store.project.labels.push({ ...label(), ...NOTES });
    details.setMapTitle('Journey');
    details.setMapDescription('First\nSecond');
    const result = parseProjectFile(serializeProject(store.project));
    if (!result.ok) throw new Error(result.error);
    store.newProject();
    expect(details.mapTitle()).toBe('Untitled map');
    expect(details.mapDescription()).toBe('');
    expect(store.project.symbols).toEqual([]);
    expect(store.project.labels).toEqual([]);
    expect(store.canUndo()).toBe(false);
    store.loadProject(result.project);
    expect(details.mapTitle()).toBe('Journey');
    expect(details.mapDescription()).toBe('First\nSecond');
    expect(current('symbol')).toEqual(NOTES);
    expect(current('label')).toEqual(NOTES);
    expect(store.canUndo()).toBe(false);
  });

  it('M1 keeps generation notes at apply time and restores keep-off removals with one undo', async () => {
    seed('symbol', true);
    store.project.labels.push({ ...label(), ...NOTES });
    let resolve!: (result: GenerationResult) => void;
    const client: GenerationClient = {
      generate: () => new Promise<GenerationResult>((done) => { resolve = done; }),
      dispose: () => undefined,
    };
    (store as unknown as MapGeneration).setGenerationClient(client);
    const options = { seed: 7, style: 'islands', landAmount: 0.4, decorate: false };
    const complete = (): void => {
      const p = store.project;
      const terrain = p.terrain.slice();
      terrain[0] = 2;
      resolve({ columns: p.columns, rows: p.rows, terrain, biome: p.biome.slice(), symbols: [] });
    };
    const kept = (store as unknown as GenerateKeepChoice).generateMapFromDialog(options, true);
    notes.setSelectedItemName('Changed while waiting');
    complete();
    expect(await kept).toBe('applied');
    expect(current('symbol')).toEqual({ ...NOTES, name: 'Changed while waiting' });
    expect(current('label')).toEqual(NOTES);
    const before = serializeProject(store.project);
    const cleared = (store as unknown as GenerateKeepChoice).generateMapFromDialog(options, false);
    complete();
    expect(await cleared).toBe('applied');
    expect(store.project.symbols).toEqual([]);
    expect(store.project.labels).toEqual([]);
    store.undo();
    expect(serializeProject(store.project)).toBe(before);
    store.redo();
    expect(store.project.symbols).toEqual([]);
    expect(store.project.labels).toEqual([]);
  });

  it('M1 opening Map details ends symbol and label drags before modal editing', () => {
    for (const target of ['symbol', 'label'] as const) {
      store.loadProject(createMapProject({ width: 64, height: 48 }));
      seed(target);
      if (target === 'symbol') {
        store.selectSymbolAt(ANCHOR);
        store.dragSymbol({ x: 32, y: 28 });
      } else {
        labels.selectLabelAt(ANCHOR);
        labels.dragLabel({ x: 32, y: 28 });
      }
      details.openMapDetails();
      expect(details.mapDetailsOpen()).toBe(true);
      expect(store.modalDialogOpen()).toBe(true);
      if (target === 'symbol') store.dragSymbol({ x: 50, y: 40 });
      else labels.dragLabel({ x: 50, y: 40 });
      expect((target === 'symbol' ? store.project.symbols[0] : store.project.labels[0]).x).toBe(32);
      details.closeMapDetails();
      expect(store.modalDialogOpen()).toBe(false);
      store.undo();
      expect((target === 'symbol' ? store.project.symbols[0] : store.project.labels[0]).x).toBe(ANCHOR.x);
      expect(store.canUndo()).toBe(false);
    }
  });
});
