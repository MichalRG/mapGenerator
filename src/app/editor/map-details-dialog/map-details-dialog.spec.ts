import { ComponentFixture, TestBed } from '@angular/core/testing';
import { createMapProject } from '../../map/map-project';
import { EditorStore, type MapDetailsChoice } from '../editor-store';
import { MapDetailsDialog } from './map-details-dialog';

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
    throw new Error(`M1 dialog field ${name} is missing`);
  }
  return control;
}

function type(control: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  control.focus();
  control.value = value;
  control.dispatchEvent(new Event('input', { bubbles: true }));
}

function key(control: HTMLElement, value: string, shiftKey = false): void {
  control.dispatchEvent(new KeyboardEvent('keydown', { key: value, shiftKey, bubbles: true, cancelable: true }));
}

describe('M1 Map details dialog', () => {
  let fixture: ComponentFixture<MapDetailsDialog>;
  let store: EditorStore;
  let details: MapDetailsChoice;
  let root: HTMLElement;

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [MapDetailsDialog], providers: [EditorStore] }).compileComponents();
    store = TestBed.inject(EditorStore);
    details = store as unknown as MapDetailsChoice;
    details.setMapTitle('Journey');
    details.setMapDescription('First\nSecond');
    details.openMapDetails();
    fixture = TestBed.createComponent(MapDetailsDialog);
    root = fixture.nativeElement as HTMLElement;
    await settle(fixture);
  });

  afterEach(() => vi.restoreAllMocks());

  it('M1 dialog loads details and commits title on Enter and multiline description on blur', async () => {
    const dialog = root.querySelector<HTMLElement>('[role="dialog"]');
    expect(dialog).not.toBeNull();
    const title = field(root, 'Title');
    const description = field(root, 'Description');
    expect(title.value).toBe('Journey');
    expect(description).toBeInstanceOf(HTMLTextAreaElement);
    expect(description.value).toBe('First\nSecond');
    type(title, 'New Journey');
    await settle(fixture);
    expect(details.mapTitle()).toBe('Journey');
    key(title, 'Enter');
    await settle(fixture);
    expect(details.mapTitle()).toBe('New Journey');
    title.blur();
    type(description, 'Northern coast\nSouthern coast');
    await settle(fixture);
    expect(details.mapDescription()).toBe('First\nSecond');
    description.blur();
    await settle(fixture);
    expect(details.mapDescription()).toBe('Northern coast\nSouthern coast');
    details.closeMapDetails();
    store.undo();
    expect(details.mapDescription()).toBe('First\nSecond');
    store.undo();
    expect(details.mapTitle()).toBe('Journey');
  });

  it('M1 dialog commits title on blur and Escape reverts a draft without an edit', async () => {
    const title = field(root, 'Title');
    type(title, 'Blurred title');
    title.blur();
    await settle(fixture);
    expect(details.mapTitle()).toBe('Blurred title');
    const description = field(root, 'Description');
    type(description, 'Discard this draft');
    key(description, 'Escape');
    await settle(fixture);
    expect(description.value).toBe('First\nSecond');
    expect(details.mapDescription()).toBe('First\nSecond');
    description.blur();
    details.closeMapDetails();
    store.undo();
    expect(details.mapTitle()).toBe('Journey');
    expect(details.mapDescription()).toBe('First\nSecond');
  });

  it('M1 dialog traps focus ignores backdrop clicks and closes through Close', async () => {
    const dialog = root.querySelector<HTMLElement>('[role="dialog"]');
    if (!dialog) throw new Error('M1 Map details dialog missing');
    expect(field(dialog, 'Title').value).toBe('Journey');
    const controls = Array.from(dialog.querySelectorAll<HTMLElement>('input, textarea, button, select, [tabindex]'))
      .filter((el) => !el.hasAttribute('disabled') && el.tabIndex >= 0);
    const first = controls[0];
    const last = controls[controls.length - 1];
    if (!first || !last) throw new Error('M1 dialog has no focusable controls');
    last.focus();
    key(last, 'Tab');
    expect(document.activeElement).toBe(first);
    first.focus();
    key(first, 'Tab', true);
    expect(document.activeElement).toBe(last);
    // Dispatch at the host, outside the dialog, as a backdrop-equivalent click.
    root.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(details.mapDetailsOpen()).toBe(true);
    const close = Array.from(dialog.querySelectorAll<HTMLButtonElement>('button'))
      .find((el) => el.textContent?.trim() === 'Close' || el.getAttribute('aria-label') === 'Close');
    if (!close) throw new Error('M1 dialog Close button missing');
    close.click();
    await settle(fixture);
    expect(details.mapDetailsOpen()).toBe(false);
  });

  it('shows the generation seed and generator version only when the map has provenance', async () => {
    expect(root.textContent).not.toContain('Generated with seed');
    const project = createMapProject({ width: 32, height: 32 });
    project.settings.generation = { generatorVersion: 1, options: { seed: 42, style: 'islands', landAmount: 0.4, decorate: true } };
    store.loadProject(project);
    await settle(fixture);
    expect(root.textContent?.replace(/\s+/g, ' ')).toContain('Generated with seed 42 (generator v1)');
  });
});
