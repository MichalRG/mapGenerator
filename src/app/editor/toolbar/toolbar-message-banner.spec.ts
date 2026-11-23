import { ComponentFixture, TestBed } from '@angular/core/testing';
import { createMapProject } from '../../map/map-project';
import { serializeProject } from '../../map/project-file';
import { EditorStore, type CanvasProblemReport } from '../editor-store';
import { FileDownload } from '../file-download';
import { PngEncoder } from '../png-export';
import { Toolbar } from './toolbar';

/**
 * P1 POLISH U1: the menu-bar message shows in one role=alert with a separate 'Dismiss message' button.
 * Behaviour only (jsdom has no layout). Every absence check is anchored on a shown banner first.
 */

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
}

async function completeNew(fixture: ComponentFixture<unknown>): Promise<void> {
  await settle(fixture);
  const root = fixture.nativeElement as HTMLElement;
  const dialog = root.querySelector<HTMLElement>('[role="dialog"]');
  expect(dialog, 'New size picker').not.toBeNull();
  const create = Array.from(dialog!.querySelectorAll<HTMLButtonElement>('button'))
    .find((b) => /^(?:Create|New)(?: (?:new )?map)?$/i.test(b.textContent?.trim() ?? '') && !b.disabled);
  expect(create).toBeDefined();
  create!.click();
  await settle(fixture);
}

const flush = (): Promise<void> => new Promise<void>((resolve) => setTimeout(resolve, 0));

interface BannerSnapshot {
  project: string;
  canUndo: boolean;
  canRedo: boolean;
  tool: string;
  symbol: number;
  path: number;
  label: number;
  view: string;
  zoom: string;
  generateOpen: boolean;
  exportOpen: boolean;
}

const T = 'Could not show the hidden Land layer: no memory.';
const U = 'Could not show the hidden Water layer: no memory.';

