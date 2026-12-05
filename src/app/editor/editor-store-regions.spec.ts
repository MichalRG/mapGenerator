import { TestBed } from '@angular/core/testing';
import { createMapProject, type MapProject } from '../map/map-project';
import { parseProjectFile, serializeProject } from '../map/project-file';
import { MAX_NOTE_DESCRIPTION_LENGTH, MAX_NOTE_NAME_LENGTH, itemNotes } from '../map/place-notes';
import { MAX_REGIONS, MAX_REGION_POINTS, type PlacedRegion } from '../map/regions';
import { EditorStore, type RegionEditing, type ItemNotes, type LayerLocking, type LayerVisibility, type LayerOrdering } from './editor-store';
import type { ToolId } from './tools';

const tid = (id: string): ToolId => id as unknown as ToolId;
const regionsOf = (project: MapProject): PlacedRegion[] =>
  (project as unknown as { regions: PlacedRegion[] }).regions;

function seededRegion(): PlacedRegion {
  return {
    kind: 'region', color: 'violet', borderStyle: 'solid',
    points: [{ x: 12, y: 12 }, { x: 52, y: 12 }, { x: 52, y: 40 }, { x: 12, y: 40 }],
  };
}

describe('M2 region editing and shared history', () => {
  let store: EditorStore;
  let editing: RegionEditing;
  let notes: ItemNotes;
  let visibility: LayerVisibility;
  let locking: LayerLocking;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [EditorStore] });
    store = TestBed.inject(EditorStore);
    store.loadProject(createMapProject({ width: 64, height: 48 }));
    editing = store as unknown as RegionEditing;
    notes = store as unknown as ItemNotes;
    visibility = store as unknown as LayerVisibility;
    locking = store as unknown as LayerLocking;
  });

  function draw(): void {
    store.selectTool(tid('draw-region'));
    for (const point of seededRegion().points) editing.addRegionPoint(point);
  }

  function seed(): void {
    regionsOf(store.project).push(seededRegion());
  }

  function select(): void {
    store.selectTool(tid('select-region'));
    editing.selectRegionAt({ x: 32, y: 26 });
    editing.endRegionDrag();
    expect(editing.selectedRegionIndex()).toBe(0);
  }

  it('M2 finishes valid drafts once without closing duplicates or selecting the new region', () => {
    draw();
    expect(editing.draftRegion()).toEqual(seededRegion().points);
    expect(regionsOf(store.project)).toEqual([]);
    expect(store.canUndo()).toBe(false);
    editing.finishRegion();
    expect(regionsOf(store.project)).toEqual([seededRegion()]);
    expect(editing.selectedRegionIndex()).toBe(-1);
    editing.finishRegion();
    store.undo();
    expect(regionsOf(store.project)).toEqual([]);
    expect(store.canUndo()).toBe(false);
    store.redo();
    expect(regionsOf(store.project)).toEqual([seededRegion()]);
    draw();
    editing.addRegionPoint(seededRegion().points[0]);
    expect(editing.draftRegion()).toBeNull();
    expect(regionsOf(store.project).map((r) => r.points)).toEqual([seededRegion().points, seededRegion().points]);
    store.undo();
    expect(regionsOf(store.project)).toEqual([seededRegion()]);
  });

  it('M2 leaves premature closure open and discards undersized or cancelled drafts without history', () => {
    store.selectTool(tid('draw-region'));
    editing.addRegionPoint({ x: 12, y: 12 });
    editing.addRegionPoint({ x: 52, y: 12 });
    editing.addRegionPoint({ x: 12, y: 12 });
    expect(editing.draftRegion()).toEqual([{ x: 12, y: 12 }, { x: 52, y: 12 }]);
    editing.finishRegion();
    expect(editing.draftRegion()).toBeNull();
    expect(regionsOf(store.project)).toEqual([]);
    expect(store.canUndo()).toBe(false);
    draw();
    editing.cancelRegion();
    expect(editing.draftRegion()).toBeNull();
    expect(regionsOf(store.project)).toEqual([]);
    expect(store.canUndo()).toBe(false);
  });

  it('M2 caps points and regions while allowing closure cancellation and reuse of a deleted slot', () => {
    store.loadProject(createMapProject());
    store.selectTool(tid('draw-region'));
    const points = Array.from({ length: MAX_REGION_POINTS }, (_unused, i) => ({
      x: 1024 + 800 * Math.cos(2 * Math.PI * i / MAX_REGION_POINTS),
      y: 1024 + 800 * Math.sin(2 * Math.PI * i / MAX_REGION_POINTS),
    }));
    for (const point of points) editing.addRegionPoint(point);
    expect(editing.draftRegion()).toEqual(points);
    editing.addRegionPoint({ x: 1024, y: 1024 });
    expect(editing.draftRegion()).toEqual(points);
    editing.finishRegion();
    expect(regionsOf(store.project)[0].points).toEqual(points);
    for (const point of points) editing.addRegionPoint(point);
    editing.cancelRegion();
    expect(regionsOf(store.project).length).toBe(1);
    store.loadProject(createMapProject({ width: 64, height: 48 }));
    regionsOf(store.project).push(...Array.from({ length: MAX_REGIONS }, seededRegion));
    store.selectTool(tid('draw-region'));
    editing.addRegionPoint({ x: 12, y: 12 });
    expect(editing.draftRegion()).toBeNull();
    expect(editing.regionMessage()).not.toBe('');
    expect(regionsOf(store.project).length).toBe(MAX_REGIONS);
    expect(store.canUndo()).toBe(false);
    store.selectTool(tid('select-region'));
    editing.selectRegionAt({ x: 32, y: 26 });
    editing.endRegionDrag();
    expect(editing.selectedRegionIndex()).toBe(MAX_REGIONS - 1);
    expect(editing.deleteSelectedRegion()).toBe(true);
    draw();
    editing.finishRegion();
    expect(regionsOf(store.project).length).toBe(MAX_REGIONS);
    store.undo();
    expect(regionsOf(store.project).length).toBe(MAX_REGIONS - 1);
    store.undo();
    expect(regionsOf(store.project).length).toBe(MAX_REGIONS);
    expect(store.canUndo()).toBe(false);
  });

  it('M2 previews only a selected handle and commits its clamped coordinate once on release', () => {
    seed();
    select();
    const before = serializeProject(store.project);
    editing.selectRegionAt({ x: 32, y: 26 });
    editing.dragRegionPoint({ x: 42, y: 32 });
    editing.endRegionDrag();
    expect(serializeProject(store.project)).toBe(before);
    expect(store.canUndo()).toBe(false);
    editing.selectRegionAt({ x: 12, y: 12 });
    editing.dragRegionPoint({ x: -20, y: 80 });
    expect(editing.regionDragPreview()).not.toBeNull();
    expect(serializeProject(store.project)).toBe(before);
    editing.endRegionDrag();
    expect(regionsOf(store.project)[0].points).toEqual([{ x: 0, y: 48 }, ...seededRegion().points.slice(1)]);
    const after = serializeProject(store.project);
    editing.endRegionDrag();
    store.undo();
    expect(serializeProject(store.project)).toBe(before);
    expect(store.canUndo()).toBe(false);
    store.redo();
    expect(serializeProject(store.project)).toBe(after);
    store.undo();
    select();
    editing.selectRegionAt({ x: 12, y: 12 });
    editing.dragRegionPoint({ x: 12, y: 12 });
    editing.endRegionDrag();
    expect(store.canUndo()).toBe(false);
  });

  it('M2 commits kind defaults and manual style overrides at their own undo steps', () => {
    seed();
    select();
    expect(editing.setRegionKind('kingdom')).toBe(true);
    expect(regionsOf(store.project)[0]).toMatchObject({ kind: 'kingdom', borderStyle: 'dashed' });
    expect(editing.setRegionBorderStyle('solid')).toBe(true);
    expect(editing.setRegionColor('berry')).toBe(true);
    expect(editing.setRegionColor('berry')).toBe(false);
    expect(editing.setRegionKind('__proto__')).toBe(false);
    expect(editing.setRegionColor('#ffffff')).toBe(false);
    const snapshots = [
      { kind: 'kingdom', borderStyle: 'solid', color: 'violet' },
      { kind: 'kingdom', borderStyle: 'dashed', color: 'violet' },
      { kind: 'region', borderStyle: 'solid', color: 'violet' },
    ];
    for (const snapshot of snapshots) {
      store.undo();
      expect(regionsOf(store.project)[0]).toMatchObject(snapshot);
    }
    expect(store.canUndo()).toBe(false);
    for (const snapshot of [...snapshots].reverse().slice(1).concat([{ kind: 'kingdom', borderStyle: 'solid', color: 'berry' }])) {
      store.redo();
      expect(regionsOf(store.project)[0]).toMatchObject(snapshot);
    }
    select();
    editing.setRegionKind('province');
    expect(regionsOf(store.project)[0]).toMatchObject({ kind: 'province', borderStyle: 'dashed', color: 'berry' });
  });

  it('M2 validates and clears region notes with one history entry per committed field', () => {
    seed();
    select();
    notes.setSelectedItemName('n'.repeat(MAX_NOTE_NAME_LENGTH));
    notes.setSelectedItemDescription('d'.repeat(MAX_NOTE_DESCRIPTION_LENGTH));
    const saved = itemNotes(regionsOf(store.project)[0]);
    notes.setSelectedItemName('n'.repeat(MAX_NOTE_NAME_LENGTH + 1));
    notes.setSelectedItemName('invalid\nname');
    notes.setSelectedItemDescription('d'.repeat(MAX_NOTE_DESCRIPTION_LENGTH + 1));
    expect(itemNotes(regionsOf(store.project)[0])).toEqual(saved);
    notes.setSelectedItemDescription('');
    expect(Object.hasOwn(regionsOf(store.project)[0], 'description')).toBe(false);
    store.undo();
    expect(itemNotes(regionsOf(store.project)[0])).toEqual(saved);
    store.undo();
    expect(itemNotes(regionsOf(store.project)[0])).toEqual({ name: saved.name });
    store.undo();
    expect(itemNotes(regionsOf(store.project)[0])).toEqual({});
    expect(store.canUndo()).toBe(false);
    store.redo();
    store.redo();
    expect(itemNotes(regionsOf(store.project)[0])).toEqual(saved);
    select();
    notes.setSelectedItemName('');
    expect(Object.hasOwn(regionsOf(store.project)[0], 'name')).toBe(false);
  });

  it('M2 hides cancels locks resolves and reorders Regions without a layer-setting history step', () => {
    draw();
    visibility.setLayerVisible('regions', false);
    expect(editing.draftRegion()).toBeNull();
    expect(store.canUndo()).toBe(false);
    draw();
    expect(editing.draftRegion()).toBeNull();
    visibility.setLayerVisible('regions', true);
    draw();
    locking.setLayerLocked('regions', true);
    expect(regionsOf(store.project)).toEqual([seededRegion()]);
    expect(editing.draftRegion()).toBeNull();
    expect(editing.selectedRegionIndex()).toBe(-1);
    const frozen = serializeProject(store.project);
    selectLocked();
    editing.dragRegionPoint({ x: 30, y: 30 });
    editing.endRegionDrag();
    expect(editing.deleteSelectedRegion()).toBe(false);
    editing.setRegionKind('kingdom');
    notes.setSelectedItemName('Forbidden');
    store.selectTool(tid('draw-region'));
    editing.addRegionPoint({ x: 12, y: 12 });
    expect(serializeProject(store.project)).toBe(frozen);
    expect(editing.draftRegion()).toBeNull();
    visibility.setLayerVisible('regions', false);
    (store as unknown as LayerOrdering).moveLayer('regions', 'up');
    expect((store as unknown as LayerOrdering).layerOrder()).toEqual(['labels', 'crests', 'resources', 'symbols', 'regions', 'paths']);
    expect(visibility.isLayerHidden('regions')).toBe(true);
    expect(locking.isLayerLocked('regions')).toBe(true);
    store.undo();
    expect(regionsOf(store.project)).toEqual([]);
    expect(store.canUndo()).toBe(false);
    store.redo();
    visibility.setLayerVisible('regions', true);
    locking.setLayerLocked('regions', false);
    select();
    visibility.setLayerVisible('regions', false);
    expect(editing.selectedRegionIndex()).toBe(-1);
    notes.setSelectedItemName('Still forbidden');
    expect(regionsOf(store.project)[0].name).toBeUndefined();
    visibility.setLayerVisible('regions', true);
    select();
    expect(editing.deleteSelectedRegion()).toBe(true);
  });

  function selectLocked(): void {
    store.selectTool(tid('select-region'));
    editing.selectRegionAt({ x: 32, y: 26 });
    expect(editing.selectedRegionIndex()).toBe(-1);
  }

  it('M2 saves committed data only and resets region drafts drags selection and history on replacement', () => {
    seed();
    draw();
    const saved = serializeProject(store.project);
    const parsed = parseProjectFile(saved);
    if (!parsed.ok) throw new Error(parsed.error);
    expect(regionsOf(parsed.project)).toEqual([seededRegion()]);
    store.newProject();
    expect(regionsOf(store.project)).toEqual([]);
    expect(editing.draftRegion()).toBeNull();
    expect(editing.selectedRegionIndex()).toBe(-1);
    expect(store.canUndo()).toBe(false);
    store.loadProject(parsed.project);
    select();
    editing.selectRegionAt({ x: 12, y: 12 });
    editing.dragRegionPoint({ x: 20, y: 20 });
    expect(editing.regionDragPreview()).not.toBeNull();
    expect(serializeProject(store.project)).toBe(saved);
    store.loadProject(parsed.project);
    expect(editing.regionDragPreview()).toBeNull();
    expect(editing.selectedRegionIndex()).toBe(-1);
    expect(store.canUndo()).toBe(false);
    expect(regionsOf(store.project)).toEqual([seededRegion()]);
  });
});
