import { ComponentFixture, TestBed } from '@angular/core/testing';
import { createMapProject } from '../../map/map-project';
import { serializeProject } from '../../map/project-file';
import { AUTOSAVE_STORAGE, type AutosaveSnapshot, type AutosaveStorage } from '../autosave-storage';
import { EditorStore } from '../editor-store';
import { MapEditor } from '../map-editor/map-editor';
import { RecoveryDialog } from './recovery-dialog';

class MemoryStorage implements AutosaveStorage {
  snapshot: AutosaveSnapshot | null = null;
  readonly operations: string[] = [];

  async read(): Promise<AutosaveSnapshot | null> {
    return this.snapshot;
  }

  async write(snapshot: AutosaveSnapshot): Promise<void> {
    this.operations.push('write');
    this.snapshot = snapshot;
  }

  async clear(): Promise<void> {
    this.operations.push('clear');
    this.snapshot = null;
  }
}

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  for (let i = 0; i < 2; i++) {
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
    fixture.detectChanges();
  }
}

describe('RecoveryDialog', () => {
  it('shows the map name and the localised save time and reports each choice', async () => {
    await TestBed.configureTestingModule({ imports: [RecoveryDialog] }).compileComponents();
    const fixture = TestBed.createComponent(RecoveryDialog);
    const savedAt = '2026-12-01T10:00:00.000Z';
    fixture.componentRef.setInput('name', 'Isle of Mist');
    fixture.componentRef.setInput('savedAt', savedAt);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('[role="dialog"] h2')?.textContent?.trim()).toBe('Recover unsaved map?');
    expect(root.querySelector('[data-testid="recovery-name"]')?.textContent).toBe('Isle of Mist');
    expect(root.querySelector('[data-testid="recovery-time"]')?.textContent).toBe(new Date(savedAt).toLocaleString());
    const choices: string[] = [];
    fixture.componentInstance.restoreRequested.subscribe(() => choices.push('restore'));
    fixture.componentInstance.discardRequested.subscribe(() => choices.push('discard'));
    const buttons = Array.from(root.querySelectorAll('button'));
    expect(buttons.map((b) => b.textContent?.trim())).toEqual(['Restore', 'Discard']);
    buttons[0].click();
    buttons[1].click();
    expect(choices).toEqual(['restore', 'discard']);
  });

  it('shows an unparseable save time as stored', async () => {
    await TestBed.configureTestingModule({ imports: [RecoveryDialog] }).compileComponents();
    const fixture = TestBed.createComponent(RecoveryDialog);
    fixture.componentRef.setInput('name', 'Map');
    fixture.componentRef.setInput('savedAt', 'yesterday');
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('[data-testid="recovery-time"]')?.textContent).toBe('yesterday');
  });

  describe('focus', () => {
    let fixture: ComponentFixture<RecoveryDialog>;
    const stray: HTMLElement[] = [];
    const buttons = (): HTMLButtonElement[] => Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('button'));
    const keydown = (target: HTMLElement, init: KeyboardEventInit): KeyboardEvent => {
      const event = new KeyboardEvent('keydown', { ...init, bubbles: true, cancelable: true });
      target.dispatchEvent(event);
      return event;
    };

    beforeEach(async () => {
      await TestBed.configureTestingModule({ imports: [RecoveryDialog] }).compileComponents();
      fixture = TestBed.createComponent(RecoveryDialog);
      fixture.componentRef.setInput('name', 'Map');
      fixture.componentRef.setInput('savedAt', '2026-12-01T10:00:00.000Z');
      document.body.appendChild(fixture.nativeElement as HTMLElement);
      fixture.detectChanges();
      await fixture.whenStable();
    });

    afterEach(() => {
      stray.splice(0).forEach((element) => element.remove());
      (fixture.nativeElement as HTMLElement).remove();
    });

    it('focuses Restore after the first render', () => {
      expect(document.activeElement).toBe(buttons()[0]);
    });

    it('wraps Tab on Discard to Restore and Shift+Tab on Restore to Discard', () => {
      const [restore, discard] = buttons();
      discard.focus();
      expect(keydown(discard, { key: 'Tab' }).defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(restore);
      expect(keydown(restore, { key: 'Tab', shiftKey: true }).defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(discard);
    });

    it('moves the focus into the dialog on Tab while it is outside', () => {
      const outside = document.createElement('button');
      document.body.appendChild(outside);
      stray.push(outside);
      outside.focus();
      keydown(outside, { key: 'Tab' });
      expect(document.activeElement).toBe(buttons()[0]);
      outside.focus();
      keydown(outside, { key: 'Tab', shiftKey: true });
      expect(document.activeElement).toBe(buttons()[1]);
    });
  });
});

