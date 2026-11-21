import { ComponentFixture, TestBed } from '@angular/core/testing';
import { createMapProject, type MapProject } from '../../map/map-project';
import { itemNotes } from '../../map/place-notes';
import type { PlacedRegion } from '../../map/regions';
import { EditorStore, type RegionEditing, type LayerLocking } from '../editor-store';
import { ItemNotes as ItemNotesComponent } from '../item-notes/item-notes';
import type { ToolId } from '../tools';
import { RegionProperties } from './region-properties';

const regionsOf = (project: MapProject): PlacedRegion[] =>
  (project as unknown as { regions: PlacedRegion[] }).regions;

function field(root: HTMLElement, name: string): HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement {
  const label = Array.from(root.querySelectorAll<HTMLLabelElement>('label')).find((l) => l.textContent?.trim() === name);
  const control = label?.control ?? root.querySelector(`[aria-label="${name}"]`);
  if (!(control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement || control instanceof HTMLSelectElement)) throw new Error(`Missing ${name} control`);
  return control;
}

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
}

function type(control: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string): void {
  control.focus();
  control.value = value;
  control.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('M2 selected region properties and reused notes', () => {
  let store: EditorStore;
  let editing: RegionEditing;
  let fixture: ComponentFixture<RegionProperties>;
  let root: HTMLElement;

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [RegionProperties, ItemNotesComponent], providers: [EditorStore] }).compileComponents();
    store = TestBed.inject(EditorStore);
    store.loadProject(createMapProject({ width: 64, height: 48 }));
    regionsOf(store.project).push({
      kind: 'region', color: 'violet', borderStyle: 'solid',
      points: [{ x: 12, y: 12 }, { x: 52, y: 12 }, { x: 52, y: 40 }, { x: 12, y: 40 }],
      name: 'Old Realm', description: 'Old lore',
    });
    editing = store as unknown as RegionEditing;
    store.selectTool('select-region' as unknown as ToolId);
    editing.selectRegionAt({ x: 32, y: 26 });
    editing.endRegionDrag();
    expect(editing.selectedRegionIndex()).toBe(0);
    fixture = TestBed.createComponent(RegionProperties);
    root = fixture.nativeElement as HTMLElement;
    await settle(fixture);
  });

  afterEach(() => vi.restoreAllMocks());

  it('M2 selected region controls commit kinds palette choices and independent border overrides', async () => {
    const kind = field(root, 'Kind');
    expect(kind).toBeInstanceOf(HTMLSelectElement);
    expect(Array.from((kind as HTMLSelectElement).options).map((o) => o.value).sort()).toEqual(['kingdom', 'province', 'region']);
    expect(kind.value).toBe('region');
    kind.value = 'kingdom';
    kind.dispatchEvent(new Event('change', { bubbles: true }));
    await settle(fixture);
    expect(regionsOf(store.project)[0]).toMatchObject({ kind: 'kingdom', borderStyle: 'dashed' });
    const border = field(root, 'Border style');
    border.value = 'solid';
    border.dispatchEvent(new Event('change', { bubbles: true }));
    await settle(fixture);
    expect(regionsOf(store.project)[0].borderStyle).toBe('solid');
    const colour = root.querySelector<HTMLInputElement>('input[type="radio"][value="berry"]');
    const select = Array.from(root.querySelectorAll<HTMLSelectElement>('select')).find((c) => Array.from(c.options).some((o) => o.value === 'berry'));
    if (colour) colour.click();
    else if (select) {
      select.value = 'berry';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    } else throw new Error('Missing fixed region Colour choice berry');
    await settle(fixture);
    expect(regionsOf(store.project)[0].color).toBe('berry');
    (store as unknown as LayerLocking).setLayerLocked('regions', true);
    kind.value = 'province';
    kind.dispatchEvent(new Event('change', { bubbles: true }));
    expect(regionsOf(store.project)[0]).toMatchObject({ kind: 'kingdom', color: 'berry', borderStyle: 'solid' });
  });

  it('M2 reused notes commit Enter and blur preserve Shift-Enter drafts and revert Escape', async () => {
    const noteFixture = TestBed.createComponent(ItemNotesComponent);
    await settle(noteFixture);
    const notesRoot = noteFixture.nativeElement as HTMLElement;
    const name = field(notesRoot, 'Name');
    const description = field(notesRoot, 'Description');
    expect(name.value).toBe('Old Realm');
    expect(description.value).toBe('Old lore');
    type(name, 'New Realm');
    name.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    name.blur();
    await settle(noteFixture);
    expect(itemNotes(regionsOf(store.project)[0]).name).toBe('New Realm');
    type(description, 'First\nSecond');
    description.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true, cancelable: true }));
    expect(itemNotes(regionsOf(store.project)[0]).description).toBe('Old lore');
    description.blur();
    await settle(noteFixture);
    expect(itemNotes(regionsOf(store.project)[0]).description).toBe('First\nSecond');
    type(name, 'Discard me');
    name.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await settle(noteFixture);
    expect(name.value).toBe('New Realm');
    name.blur();
    store.undo();
    expect(itemNotes(regionsOf(store.project)[0])).toEqual({ name: 'New Realm', description: 'Old lore' });
    store.undo();
    expect(itemNotes(regionsOf(store.project)[0])).toEqual({ name: 'Old Realm', description: 'Old lore' });
    expect(store.canUndo()).toBe(false);
    store.redo();
    store.redo();
    expect(itemNotes(regionsOf(store.project)[0])).toEqual({ name: 'New Realm', description: 'First\nSecond' });
    noteFixture.destroy();
  });
});