describe('Toolbar message banner (Toolbar mounted alone)', () => {
  let fixture: ComponentFixture<Toolbar>;
  let toolbar: Toolbar;
  let store: EditorStore;
  let report: CanvasProblemReport;
  let root: HTMLElement;
  let download: { download: ReturnType<typeof vi.fn> };
  let encoder: { encode: ReturnType<typeof vi.fn> };

  beforeEach(async () => {
    download = { download: vi.fn() };
    encoder = { encode: vi.fn(() => Promise.resolve(new Blob(['png']))) };
    await TestBed.configureTestingModule({
      imports: [Toolbar],
      providers: [
        EditorStore,
        { provide: FileDownload, useValue: download },
        { provide: PngEncoder, useValue: encoder },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(Toolbar);
    toolbar = fixture.componentInstance;
    store = TestBed.inject(EditorStore);
    report = store as unknown as CanvasProblemReport;
    root = fixture.nativeElement as HTMLElement;
    await settle(fixture);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const text = (el: Element | null | undefined): string => el?.textContent?.trim() ?? '';
  const alerts = (): HTMLElement[] => Array.from(document.querySelectorAll<HTMLElement>('[role="alert"]'));
  const closeButtons = (): HTMLButtonElement[] =>
    Array.from(root.querySelectorAll<HTMLButtonElement>('nav.menu-bar button[aria-label="Dismiss message"]'));
  const menuButton = (label: string): HTMLButtonElement => {
    const b = Array.from(root.querySelectorAll<HTMLButtonElement>('nav.menu-bar button')).find((x) => text(x) === label);
    if (!b) throw new Error(`no ${label} button`);
    return b;
  };

  /** One alert with the full text, and a native close button outside it. */
  function expectBanner(expected?: string): void {
    expect(alerts().length).toBe(1);
    const alert = alerts()[0];
    expect(root.querySelector('nav.menu-bar')?.contains(alert)).toBe(true);
    expect(text(alert)).not.toBe('');
    expect(text(alert)).toBe(toolbar.message());
    if (expected !== undefined) expect(text(alert)).toBe(expected);
    expect(alert.querySelectorAll('button, a, input, select, textarea, [tabindex], [role="button"]').length).toBe(0);
    const buttons = closeButtons();
    expect(buttons.length).toBe(1);
    expect(alert.contains(buttons[0])).toBe(false);
    expect(buttons[0].type).toBe('button');
    expect(buttons[0].hasAttribute('aria-pressed')).toBe(false);
  }

  const failSave = async (): Promise<void> => {
    download.download.mockImplementation(() => {
      throw new Error('disk full');
    });
    menuButton('Save').click();
    await settle(fixture);
  };

  const snapshot = (): BannerSnapshot => ({
    project: serializeProject(store.project),
    canUndo: store.canUndo(),
    canRedo: store.canRedo(),
    tool: store.activeToolId(),
    symbol: store.selectedSymbolIndex(),
    path: store.selectedPathIndex(),
    label: store.selectedLabelIndex(),
    view: JSON.stringify(store.view()),
    zoom: store.zoomText(),
    generateOpen: store.generateDialogOpen(),
    exportOpen: store.exportDialogOpen(),
  });

  it('shows a New message in one alert with a separate Dismiss message button', async () => {
    vi.spyOn(store, 'newProject').mockImplementation(() => {
      throw new Error('boom');
    });
    menuButton('New').click();
    await completeNew(fixture);
    expectBanner();
    expect(text(alerts()[0])).toContain('Could not start a new map');
  });

  it.each([
    ['Open', 'Could not open file'],
    ['Save', 'Could not save file'],
    ['Export PNG', 'Could not export PNG'],
    ['texture', 'Could not import texture "wide.png": too wide.'],
  ])('shows a %s message in one alert with a separate Dismiss message button', async (source, message) => {
    switch (source) {
      case 'Open': {
        const file = new Blob(['not json']);
        Object.defineProperty(file, 'text', { value: async () => 'not json' });
        await toolbar.openFile(file);
        break;
      }
      case 'Save':
        await failSave();
        break;
      case 'Export PNG':
        encoder.encode.mockRejectedValue(new Error('no memory'));
        menuButton('Export PNG').click();
        await flush();
        break;
      case 'texture':
        toolbar.showTextureMessage(message);
        break;
      default:
        throw new Error(`Unknown banner source ${source}`);
    }
    await settle(fixture);
    expectBanner();
    expect(text(alerts()[0])).toContain(message);
  });

  it('shows a canvas problem in one alert with a separate Dismiss message button', async () => {
    report.reportCanvasProblem(T);
    await settle(fixture);
    expectBanner(T);
  });

  it('removes the alert and the close button when a new map is started', async () => {
    await failSave();
    expectBanner();
    menuButton('New').click();
    await completeNew(fixture);
    await settle(fixture);
    expect(alerts()).toEqual([]);
    expect(closeButtons()).toEqual([]);
  });

  it('removes the alert and the close button when the close button is pressed on a Save failure', async () => {
    await failSave();
    expectBanner();
    closeButtons()[0].click();
    await settle(fixture);
    expect(toolbar.message()).toBeNull();
    expect(alerts()).toEqual([]);
    expect(closeButtons()).toEqual([]);
  });

  it('clears the canvas message and the banner when the close button is pressed on a canvas problem', async () => {
    report.reportCanvasProblem(T);
    await settle(fixture);
    expectBanner(T);
    closeButtons()[0].click();
    await settle(fixture);
    expect(toolbar.message()).toBeNull();
    expect(report.canvasMessage()).toBe('');
    expect(alerts()).toEqual([]);
    expect(closeButtons()).toEqual([]);
  });

  it('clears the canvas message when the close button is pressed on a toolbar message', async () => {
    report.reportCanvasProblem(T);
    await settle(fixture);
    await failSave();
    expectBanner();
    closeButtons()[0].click();
    await settle(fixture);
    expect(report.canvasMessage()).toBe('');
  });

  it('changes nothing else when the close button is pressed', async () => {
    store.beginStroke({ x: 100, y: 100 });
    store.extendStroke({ x: 160, y: 100 });
    store.endStroke();
    store.zoomIn();
    expect(store.canUndo()).toBe(true);
    await failSave();
    expectBanner();
    const replaced: unknown[] = [];
    store.projectReplaced.subscribe((p) => replaced.push(p));
    const before = snapshot();
    closeButtons()[0].click();
    await settle(fixture);
    expect(closeButtons()).toEqual([]);
    expect(snapshot()).toEqual(before);
    expect(replaced).toEqual([]);
  }, 30000);

  it('still applies an Open that was pending when the close button was pressed', async () => {
    await failSave();
    expectBanner();
    let release!: (value: string) => void;
    const pending = new Promise<string>((resolve) => {
      release = resolve;
    });
    const file = new Blob(['x']);
    Object.defineProperty(file, 'text', { value: () => pending, configurable: true });
    const replaced: unknown[] = [];
    store.projectReplaced.subscribe((p) => replaced.push(p));
    const opening = toolbar.openFile(file);
    closeButtons()[0].click();
    await settle(fixture);
    expect(closeButtons()).toEqual([]);
    release(serializeProject(createMapProject()));
    await opening;
    await settle(fixture);
    expect(replaced.length).toBe(1);
  }, 30000);

  it('shows the failure of an Open that was pending when the close button was pressed', async () => {
    await failSave();
    expectBanner();
    let release!: (value: string) => void;
    const pending = new Promise<string>((resolve) => {
      release = resolve;
    });
    const file = new Blob(['x']);
    Object.defineProperty(file, 'text', { value: () => pending, configurable: true });
    const opening = toolbar.openFile(file);
    closeButtons()[0].click();
    await settle(fixture);
    expect(closeButtons()).toEqual([]);
    release('not json');
    await opening;
    await settle(fixture);
    expectBanner();
    expect(text(alerts()[0])).toContain('Could not open file');
  });

  it('shows a later Save failure again after a dismiss', async () => {
    await failSave();
    closeButtons()[0].click();
    await settle(fixture);
    expect(closeButtons()).toEqual([]);
    await failSave();
    expectBanner();
    expect(text(alerts()[0])).toContain('Could not save file');
  });

  it('shows a later texture message again after a dismiss', async () => {
    toolbar.showTextureMessage('first');
    await settle(fixture);
    closeButtons()[0].click();
    await settle(fixture);
    expect(closeButtons()).toEqual([]);
    toolbar.showTextureMessage('second');
    await settle(fixture);
    expectBanner('second');
  });

  it('shows the same canvas problem again after a dismiss', async () => {
    report.reportCanvasProblem(T);
    await settle(fixture);
    closeButtons()[0].click();
    await settle(fixture);
    expect(alerts()).toEqual([]);
    report.reportCanvasProblem(T);
    await settle(fixture);
    expectBanner(T);
  });

  it('shows the same canvas problem again after a dismiss and a New', async () => {
    await failSave();
    closeButtons()[0].click();
    await settle(fixture);
    expect(closeButtons()).toEqual([]);
    report.reportCanvasProblem(T);
    await settle(fixture);
    menuButton('New').click();
    await completeNew(fixture);
    await settle(fixture);
    expect(alerts()).toEqual([]);
    report.reportCanvasProblem(T);
    await settle(fixture);
    expectBanner(T);
  });

  it('shows the same canvas problem again after a dismiss and an Open', async () => {
    await failSave();
    closeButtons()[0].click();
    await settle(fixture);
    expect(closeButtons()).toEqual([]);
    report.reportCanvasProblem(T);
    await settle(fixture);
    await toolbar.openFile(new Blob([serializeProject(createMapProject())]));
    await settle(fixture);
    expect(alerts()).toEqual([]);
    report.reportCanvasProblem(T);
    await settle(fixture);
    expectBanner(T);
  }, 30000);

  it('shows a different canvas problem after a dismiss', async () => {
    report.reportCanvasProblem(T);
    await settle(fixture);
    closeButtons()[0].click();
    await settle(fixture);
    expect(alerts()).toEqual([]);
    report.reportCanvasProblem(U);
    await settle(fixture);
    expectBanner(U);
  });
});
