import { ComponentFixture, TestBed } from '@angular/core/testing';
import { createMapProject } from '../../map/map-project';
import { EditorStore, type ExportDialogState, type ExportRunState } from '../editor-store';
import { FileDownload } from '../file-download';
import { PngEncoder } from '../png-export';
import { ExportDialog } from './export-dialog';

/**
 * The tiled part of the Export dialog mounted alone (P1 EXPORT X2, AC9, AC10, AC21, AC24 to AC26): the
 * Layout and Tile size choices, 8x offered only in Tiles, the refusals and the grid line of the chosen
 * map, Cancel during a tiled run, and Close or Escape not cancelling. A tiled run is the real runner on
 * a recording canvas whose toBlob is held until the spec releases it, so the dialog is observed in the
 * middle of a run. Controls are native radios in fieldsets; nothing here counts buttons or radios, and
 * every absence check is anchored on the presence of the same control in the other layout.
 */

interface LayoutShape {
  readonly exportLayout: () => unknown;
  readonly exportTileSize: () => unknown;
  readonly exportScale: () => unknown;
  setExportLayout(input: unknown): void;
  setExportTileSize(input: unknown): void;
  setExportScale(input: unknown): void;
  setExportFormat(input: unknown): void;
}

interface HandleShape {
  disabled(): boolean;
  chosen(): boolean;
  choose(): void;
  element: HTMLInputElement;
}

interface HeldBlobShape {
  type: unknown;
  finish(blob: Blob | null): void;
}

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
}

const tick = (): Promise<void> => new Promise<void>((resolve) => setTimeout(resolve, 0));

function keydown(target: EventTarget, init: KeyboardEventInit): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
}

const textOf = (el: Element | null | undefined): string => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();

function labelMatches(labelText: string, wanted: string): boolean {
  if (labelText === wanted) return true;
  return labelText.startsWith(wanted) && !/[A-Za-z0-9]/.test(labelText.charAt(wanted.length));
}

function has(fn: () => unknown): boolean {
  try {
    fn();
    return true;
  } catch {
    return false;
  }
}

