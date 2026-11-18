import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { App } from '../../app';
import { createMapProject } from '../../map/map-project';
import { EditorStore, type ExportDialogState, type ExportRunState, type MapGeneration } from '../editor-store';
import { FileDownload } from '../file-download';
import type { GenerationClient } from '../generation-client';
import { PngEncoder } from '../png-export';

/**
 * The Export… menu button and the dialog it opens, through the whole App (P1 EXPORT X1, AC1, AC3 to AC5,
 * AC18 to AC20, AC23). The encoder and the download service are doubles; generation runs through a client
 * that never answers. The dialog is rendered behind @defer, so the specs wait until it is in the DOM.
 * Absence checks are anchored on the Export… button or on an open dialog.
 */

const EXPORT = 'Export…';
const GENERATE = 'Generate…';

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
}

const tick = (): Promise<void> => new Promise<void>((resolve) => setTimeout(resolve, 0));

function key(target: EventTarget, init: KeyboardEventInit): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
}

describe('Export… menu button and dialog', () => {
  let fixture: ComponentFixture<App>;
  let root: HTMLElement;
  let store: EditorStore;
  let ex: ExportDialogState;
  let run: ExportRunState;
  let encode: ReturnType<typeof vi.fn>;
  let download: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    encode = vi.fn(() => Promise.resolve(new Blob(['bytes'], { type: 'image/png' })));
    download = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null);
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [
        { provide: PngEncoder, useValue: { encode } },
        { provide: FileDownload, useValue: { download } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(App);
    root = fixture.nativeElement as HTMLElement;
    await settle(fixture);
    store = fixture.debugElement.query(By.css('app-map-editor')).injector.get(EditorStore);
    store.loadProject(createMapProject({ width: 2048, height: 2048 }));
    ex = store as unknown as ExportDialogState;
    run = store as unknown as ExportRunState;
    await settle(fixture);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const text = (el: Element | null | undefined): string => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
  const all = <T extends Element = HTMLElement>(selector: string): T[] => Array.from(root.querySelectorAll<T>(selector));
  const menuButtons = (): HTMLButtonElement[] => all<HTMLButtonElement>('nav.menu-bar .menu-actions button');
  const menuLabels = (): string[] => menuButtons().map((b) => text(b));
  const dialogs = (): HTMLElement[] => all('[role="dialog"]');
  const backdrops = (): HTMLElement[] => all('[data-testid$="backdrop"], .backdrop');

  function exportMenuButton(): HTMLButtonElement {
    const found = menuButtons().find((b) => text(b) === EXPORT);
    if (!found) throw new Error('no Export… menu button');
    return found;
  }

  function dialog(): HTMLElement {
    const el = dialogs()[0];
    if (!el) throw new Error('the dialog is not rendered');
    return el;
  }

  function dialogButton(label: string): HTMLButtonElement {
    const found = Array.from(dialog().querySelectorAll('button')).find((b) => text(b) === label);
    if (!found) throw new Error(`no dialog button ${label}`);
    return found;
  }

  async function waitFor(condition: () => boolean, label: string): Promise<void> {
    for (let i = 0; i < 100; i++) {
      await settle(fixture);
      if (condition()) return;
      await tick();
    }
    throw new Error(`timed out waiting for ${label}`);
  }

  async function open(): Promise<void> {
    exportMenuButton().click();
    await waitFor(() => dialogs().length > 0, 'the Export dialog');
    await settle(fixture);
  }

  async function waitClosed(): Promise<void> {
    await waitFor(() => dialogs().length === 0, 'the dialog to close');
  }

  describe('the menu button', () => {
    it('sits directly after Export PNG and before Generate…, as a plain enabled button, once', () => {
      const labels = menuLabels();
      expect(labels.slice(0, 4)).toEqual(['New', 'Open', 'Save', 'Export PNG']);
      expect(labels.indexOf(EXPORT)).toBe(labels.indexOf('Export PNG') + 1);
      expect(labels.indexOf(GENERATE)).toBe(labels.indexOf(EXPORT) + 1);
      expect(labels.indexOf('Undo')).toBeGreaterThan(labels.indexOf(GENERATE));
      const button = exportMenuButton();
      expect(button.getAttribute('type')).toBe('button');
      expect(button.hasAttribute('aria-pressed')).toBe(false);
      expect(button.disabled).toBe(false);
      expect(all('nav.menu-bar button').filter((b) => text(b) === EXPORT).length).toBe(1);
    });

    it('stays enabled while a generation runs', async () => {
      const gen = store as unknown as MapGeneration;
      const never = { generate: vi.fn(() => new Promise<unknown>(() => undefined)), dispose: vi.fn() };
      gen.setGenerationClient(never as unknown as GenerationClient);
      void gen.generateMap({ seed: 9, style: 'islands', landAmount: 0.4, decorate: true });
      await settle(fixture);
      expect(gen.generating()).toBe(true);
      expect(exportMenuButton().disabled).toBe(false);
    });

    it('renders no dialog, backdrop, Close or Export button while the dialog is closed', () => {
      expect(menuLabels()).toContain(EXPORT);
      expect(dialogs()).toEqual([]);
      expect(backdrops()).toEqual([]);
      const labels = all('button').map((b) => text(b));
      expect(labels).not.toContain('Close');
      expect(labels).not.toContain('Export');
    });
  });

  describe('Export PNG', () => {
    it('still encodes at 1x with no options, downloads untitled-map.png and never opens the dialog', async () => {
      expect(menuLabels()).toContain(EXPORT);
      const button = menuButtons().find((b) => text(b) === 'Export PNG');
      button!.click();
      await settle(fixture);
      await tick();
      await settle(fixture);
      expect(encode).toHaveBeenCalledTimes(1);
      expect(encode.mock.calls[0].length).toBe(3);
      expect(encode.mock.calls[0][0]).toBe(store.project);
      expect(download).toHaveBeenCalledTimes(1);
      expect(download.mock.calls[0][1]).toBe('untitled-map.png');
      expect(dialogs()).toEqual([]);
      expect(ex.exportDialogOpen()).toBe(false);
    });
  });

  describe('opening', () => {
    it('renders one modal dialog labelled Export map and a backdrop, outside the side panels and the canvas, and moves the focus in', async () => {
      await open();
      expect(dialogs().length).toBe(1);
      const el = dialog();
      expect(el.getAttribute('aria-modal')).toBe('true');
      expect(text(root.querySelector(`[id="${String(el.getAttribute('aria-labelledby'))}"]`))).toBe('Export map');
      expect(backdrops().length).toBe(1);
      for (const outer of ['aside.tools', 'aside.properties', 'app-map-canvas']) {
        expect(el.closest(outer), outer).toBeNull();
        expect(backdrops()[0].closest(outer), `backdrop in ${outer}`).toBeNull();
      }
      expect(el.contains(document.activeElement)).toBe(true);
    });

    it('does not render a Generate dialog at the same time', async () => {
      await open();
      expect(dialogs().length).toBe(1);
      expect(text(dialog())).not.toContain('Generate map');
      expect(all('[data-testid="generate-backdrop"]')).toEqual([]);
    });
  });

  describe('closing', () => {
    it('closes with Close, with the × button and with Escape, removes the dialog and the backdrop, and returns the focus to Export…', async () => {
      const ways: Array<[string, () => void]> = [
        ['Close', () => dialogButton('Close').click()],
        ['×', () => dialog().querySelector<HTMLButtonElement>('button[aria-label="Close dialog"]')!.click()],
        ['Escape', () => key(document.body, { key: 'Escape' })],
      ];
      for (const [name, close] of ways) {
        await open();
        close();
        await waitClosed();
        expect(dialogs(), name).toEqual([]);
        expect(backdrops(), name).toEqual([]);
        expect(document.activeElement, name).toBe(exportMenuButton());
      }
    });

    it('keeps the Export dialog open when the backdrop is clicked', async () => {
      await open();
      backdrops()[0].click();
      await settle(fixture);
      expect(dialogs().length).toBe(1);
      expect(ex.exportDialogOpen()).toBe(true);
    });
  });

  describe('exporting through the whole app', () => {
    it('encodes with the remembered choices, downloads once under the matching name, and keeps the outcome after Close and reopen', async () => {
      const setters = ex as unknown as { setExportFormat(i: unknown): void; setExportScale(i: unknown): void; setExportQuality(i: unknown): void };
      setters.setExportFormat('jpeg');
      setters.setExportScale(2);
      setters.setExportQuality(0.8);
      encode.mockResolvedValue(new Blob(['bytes'], { type: 'image/jpeg' }));
      await open();
      dialogButton('Export').click();
      await waitFor(() => download.mock.calls.length > 0 && !run.exporting(), 'the download');
      expect(encode).toHaveBeenCalledTimes(1);
      const options = encode.mock.calls[0][3] as { format: unknown; scale: unknown; quality: unknown };
      expect(options.format).toBe('jpeg');
      expect(options.scale).toBe(2);
      expect(options.quality as number).toBeCloseTo(0.8, 8);
      expect(download).toHaveBeenCalledTimes(1);
      expect(download.mock.calls[0][1]).toBe('untitled-map@2x.jpg');
      expect(text(dialog().querySelector('[role="status"]'))).toBe('Exported untitled-map@2x.jpg (4096 × 4096 px).');

      dialogButton('Close').click();
      await waitClosed();
      await open();
      expect(text(dialog().querySelector('[role="status"]'))).toBe('Exported untitled-map@2x.jpg (4096 × 4096 px).');
    });

    it('shows a failed export in the dialog and downloads nothing', async () => {
      encode.mockRejectedValue(new Error('the map is too large to encode'));
      await open();
      dialogButton('Export').click();
      await waitFor(() => encode.mock.calls.length > 0 && !run.exporting(), 'the failure');
      expect(text(dialog().querySelector('[role="status"]'))).toBe('Could not export image: the map is too large to encode.');
      expect(download).not.toHaveBeenCalled();
      // The failure is not shown in the menu bar message of Export PNG.
      expect(text(root.querySelector('nav.menu-bar [role="alert"]'))).not.toContain('Could not export PNG');
    });
  });
});