describe('MapEditor recovery dialog', () => {
  let storage: MemoryStorage;
  let fixture: ComponentFixture<MapEditor>;
  let store: EditorStore;

  beforeEach(async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null);
    storage = new MemoryStorage();
    const project = createMapProject();
    project.settings.name = 'Isle of Mist';
    storage.snapshot = { name: 'Isle of Mist', savedAt: '2026-12-01T10:00:00.000Z', text: serializeProject(project) };
    await TestBed.configureTestingModule({
      imports: [MapEditor],
      providers: [{ provide: AUTOSAVE_STORAGE, useValue: storage }],
    }).compileComponents();
    fixture = TestBed.createComponent(MapEditor);
    store = fixture.debugElement.injector.get(EditorStore);
    await settle(fixture);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const dialog = (): HTMLElement | null => (fixture.nativeElement as HTMLElement).querySelector('app-recovery-dialog');
  const button = (text: string): HTMLButtonElement =>
    Array.from(dialog()!.querySelectorAll('button')).find((b) => b.textContent?.trim() === text)!;

  it('opens on start and ignores editor shortcuts while open', () => {
    expect(dialog()).not.toBeNull();
    expect(store.modalDialogOpen()).toBe(true);
    const undo = vi.spyOn(store, 'undo');
    const remove = vi.spyOn(store, 'deleteSelectedSymbol');
    for (const init of [{ key: 'z', ctrlKey: true }, { key: 'Delete' }, { key: 'Backspace' }]) {
      document.dispatchEvent(new KeyboardEvent('keydown', { ...init, bubbles: true, cancelable: true }));
    }
    expect(undo).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
    expect(store.documentDirty()).toBe(false);
    expect(storage.operations).toEqual([]);
  });

  it('restores the map as unsaved on Restore', async () => {
    button('Restore').click();
    await settle(fixture);
    expect(dialog()).toBeNull();
    expect(store.project.settings.name).toBe('Isle of Mist');
    expect(store.documentDirty()).toBe(true);
  });

  it('deletes the snapshot on Discard', async () => {
    const before = store.project;
    button('Discard').click();
    await settle(fixture);
    expect(dialog()).toBeNull();
    expect(store.project).toBe(before);
    expect(storage.snapshot).toBeNull();
  });

  it('shows a restore failure in the message banner', async () => {
    fixture.destroy();
    TestBed.resetTestingModule();
    storage.snapshot = { name: 'Broken', savedAt: '2026-12-01T10:00:00.000Z', text: '{not json' };
    await TestBed.configureTestingModule({
      imports: [MapEditor],
      providers: [{ provide: AUTOSAVE_STORAGE, useValue: storage }],
    }).compileComponents();
    fixture = TestBed.createComponent(MapEditor);
    await settle(fixture);
    button('Restore').click();
    await settle(fixture);
    expect(dialog()).toBeNull();
    const alert = (fixture.nativeElement as HTMLElement).querySelector('nav.menu-bar [role="alert"]');
    expect(alert?.textContent?.trim().startsWith('The recovered map could not be restored: ')).toBe(true);
    expect(storage.snapshot).toBeNull();
  });
});