describe('ExportDialog in tiles', () => {
  let fixture: ComponentFixture<ExportDialog>;
  let store: EditorStore;
  let ex: ExportDialogState;
  let run: ExportRunState;
  let choice: LayoutShape;
  let download: ReturnType<typeof vi.fn>;
  let encode: ReturnType<typeof vi.fn>;
  let held: HeldBlobShape[];

  beforeEach(async () => {
    download = vi.fn();
    encode = vi.fn(() => new Promise<Blob>(() => undefined));
    held = [];
    // A recording canvas that draws nothing; toBlob keeps its callback until the spec finishes it.
    const quiet = new Proxy({} as Record<string, unknown>, {
      get(_target, key): unknown {
        const name = String(key);
        if (name === 'createImageData') {
          return (w: number, h: number): unknown => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h });
        }
        if (name === 'createPattern') return (): unknown => ({});
        if (name === 'measureText') return (): unknown => ({ width: 10 });
        return (): void => undefined;
      },
      set: (): boolean => true,
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => quiet) as unknown as HTMLCanvasElement['getContext']);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (this: HTMLCanvasElement, ...args: unknown[]) {
      const callback = args[0] as (blob: Blob | null) => void;
      held.push({ type: args[1], finish: callback });
    } as unknown as HTMLCanvasElement['toBlob']);
    await TestBed.configureTestingModule({
      imports: [ExportDialog],
      providers: [EditorStore, { provide: PngEncoder, useValue: { encode } }, { provide: FileDownload, useValue: { download } }],
    }).compileComponents();
    store = TestBed.inject(EditorStore);
    store.loadProject(createMapProject({ width: 2048, height: 2048 }));
    ex = store as unknown as ExportDialogState;
    run = store as unknown as ExportRunState;
    choice = store as unknown as LayoutShape;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function mount(): Promise<void> {
    ex.openExportDialog();
    fixture = TestBed.createComponent(ExportDialog);
    await settle(fixture);
    await settle(fixture);
  }

  const root = (): HTMLElement => fixture.nativeElement as HTMLElement;

  function dialog(): HTMLElement {
    const el = root().querySelector<HTMLElement>('[role="dialog"]');
    if (!el) throw new Error('the dialog is not rendered');
    return el;
  }

  const dialogText = (): string => textOf(dialog());
  const statusText = (): string => textOf(dialog().querySelector('[role="status"]'));

  function buttonByText(wanted: string): HTMLButtonElement | null {
    return Array.from(dialog().querySelectorAll('button')).find((b) => textOf(b) === wanted) ?? null;
  }

  function closeButton(): HTMLButtonElement {
    const found = buttonByText('Close');
    if (!found) throw new Error('no Close button');
    return found;
  }

  function exportButton(): HTMLButtonElement {
    const found = buttonByText('Export') ?? buttonByText('Exporting…');
    if (!found) throw new Error('no Export button');
    return found;
  }

  function groupOf(label: string): HTMLElement {
    const fieldset = Array.from(dialog().querySelectorAll('fieldset')).find((f) => textOf(f.querySelector('legend')) === label);
    if (fieldset) return fieldset;
    throw new Error(`no ${label} group`);
  }

  function option(groupLabel: string, wanted: string): HandleShape {
    const group = groupOf(groupLabel);
    const radios = Array.from(group.querySelectorAll<HTMLInputElement>('input[type="radio"]'));
    const radio = radios.find((r) => {
      const byFor = r.id ? Array.from(group.querySelectorAll('label')).find((l) => l.getAttribute('for') === r.id) : undefined;
      const labelText = textOf(byFor ?? r.closest('label')) || (r.getAttribute('aria-label') ?? '');
      return labelMatches(labelText, wanted);
    });
    if (!radio) throw new Error(`no radio ${wanted} in ${groupLabel}`);
    return { disabled: () => radio.disabled, chosen: () => radio.checked, choose: () => radio.click(), element: radio };
  }

  const layout = (wanted: string): HandleShape => option('Layout', wanted);
  const tileSize = (wanted: string): HandleShape => option('Tile size', wanted);
  const scale = (wanted: string): HandleShape => option('Scale', wanted);

  /** The text of the hint that a disabled radio points to with aria-describedby ('' when it has none). */
  function hintOf(handle: HandleShape): string {
    const id = handle.element.getAttribute('aria-describedby');
    if (!id) return '';
    return textOf(dialog().querySelector(`[id="${id}"]`));
  }

  async function press(el: HTMLElement): Promise<void> {
    el.click();
    await settle(fixture);
    await settle(fixture);
  }

  async function until(condition: () => boolean, label: string): Promise<void> {
    for (let i = 0; i < 300; i++) {
      if (condition()) return;
      await tick();
    }
    throw new Error(`timed out waiting for ${label}`);
  }

  function enabledFocusables(): HTMLElement[] {
    return Array.from(dialog().querySelectorAll<HTMLElement>('button, input, select, textarea, [tabindex]')).filter(
      (el) => !(el as HTMLButtonElement).disabled && el.getAttribute('tabindex') !== '-1',
    );
  }

  /** Finishes every held tile encode until the export ends. */
  async function drain(): Promise<void> {
    for (let i = 0; i < 600 && run.exporting(); i++) {
      const next = held.shift();
      if (next) next.finish(new Blob(['tile'], { type: typeof next.type === 'string' ? next.type : 'image/png' }));
      else await tick();
    }
    expect(run.exporting()).toBe(false);
    await settle(fixture);
  }

  /** Chooses Tiles at 4x in tiles of 4096 px, mounts, presses Export and waits until the first tile is held. */
  async function startTiledRun(): Promise<void> {
    choice.setExportLayout('tiles');
    choice.setExportTileSize(4096);
    choice.setExportScale(4);
    await mount();
    await press(exportButton());
    await until(() => held.length > 0, 'the first tile');
    await settle(fixture);
  }

  describe('Layout and Tile size', () => {
    it('offers Layout as radios Single image and Tiles, starting on Single image, and writes the choice to the store', async () => {
      await mount();
      expect(layout('Single image').chosen()).toBe(true);
      expect(layout('Tiles').chosen()).toBe(false);
      layout('Tiles').choose();
      await settle(fixture);
      expect(choice.exportLayout()).toBe('tiles');
      expect(layout('Tiles').chosen()).toBe(true);
      expect(layout('Single image').chosen()).toBe(false);
      layout('Single image').choose();
      await settle(fixture);
      expect(choice.exportLayout()).toBe('single');

      choice.setExportLayout('tiles');
      await settle(fixture);
      expect(layout('Tiles').chosen()).toBe(true);
    });

    it('shows the Tile size group and the 8x scale only in Tiles', async () => {
      await mount();
      layout('Tiles').choose();
      await settle(fixture);
      // Anchor: both controls are rendered in Tiles.
      expect(tileSize('2048 px').chosen()).toBe(false);
      expect(tileSize('4096 px').chosen()).toBe(true);
      expect(scale('8x').chosen()).toBe(false);
      expect(has(() => scale('4x'))).toBe(true);

      layout('Single image').choose();
      await settle(fixture);
      expect(has(() => groupOf('Tile size'))).toBe(false);
      expect(has(() => scale('8x'))).toBe(false);
      expect(has(() => scale('4x'))).toBe(true);
    });

    it('writes the tile size to the store and reflects a remembered one', async () => {
      choice.setExportLayout('tiles');
      choice.setExportTileSize(2048);
      await mount();
      expect(tileSize('2048 px').chosen()).toBe(true);
      expect(tileSize('4096 px').chosen()).toBe(false);
      tileSize('4096 px').choose();
      await settle(fixture);
      expect(choice.exportTileSize()).toBe(4096);
      choice.setExportTileSize(2048);
      await settle(fixture);
      expect(tileSize('2048 px').chosen()).toBe(true);
    });

    it('writes 8x to the store and shows it as chosen in Tiles', async () => {
      choice.setExportLayout('tiles');
      await mount();
      scale('8x').choose();
      await settle(fixture);
      expect(choice.exportScale()).toBe(8);
      expect(scale('8x').chosen()).toBe(true);
    });

    it('has no checkbox anywhere in Tiles layout', async () => {
      choice.setExportLayout('tiles');
      await mount();
      expect(has(() => groupOf('Tile size'))).toBe(true);
      expect(has(() => groupOf('Layout'))).toBe(true);
      expect(dialog().querySelectorAll('input[type="checkbox"]').length).toBe(0);
    });
  });

  describe('sizes, the grid and the refusals', () => {
    it('shows the output size and the grid line of the chosen scale and tile size', async () => {
      choice.setExportLayout('tiles');
      await mount();
      const cases: Array<[number, number, string, string]> = [
        [4096, 4, 'Output size: 8192 × 8192 px', '2 × 2 tiles of 4096 px'],
        [2048, 8, 'Output size: 16384 × 16384 px', '8 × 8 tiles of 2048 px'],
        [4096, 8, 'Output size: 16384 × 16384 px', '4 × 4 tiles of 4096 px'],
        [4096, 1, 'Output size: 2048 × 2048 px', '1 × 1 tile of 4096 px'],
        [2048, 2, 'Output size: 4096 × 4096 px', '2 × 2 tiles of 2048 px'],
      ];
      for (const [size, factor, sizeLine, gridLine] of cases) {
        choice.setExportTileSize(size);
        choice.setExportScale(factor);
        await settle(fixture);
        expect(dialogText(), `${factor}x in ${size}`).toContain(sizeLine);
        expect(dialogText(), `${factor}x in ${size}`).toContain(gridLine);
      }
    });

    it('shows no grid line in Single image', async () => {
      choice.setExportLayout('tiles');
      choice.setExportScale(2);
      await mount();
      expect(dialogText()).toMatch(/tiles? of \d+ px/);
      layout('Single image').choose();
      await settle(fixture);
      expect(dialogText()).toContain('Output size: 4096 × 4096 px');
      expect(dialogText()).not.toMatch(/tiles? of \d+ px/);
    });

    it('enables 4x and 8x on a 4096 map in Tiles, where Single image disables 4x with the X1 reason', async () => {
      store.loadProject(createMapProject({ width: 4096, height: 4096 }));
      await mount();
      expect(scale('4x').disabled()).toBe(true);
      expect(hintOf(scale('4x'))).toContain('100000000');

      layout('Tiles').choose();
      await settle(fixture);
      expect(scale('4x').disabled()).toBe(false);
      // Exactly 2^30 pixels is allowed.
      expect(scale('8x').disabled()).toBe(false);
      expect(hintOf(scale('8x'))).toBe('');
    });

    it('disables 8x on an 8192 map with the pixel reason as a linked hint, and keeps 4x enabled', async () => {
      store.loadProject(createMapProject({ width: 8192, height: 8192 }));
      choice.setExportLayout('tiles');
      await mount();
      expect(scale('4x').disabled()).toBe(false);
      expect(scale('8x').disabled()).toBe(true);
      expect(hintOf(scale('8x'))).toContain('8x would be 65536 × 65536 px, more than 1073741824 pixels');
    });

    it('disables a scale that needs more than 256 tiles and enables it again with the bigger tile size', async () => {
      store.loadProject(createMapProject({ width: 4100, height: 3844 }));
      choice.setExportLayout('tiles');
      choice.setExportTileSize(2048);
      await mount();
      expect(scale('8x').disabled()).toBe(true);
      expect(hintOf(scale('8x'))).toContain('8x in tiles of 2048 px would need 272 tiles, more than 256');
      tileSize('4096 px').choose();
      await settle(fixture);
      expect(scale('8x').disabled()).toBe(false);
      expect(hintOf(scale('8x'))).toBe('');
    });

    it('lets a remembered 8x stand in Single image: the reason is in the status line and Export is disabled', async () => {
      choice.setExportLayout('tiles');
      choice.setExportScale(8);
      choice.setExportLayout('single');
      await mount();
      expect(choice.exportScale()).toBe(8);
      expect(statusText()).toContain('8x is available only for tiles');
      expect(exportButton().disabled).toBe(true);
      await press(exportButton());
      expect(encode).not.toHaveBeenCalled();
      expect(held.length).toBe(0);
      expect(choice.exportScale()).toBe(8);

      // Switching to Tiles allows it again.
      layout('Tiles').choose();
      await settle(fixture);
      expect(exportButton().disabled).toBe(false);
      expect(statusText()).not.toContain('8x is available only for tiles');

      // Back in Single image, an allowed scale ends the refusal.
      layout('Single image').choose();
      await settle(fixture);
      expect(exportButton().disabled).toBe(true);
      scale('2x').choose();
      await settle(fixture);
      expect(choice.exportScale()).toBe(2);
      expect(exportButton().disabled).toBe(false);
      expect(statusText()).not.toContain('8x is available only for tiles');
    });

    it('shows the reason of a refused remembered scale in Tiles and disables Export', async () => {
      store.loadProject(createMapProject({ width: 8192, height: 8192 }));
      choice.setExportLayout('tiles');
      choice.setExportScale(8);
      await mount();
      expect(statusText()).toContain('more than 1073741824 pixels');
      expect(exportButton().disabled).toBe(true);
      await press(exportButton());
      expect(held.length).toBe(0);
      expect(download).not.toHaveBeenCalled();
    });
  });

  describe('a tiled export from the dialog', () => {
    it('shows the progress, disables the options and offers Cancel only while it runs, then reports the archive', async () => {
      choice.setExportLayout('tiles');
      choice.setExportTileSize(4096);
      choice.setExportScale(4);
      await mount();
      // Idle: the options are enabled and there is no Cancel.
      expect(buttonByText('Cancel')).toBeNull();
      expect(layout('Tiles').disabled()).toBe(false);
      expect(exportButton().disabled).toBe(false);

      await press(exportButton());
      await until(() => held.length > 0, 'the first tile');
      await settle(fixture);
      expect(statusText()).toBe('Exporting tile 1 of 4…');
      expect(exportButton().disabled).toBe(true);
      expect(layout('Single image').disabled()).toBe(true);
      expect(layout('Tiles').disabled()).toBe(true);
      expect(tileSize('2048 px').disabled()).toBe(true);
      expect(tileSize('4096 px').disabled()).toBe(true);
      expect(scale('8x').disabled()).toBe(true);
      expect(scale('1x').disabled()).toBe(true);
      const cancel = buttonByText('Cancel');
      expect(cancel).not.toBeNull();
      expect(cancel!.disabled).toBe(false);
      expect(enabledFocusables()).toContain(cancel!);
      expect(closeButton().disabled).toBe(false);

      await drain();
      expect(encode).not.toHaveBeenCalled();
      expect(download).toHaveBeenCalledTimes(1);
      expect(download.mock.calls[0][0]).toBeInstanceOf(Blob);
      expect((download.mock.calls[0][0] as Blob).type).toBe('application/zip');
      expect(download.mock.calls[0][1]).toBe('untitled-map@4x-tiles.zip');
      expect(statusText()).toBe('Exported untitled-map@4x-tiles.zip (2 × 2 tiles, 8192 × 8192 px).');
      expect(buttonByText('Cancel')).toBeNull();
      expect(exportButton().disabled).toBe(false);
      expect(layout('Single image').disabled()).toBe(false);
      expect(scale('8x').disabled()).toBe(false);
      expect(dialog()).toBeTruthy();
    }, 60000);

    it('has no Cancel button during a single-image export', async () => {
      // Anchor: a tiled run shows Cancel.
      await startTiledRun();
      expect(buttonByText('Cancel')).not.toBeNull();
      await drain();
      expect(buttonByText('Cancel')).toBeNull();
      fixture.destroy();
      ex.closeExportDialog();

      choice.setExportLayout('single');
      choice.setExportScale(2);
      await mount();
      await press(exportButton());
      await until(() => encode.mock.calls.length > 0, 'the encoder call');
      expect(run.exporting()).toBe(true);
      expect(exportButton().disabled).toBe(true);
      expect(statusText()).toBe('Exporting…');
      expect(buttonByText('Cancel')).toBeNull();
    }, 60000);

    it('cancels from the Cancel button: Cancelling…, Cancel disabled, focus kept on an enabled control, then Export cancelled.', async () => {
      await startTiledRun();
      const cancel = buttonByText('Cancel')!;
      cancel.focus();
      await press(cancel);
      expect(statusText()).toBe('Cancelling…');
      const after = buttonByText('Cancel');
      expect(after === null || after.disabled).toBe(true);
      const active = document.activeElement as HTMLElement;
      expect(dialog().contains(active)).toBe(true);
      expect((active as HTMLButtonElement).disabled).toBeFalsy();

      await drain();
      expect(statusText()).toBe('Export cancelled.');
      expect(download).not.toHaveBeenCalled();
      expect(buttonByText('Cancel')).toBeNull();
      expect(exportButton().disabled).toBe(false);
    }, 60000);

    it('keeps the focus trap working with Cancel in the loop', async () => {
      await startTiledRun();
      const items = enabledFocusables();
      expect(items).toContain(buttonByText('Cancel')!);
      const last = items[items.length - 1];
      last.focus();
      const forward = keydown(last, { key: 'Tab' });
      expect(forward.defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(items[0]);
      items[0].focus();
      const backward = keydown(items[0], { key: 'Tab', shiftKey: true });
      expect(backward.defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(last);
      await drain();
    }, 60000);
  });

  describe('Close and Escape during a tiled export', () => {
    it('close the dialog without cancelling, and reopening shows the progress with Cancel and then the final status', async () => {
      await startTiledRun();
      await press(closeButton());
      expect(ex.exportDialogOpen()).toBe(false);
      expect(run.exporting()).toBe(true);
      expect(statusText()).not.toBe('Cancelling…');
      fixture.destroy();

      await mount();
      expect(statusText()).toMatch(/^Exporting tile \d of 4…$/);
      expect(buttonByText('Cancel')).not.toBeNull();
      expect(buttonByText('Cancel')!.disabled).toBe(false);

      await drain();
      expect(download).toHaveBeenCalledTimes(1);
      expect(statusText()).toBe('Exported untitled-map@4x-tiles.zip (2 × 2 tiles, 8192 × 8192 px).');
    }, 60000);

    it('never cancel on Escape: the export goes on and the archive is delivered', async () => {
      await startTiledRun();
      expect(buttonByText('Cancel')).not.toBeNull();
      keydown(document.body, { key: 'Escape' });
      await settle(fixture);
      expect(ex.exportDialogOpen()).toBe(false);
      expect(run.exporting()).toBe(true);
      expect(run.exportStatus()).not.toBe('Cancelling…');
      await drain();
      expect(run.exportStatus()).toBe('Exported untitled-map@4x-tiles.zip (2 × 2 tiles, 8192 × 8192 px).');
      expect(download).toHaveBeenCalledTimes(1);
    }, 60000);
  });
});
