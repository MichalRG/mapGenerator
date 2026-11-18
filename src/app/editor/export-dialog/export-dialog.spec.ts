import { ComponentFixture, TestBed } from '@angular/core/testing';
import { createMapProject } from '../../map/map-project';
import { EditorStore, type ExportDialogState, type ExportRunState } from '../editor-store';
import { FileDownload } from '../file-download';
import { PngEncoder } from '../png-export';
import { ExportDialog } from './export-dialog';

/**
 * The Export dialog component mounted alone (P1 EXPORT X1, AC4 to AC6, AC9 to AC11, AC13, AC18 to AC20):
 * TestBed puts it on a plain <div> host, so nothing here asserts ancestors. The dialog is opened in the
 * store first, like the Toolbar does. The encoder and the download service are doubles; the pixel size
 * rule, the controls and the status line are observed through the DOM. Format and Scale may be native
 * radios in a fieldset or a native select (AC9, AC11), so the helpers below handle both. Nothing here
 * calls undo or redo, and no assertion depends on markup the specification does not fix.
 */

interface Deferred<T> {
  promise: Promise<T>;
  resolve(value: T): void;
  reject(reason: unknown): void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

interface OptionHandle {
  disabled(): boolean;
  chosen(): boolean;
  choose(): void;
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

describe('ExportDialog', () => {
  let fixture: ComponentFixture<ExportDialog>;
  let store: EditorStore;
  let ex: ExportDialogState;
  let run: ExportRunState;
  let encode: ReturnType<typeof vi.fn>;
  let download: ReturnType<typeof vi.fn>;
  const outside: HTMLElement[] = [];

  beforeEach(async () => {
    encode = vi.fn(() => Promise.resolve(new Blob(['png'], { type: 'image/png' })));
    download = vi.fn();
    await TestBed.configureTestingModule({
      imports: [ExportDialog],
      providers: [
        EditorStore,
        { provide: PngEncoder, useValue: { encode } },
        { provide: FileDownload, useValue: { download } },
      ],
    }).compileComponents();
    store = TestBed.inject(EditorStore);
    store.loadProject(createMapProject({ width: 2048, height: 2048 }));
    ex = store as unknown as ExportDialogState;
    run = store as unknown as ExportRunState;
  });

  afterEach(() => {
    for (const el of outside.splice(0)) el.remove();
    vi.restoreAllMocks();
  });

  const setters = makeSetters();

  function makeSetters(): { format(i: unknown): void; quality(i: unknown): void; scale(i: unknown): void } {
    const target = (): { setExportFormat(i: unknown): void; setExportQuality(i: unknown): void; setExportScale(i: unknown): void } =>
      ex as unknown as { setExportFormat(i: unknown): void; setExportQuality(i: unknown): void; setExportScale(i: unknown): void };
    return {
      format: (i: unknown) => target().setExportFormat(i),
      quality: (i: unknown) => target().setExportQuality(i),
      scale: (i: unknown) => target().setExportScale(i),
    };
  }

  /** Opens the dialog in the store and mounts the component, like the Toolbar does. */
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

  function buttonByText(text: string): HTMLButtonElement | null {
    return Array.from(dialog().querySelectorAll('button')).find((b) => textOf(b) === text) ?? null;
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
    const radioGroup = Array.from(dialog().querySelectorAll<HTMLElement>('[role="radiogroup"]')).find(
      (g) => g.getAttribute('aria-label') === label,
    );
    if (radioGroup) return radioGroup;
    const l = Array.from(dialog().querySelectorAll('label')).find((el) => textOf(el) === label);
    const control = l?.getAttribute('for') ? dialog().querySelector<HTMLElement>(`[id="${String(l.getAttribute('for'))}"]`) : null;
    if (control) return control;
    throw new Error(`no ${label} control`);
  }

  function option(groupLabel: string, wanted: string): OptionHandle {
    const group = groupOf(groupLabel);
    if (group instanceof HTMLSelectElement) {
      const opt = Array.from(group.options).find((o) => labelMatches(textOf(o), wanted));
      if (!opt) throw new Error(`no option ${wanted} in ${groupLabel}`);
      return {
        disabled: () => opt.disabled || group.disabled,
        chosen: () => group.value === opt.value,
        choose: () => {
          group.value = opt.value;
          group.dispatchEvent(new Event('change', { bubbles: true }));
        },
      };
    }
    const radios = Array.from(group.querySelectorAll<HTMLInputElement>('input[type="radio"]'));
    const radio = radios.find((r) => {
      const byFor = r.id ? Array.from(group.querySelectorAll('label')).find((l) => l.getAttribute('for') === r.id) : undefined;
      const text = textOf(byFor ?? r.closest('label')) || (r.getAttribute('aria-label') ?? '');
      return labelMatches(text, wanted);
    });
    if (!radio) throw new Error(`no radio ${wanted} in ${groupLabel}`);
    return { disabled: () => radio.disabled, chosen: () => radio.checked, choose: () => radio.click() };
  }

  const format = (text: string): OptionHandle => option('Format', text);
  const scale = (text: string): OptionHandle => option('Scale', text);

  function qualitySlider(): HTMLInputElement | null {
    return dialog().querySelector<HTMLInputElement>('input[type="range"]');
  }

  function qualityBox(): HTMLInputElement | null {
    return dialog().querySelector<HTMLInputElement>('input[aria-label="Quality value"]');
  }

  function commit(input: HTMLInputElement, value: string): void {
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  async function press(el: HTMLElement): Promise<void> {
    el.click();
    await settle(fixture);
    await settle(fixture);
  }

  async function until(condition: () => boolean, label: string): Promise<void> {
    for (let i = 0; i < 200; i++) {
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

  describe('opening', () => {
    it('is a modal dialog labelled by the heading Export map, with a backdrop, and focuses an enabled control inside', async () => {
      await mount();
      const el = dialog();
      expect(el.getAttribute('aria-modal')).toBe('true');
      const labelledBy = el.getAttribute('aria-labelledby');
      expect(labelledBy).toBeTruthy();
      const heading = root().querySelector(`[id="${String(labelledBy)}"]`);
      expect(textOf(heading)).toBe('Export map');
      expect(heading?.tagName.toLowerCase()).toMatch(/^h[1-6]$/);
      expect(root().querySelector('[data-testid$="backdrop"], .backdrop')).not.toBeNull();
      const active = document.activeElement as HTMLElement;
      expect(el.contains(active)).toBe(true);
      expect((active as HTMLButtonElement).disabled).toBeFalsy();
    });

    it('offers Format and Scale as radios or selects, with no checkbox anywhere in the dialog', async () => {
      await mount();
      expect(format('PNG').chosen()).toBe(true);
      expect(scale('1x').chosen()).toBe(true);
      expect(dialog().querySelectorAll('input[type="checkbox"]').length).toBe(0);
    });
  });

  describe('Format and JPEG quality', () => {
    it('reflects the remembered format and writes the chosen one to the store', async () => {
      await mount();
      expect(format('PNG').chosen()).toBe(true);
      expect(format('JPEG').chosen()).toBe(false);
      format('JPEG').choose();
      await settle(fixture);
      expect(ex.exportFormat()).toBe('jpeg');
      expect(format('JPEG').chosen()).toBe(true);
      format('PNG').choose();
      await settle(fixture);
      expect(ex.exportFormat()).toBe('png');

      setters.format('jpeg');
      await settle(fixture);
      expect(format('JPEG').chosen()).toBe(true);
    });

    it('shows the Quality slider and number box only for JPEG, with min 0.5, max 1 and step 0.05', async () => {
      await mount();
      expect(format('PNG').chosen()).toBe(true);
      expect(qualitySlider()).toBeNull();
      expect(qualityBox()).toBeNull();

      format('JPEG').choose();
      await settle(fixture);
      const slider = qualitySlider();
      const box = qualityBox();
      expect(slider).not.toBeNull();
      expect(box).not.toBeNull();
      const label = Array.from(dialog().querySelectorAll('label')).find((l) => textOf(l) === 'Quality');
      expect(label?.getAttribute('for')).toBe(slider!.id);
      for (const input of [slider!, box!]) {
        expect(Number(input.min)).toBe(0.5);
        expect(Number(input.max)).toBe(1);
        expect(Number(input.step)).toBeCloseTo(0.05, 8);
        expect(Number(input.value)).toBeCloseTo(0.9, 8);
      }

      format('PNG').choose();
      await settle(fixture);
      expect(qualitySlider()).toBeNull();
      expect(qualityBox()).toBeNull();
    });

    it('keeps the slider and the number box in sync with the quality of the store', async () => {
      setters.format('jpeg');
      await mount();
      commit(qualitySlider()!, '0.75');
      await settle(fixture);
      expect(ex.exportQuality()).toBeCloseTo(0.75, 8);
      expect(Number(qualityBox()!.value)).toBeCloseTo(0.75, 8);

      commit(qualityBox()!, '0.62');
      await settle(fixture);
      expect(ex.exportQuality()).toBeCloseTo(0.6, 8);
      expect(Number(qualityBox()!.value)).toBeCloseTo(0.6, 8);
      expect(Number(qualitySlider()!.value)).toBeCloseTo(0.6, 8);

      setters.quality(0.95);
      await settle(fixture);
      expect(Number(qualityBox()!.value)).toBeCloseTo(0.95, 8);
      expect(Number(qualitySlider()!.value)).toBeCloseTo(0.95, 8);
    });

    it('clamps an out-of-range value and writes a rejected value back into the box', async () => {
      setters.format('jpeg');
      setters.quality(0.8);
      await mount();
      commit(qualityBox()!, '7');
      await settle(fixture);
      expect(ex.exportQuality()).toBe(1);
      expect(Number(qualityBox()!.value)).toBe(1);

      commit(qualityBox()!, '0.1');
      await settle(fixture);
      expect(ex.exportQuality()).toBe(0.5);
      expect(Number(qualityBox()!.value)).toBe(0.5);

      setters.quality(0.8);
      await settle(fixture);
      const box = qualityBox()!;
      box.value = '';
      box.dispatchEvent(new Event('input', { bubbles: true }));
      box.dispatchEvent(new Event('change', { bubbles: true }));
      await settle(fixture);
      expect(ex.exportQuality()).toBeCloseTo(0.8, 8);
      expect(Number(qualityBox()!.value)).toBeCloseTo(0.8, 8);
    });
  });

  describe('Scale and the pixel size', () => {
    it('shows the output size of the chosen scale and writes the scale to the store', async () => {
      await mount();
      expect(dialogText()).toContain('2048 × 2048 px');
      scale('2x').choose();
      await settle(fixture);
      expect(ex.exportScale()).toBe(2);
      expect(dialogText()).toContain('4096 × 4096 px');
      scale('4x').choose();
      await settle(fixture);
      expect(ex.exportScale()).toBe(4);
      expect(dialogText()).toContain('8192 × 8192 px');
      scale('1x').choose();
      await settle(fixture);
      expect(ex.exportScale()).toBe(1);
      expect(dialogText()).toContain('2048 × 2048 px');
    });

    it('reflects a remembered scale when it opens, and follows the store while it is open', async () => {
      setters.scale(2);
      await mount();
      expect(scale('2x').chosen()).toBe(true);
      expect(dialogText()).toContain('4096 × 4096 px');
      setters.scale(4);
      await settle(fixture);
      expect(scale('4x').chosen()).toBe(true);
      expect(dialogText()).toContain('8192 × 8192 px');
    });

    it('updates the size when New or Open replaces the map size while the dialog is open', async () => {
      store.loadProject(createMapProject({ width: 1024, height: 512 }));
      setters.scale(2);
      await mount();
      expect(dialogText()).toContain('2048 × 1024 px');
      store.newProject();
      await settle(fixture);
      expect(dialogText()).toContain('4096 × 4096 px');
      expect(dialogText()).not.toContain('2048 × 1024 px');
      store.loadProject(createMapProject({ width: 300, height: 200 }));
      await settle(fixture);
      expect(dialogText()).toContain('600 × 400 px');
      expect(dialogText()).not.toContain('4096 × 4096 px');
    });
  });

  describe('the size cap', () => {
    it('disables 4x on a 4096 x 4096 map with the pixel cap reason, and keeps 1x and 2x enabled', async () => {
      store.loadProject(createMapProject({ width: 4096, height: 4096 }));
      await mount();
      expect(scale('1x').disabled()).toBe(false);
      expect(scale('2x').disabled()).toBe(false);
      expect(scale('4x').disabled()).toBe(true);
      expect(dialogText()).toContain('16384 × 16384 px');
      expect(dialogText()).toContain('100000000');
    });

    it('disables 2x and 4x on an 8192 x 8192 map and keeps 1x enabled', async () => {
      store.loadProject(createMapProject({ width: 8192, height: 8192 }));
      await mount();
      expect(scale('1x').disabled()).toBe(false);
      expect(scale('2x').disabled()).toBe(true);
      expect(scale('4x').disabled()).toBe(true);
      expect(dialogText()).toContain('100000000');
    });

    it('lets a refused remembered scale stand: the status line shows the reason and Export is disabled until an allowed scale is chosen', async () => {
      store.loadProject(createMapProject({ width: 4096, height: 4096 }));
      setters.scale(4);
      await mount();
      expect(ex.exportScale()).toBe(4);
      expect(statusText()).toContain('100000000');
      expect(statusText()).toContain('16384 × 16384 px');
      expect(exportButton().disabled).toBe(true);
      await press(exportButton());
      expect(encode).not.toHaveBeenCalled();
      expect(ex.exportScale()).toBe(4);

      scale('2x').choose();
      await settle(fixture);
      expect(ex.exportScale()).toBe(2);
      expect(exportButton().disabled).toBe(false);
      expect(statusText()).not.toContain('100000000');
    });
  });

  describe('exporting', () => {
    it('shows Exporting… and disables Export and the options while it runs, keeps Close enabled, and reports success', async () => {
      const held = deferred<Blob>();
      encode.mockReturnValue(held.promise);
      store.project.settings.name = 'Northmere';
      setters.scale(2);
      await mount();
      await press(exportButton());
      expect(statusText()).toBe('Exporting…');
      expect(run.exporting()).toBe(true);
      expect(exportButton().disabled).toBe(true);
      expect(format('PNG').disabled()).toBe(true);
      expect(format('JPEG').disabled()).toBe(true);
      expect(scale('1x').disabled()).toBe(true);
      expect(scale('4x').disabled()).toBe(true);
      expect(closeButton().disabled).toBe(false);

      await until(() => encode.mock.calls.length > 0, 'the encoder call');
      expect(encode).toHaveBeenCalledTimes(1);
      held.resolve(new Blob(['png'], { type: 'image/png' }));
      await until(() => !run.exporting(), 'the end of the export');
      await settle(fixture);
      expect(statusText()).toBe('Exported northmere@2x.png (4096 × 4096 px).');
      expect(download).toHaveBeenCalledTimes(1);
      expect(exportButton().disabled).toBe(false);
      expect(format('JPEG').disabled()).toBe(false);
      expect(scale('1x').disabled()).toBe(false);
      expect(dialog()).toBeTruthy();
    });

    it('reports a failure in the status line as Could not export image and keeps the dialog usable', async () => {
      encode.mockRejectedValue(new Error('the map is too large to encode'));
      await mount();
      await press(exportButton());
      await until(() => !run.exporting(), 'the end of the export');
      await settle(fixture);
      expect(statusText()).toBe('Could not export image: the map is too large to encode.');
      expect(download).not.toHaveBeenCalled();
      expect(exportButton().disabled).toBe(false);
      expect(scale('2x').disabled()).toBe(false);

      encode.mockResolvedValue(new Blob(['png'], { type: 'image/png' }));
      await press(exportButton());
      await until(() => download.mock.calls.length > 0, 'the download');
      await until(() => !run.exporting(), 'the end of the export');
      await settle(fixture);
      expect(statusText()).toBe('Exported untitled-map.png (2048 × 2048 px).');
    });

    it('closes while an export runs without stopping it, shows Exporting… when reopened, and then the final status', async () => {
      const held = deferred<Blob>();
      encode.mockReturnValue(held.promise);
      await mount();
      await press(exportButton());
      await until(() => encode.mock.calls.length > 0, 'the encoder call');
      expect(closeButton().disabled).toBe(false);
      await press(closeButton());
      expect(ex.exportDialogOpen()).toBe(false);
      expect(run.exporting()).toBe(true);
      fixture.destroy();

      await mount();
      expect(statusText()).toBe('Exporting…');
      expect(exportButton().disabled).toBe(true);
      expect(closeButton().disabled).toBe(false);
      fixture.destroy();
      ex.closeExportDialog();

      held.resolve(new Blob(['png'], { type: 'image/png' }));
      await until(() => !run.exporting(), 'the end of the export');
      expect(download).toHaveBeenCalledTimes(1);

      await mount();
      expect(statusText()).toBe('Exported untitled-map.png (2048 × 2048 px).');
      expect(exportButton().disabled).toBe(false);
    });
  });

  describe('Close and Escape', () => {
    beforeEach(async () => {
      await mount();
    });

    it('closes with the Close button', async () => {
      await press(closeButton());
      expect(ex.exportDialogOpen()).toBe(false);
    });

    it('closes with the × button that is labelled Close dialog', async () => {
      const dismiss = dialog().querySelector<HTMLButtonElement>('button[aria-label="Close dialog"]');
      expect(dismiss).not.toBeNull();
      await press(dismiss!);
      expect(ex.exportDialogOpen()).toBe(false);
    });

    it('closes on Escape wherever the key is dispatched', async () => {
      keydown(document.body, { key: 'Escape' });
      await settle(fixture);
      expect(ex.exportDialogOpen()).toBe(false);

      ex.openExportDialog();
      await settle(fixture);
      const first = enabledFocusables()[0];
      first.focus();
      keydown(first, { key: 'Escape' });
      await settle(fixture);
      expect(ex.exportDialogOpen()).toBe(false);
    });

    it('stays open when its backdrop is clicked', async () => {
      const backdrop = root().querySelector<HTMLElement>('[data-testid$="backdrop"], .backdrop');
      expect(backdrop).not.toBeNull();
      backdrop!.click();
      await settle(fixture);
      expect(ex.exportDialogOpen()).toBe(true);
      expect(dialog()).toBeTruthy();
    });

    it('ignores Escape with Ctrl, Meta or Alt held and during IME composition', async () => {
      for (const init of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }, { isComposing: true }]) {
        keydown(document.body, { key: 'Escape', ...init });
        await settle(fixture);
        expect(ex.exportDialogOpen(), JSON.stringify(init)).toBe(true);
      }
      // Anchor: a plain Escape still closes the same dialog.
      keydown(document.body, { key: 'Escape' });
      await settle(fixture);
      expect(ex.exportDialogOpen()).toBe(false);
    });

    it('ignores Escape that another handler already handled', async () => {
      const handled = (e: Event): void => e.preventDefault();
      document.addEventListener('keydown', handled, true);
      try {
        keydown(document.body, { key: 'Escape' });
        await settle(fixture);
        expect(ex.exportDialogOpen()).toBe(true);
      } finally {
        document.removeEventListener('keydown', handled, true);
      }
      keydown(document.body, { key: 'Escape' });
      await settle(fixture);
      expect(ex.exportDialogOpen()).toBe(false);
    });
  });

  describe('the focus trap', () => {
    beforeEach(async () => {
      await mount();
    });

    it('wraps Tab on the last enabled control to the first and Shift+Tab on the first to the last', () => {
      const items = enabledFocusables();
      expect(items.length).toBeGreaterThan(2);
      const last = items[items.length - 1];
      last.focus();
      const forward = keydown(last, { key: 'Tab' });
      expect(forward.defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(items[0]);

      const first = items[0];
      first.focus();
      const backward = keydown(first, { key: 'Tab', shiftKey: true });
      expect(backward.defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(last);
    });

    it('moves the focus into the dialog on Tab and Shift+Tab while it is outside', () => {
      const stray = document.createElement('button');
      document.body.appendChild(stray);
      outside.push(stray);
      const items = enabledFocusables();
      stray.focus();
      keydown(stray, { key: 'Tab' });
      expect(document.activeElement).toBe(items[0]);
      stray.focus();
      keydown(stray, { key: 'Tab', shiftKey: true });
      expect(document.activeElement).toBe(items[items.length - 1]);
    });

    it('skips disabled controls: while an export runs only enabled controls are in the loop', async () => {
      encode.mockReturnValue(new Promise<Blob>(() => undefined));
      await press(exportButton());
      const items = enabledFocusables();
      expect(items).toContain(closeButton());
      expect(items).not.toContain(exportButton());
      const last = items[items.length - 1];
      last.focus();
      const event = keydown(last, { key: 'Tab' });
      expect(event.defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(items[0]);
      expect(dialog().contains(document.activeElement)).toBe(true);
    });
  });
});
