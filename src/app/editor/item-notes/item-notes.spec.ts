import { ComponentFixture, TestBed } from '@angular/core/testing';
import { itemNotes } from '../../map/place-notes';
import { EditorStore, type LabelEditing } from '../editor-store';
import { ItemNotes as ItemNotesComponent } from './item-notes';

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
}

function field(root: HTMLElement, name: string): HTMLInputElement | HTMLTextAreaElement {
  const label = Array.from(root.querySelectorAll<HTMLLabelElement>('label'))
    .find((el) => el.textContent?.trim() === name);
  const control = label?.control ?? Array.from(root.querySelectorAll('input, textarea'))
    .find((el) => el.getAttribute('aria-label') === name);
  if (!(control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement)) {
    throw new Error(`M1 item note field ${name} is missing`);
  }
  return control;
}

function type(control: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  control.focus();
  control.value = value;
  control.dispatchEvent(new Event('input', { bubbles: true }));
}

function key(control: HTMLElement, value: string): void {
  control.dispatchEvent(new KeyboardEvent('keydown', { key: value, bubbles: true, cancelable: true }));
}

describe('M1 selected item notes component', () => {
  let fixture: ComponentFixture<ItemNotesComponent>;
  let store: EditorStore;
  let root: HTMLElement;

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [ItemNotesComponent], providers: [EditorStore] }).compileComponents();
    store = TestBed.inject(EditorStore);
    store.project.symbols.push({
      kind: 'castle', x: 100, y: 100, scale: 1, ...{ name: 'Old Keep', description: 'First\nSecond' },
    });
    store.selectTool('select-symbol');
    store.selectSymbolAt({ x: 100, y: 100 });
    store.endSymbolDrag();
    fixture = TestBed.createComponent(ItemNotesComponent);
    root = fixture.nativeElement as HTMLElement;
    await settle(fixture);
  });

  afterEach(() => vi.restoreAllMocks());

  it('M1 notes panel loads values and commits Name on Enter and Description on blur once', async () => {
    const name = field(root, 'Name');
    const description = field(root, 'Description');
    expect(name.value).toBe('Old Keep');
    expect(description).toBeInstanceOf(HTMLTextAreaElement);
    expect(description.value).toBe('First\nSecond');
    type(name, 'New Keep');
    await settle(fixture);
    expect(itemNotes(store.project.symbols[0]).name).toBe('Old Keep');
    expect(store.canUndo()).toBe(false);
    key(name, 'Enter');
    name.blur();
    await settle(fixture);
    expect(itemNotes(store.project.symbols[0]).name).toBe('New Keep');
    type(description, 'New first\nNew second');
    expect(itemNotes(store.project.symbols[0]).description).toBe('First\nSecond');
    description.blur();
    await settle(fixture);
    expect(itemNotes(store.project.symbols[0]).description).toBe('New first\nNew second');
    store.undo();
    expect(itemNotes(store.project.symbols[0])).toEqual({ name: 'New Keep', description: 'First\nSecond' });
    store.undo();
    expect(itemNotes(store.project.symbols[0])).toEqual({ name: 'Old Keep', description: 'First\nSecond' });
    expect(store.canUndo()).toBe(false);
  });

  it('M1 notes panel commits Name on blur Description on Enter and reverts Escape drafts', async () => {
    const name = field(root, 'Name');
    type(name, 'Blurred Keep');
    name.blur();
    await settle(fixture);
    expect(itemNotes(store.project.symbols[0]).name).toBe('Blurred Keep');
    const description = field(root, 'Description');
    type(description, 'Committed description');
    key(description, 'Enter');
    description.blur();
    await settle(fixture);
    expect(itemNotes(store.project.symbols[0]).description).toBe('Committed description');
    type(name, 'Discarded');
    key(name, 'Escape');
    await settle(fixture);
    expect(name.value).toBe('Blurred Keep');
    name.blur();
    store.undo();
    expect(itemNotes(store.project.symbols[0]).description).toBe('First\nSecond');
    store.undo();
    expect(itemNotes(store.project.symbols[0]).name).toBe('Old Keep');
    expect(store.canUndo()).toBe(false);
  });

  it('M1 notes panel switches from symbol notes to the selected label notes', async () => {
    expect(field(root, 'Name').value).toBe('Old Keep');
    store.project.labels.push({
      text: 'Visible text', x: 200, y: 200, size: 32, font: 'serif',
      bold: false, italic: false, color: 'ink', halo: true, letterSpacing: 0,
      ...{ name: 'Harbour', description: 'Label lore' },
    });
    store.selectTool('select-label');
    const labels = store as unknown as LabelEditing;
    labels.selectLabelAt({ x: 200, y: 200 });
    labels.endLabelDrag();
    await settle(fixture);
    expect(field(root, 'Name').value).toBe('Harbour');
    expect(field(root, 'Description').value).toBe('Label lore');
    const name = field(root, 'Name');
    type(name, 'New Harbour');
    key(name, 'Enter');
    await settle(fixture);
    expect(itemNotes(store.project.labels[0]).name).toBe('New Harbour');
    expect(itemNotes(store.project.symbols[0]).name).toBe('Old Keep');
    expect(store.project.labels[0].text).toBe('Visible text');
  });
});
