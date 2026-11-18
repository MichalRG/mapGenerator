import { ComponentFixture, TestBed } from '@angular/core/testing';
import { createMapProject } from '../../map/map-project';
import { EditorStore, type ExportRunState } from '../editor-store';
import { FileDownload } from '../file-download';
import { PngEncoder } from '../png-export';
import { SvgEncoder } from '../svg-encoder';
import { ExportDialog } from './export-dialog';

/**
 * The SVG choice of the Export dialog mounted alone (P1 EXPORT X3, AC5 to AC7, AC9): SVG is the third
 * Format radio; with it chosen the Quality, Scale, Layout and Tile size controls are replaced by a short
 * hint, the output size is the map size, and Export is enabled whatever scale or layout the store
 * remembers; choosing PNG again brings the remembered choices back. A running SVG export disables the
 * Format radios and offers no Cancel. The encoders and the download service are test doubles. Every
 * absence check is anchored on the presence of the same control with another format chosen.
 */

interface ChoiceShape {
  readonly exportFormat: () => unknown;
  readonly exportScale: () => unknown;
  readonly exportLayout: () => unknown;
  setExportFormat(input: unknown): void;
  setExportScale(input: unknown): void;
  setExportLayout(input: unknown): void;
  setExportTileSize(input: unknown): void;
  setExportQuality(input: unknown): void;
  openExportDialog(): void;
}

interface HandleShape {
  disabled(): boolean;
  chosen(): boolean;
  choose(): void;
  element: HTMLInputElement;
}

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
}

const tick = (): Promise<void> => new Promise<void>((resolve) => setTimeout(resolve, 0));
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

describe('ExportDialog with SVG', () => {
  let fixture: ComponentFixture<ExportDialog>;
  let store: EditorStore;
  let choice: ChoiceShape;
  let run: ExportRunState;
  let svgEncode: ReturnType<typeof vi.fn>;
  let pngEncode: ReturnType<typeof vi.fn>;
  let download: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    svgEncode = vi.fn(() => new Promise<Blob>(() => undefined));
    pngEncode = vi.fn(() => new Promise<Blob>(() => undefined));
    download = vi.fn();
    await TestBed.configureTestingModule({
      imports: [ExportDialog],
      providers: [
        EditorStore,
        { provide: SvgEncoder, useValue: { encode: svgEncode } },
        { provide: PngEncoder, useValue: { encode: pngEncode } },
        { provide: FileDownload, useValue: { download } },
      ],
    }).compileComponents();
    store = TestBed.inject(EditorStore);
    store.loadProject(createMapProject({ width: 2048, height: 2048 }));
    choice = store as unknown as ChoiceShape;
    run = store as unknown as ExportRunState;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function mount(): Promise<void> {
    choice.openExportDialog();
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

  function radiosOf(groupLabel: string): HTMLInputElement[] {
    return Array.from(groupOf(groupLabel).querySelectorAll<HTMLInputElement>('input[type="radio"]'));
  }

  function labelOfRadio(group: HTMLElement, radio: HTMLInputElement): string {
    const byFor = radio.id ? Array.from(group.querySelectorAll('label')).find((l) => l.getAttribute('for') === radio.id) : undefined;
    return textOf(byFor ?? radio.closest('label')) || (radio.getAttribute('aria-label') ?? '');
  }

  function option(groupLabel: string, wanted: string): HandleShape {
    const group = groupOf(groupLabel);
    const radio = radiosOf(groupLabel).find((r) => labelMatches(labelOfRadio(group, r), wanted));
    if (!radio) throw new Error(`no radio ${wanted} in ${groupLabel}`);
    return { disabled: () => radio.disabled, chosen: () => radio.checked, choose: () => radio.click(), element: radio };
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

  /** The store remembers JPEG at quality 0.6, Tiles layout, 8x and 2048 px tiles; SVG is then chosen. */
  function rememberEverythingThenChooseSvg(): void {
    choice.setExportFormat('jpeg');
    choice.setExportQuality(0.6);
    choice.setExportLayout('tiles');
    choice.setExportScale(8);
    choice.setExportTileSize(2048);
    choice.setExportFormat('svg');
  }

  describe('the Format choice', () => {
    it('offers PNG, JPEG and SVG in that order, and the SVG radio has the id export-format-svg and the label SVG', async () => {
      await mount();
      const group = groupOf('Format');
      expect(radiosOf('Format').map((r) => labelOfRadio(group, r))).toEqual(['PNG', 'JPEG', 'SVG']);
      const svg = root().querySelector<HTMLInputElement>('#export-format-svg');
      expect(svg).not.toBeNull();
      expect(svg?.type).toBe('radio');
      expect(textOf(root().querySelector('label[for="export-format-svg"]'))).toBe('SVG');
    });

    it('writes SVG to the store when it is chosen, checks it, and goes back to PNG', async () => {
      await mount();
      expect(option('Format', 'PNG').chosen()).toBe(true);
      expect(option('Format', 'SVG').chosen()).toBe(false);
      option('Format', 'SVG').choose();
      await settle(fixture);
      expect(choice.exportFormat()).toBe('svg');
      expect(option('Format', 'SVG').chosen()).toBe(true);
      expect(option('Format', 'PNG').chosen()).toBe(false);
      option('Format', 'PNG').choose();
      await settle(fixture);
      expect(choice.exportFormat()).toBe('png');
    });

    it('reflects a remembered SVG choice when the dialog opens', async () => {
      choice.setExportFormat('svg');
      await mount();
      expect(option('Format', 'SVG').chosen()).toBe(true);
    });

    it('disables all three Format radios while an SVG export runs', async () => {
      choice.setExportFormat('svg');
      await mount();
      expect(radiosOf('Format').every((r) => !r.disabled)).toBe(true);
      await press(exportButton());
      await until(() => svgEncode.mock.calls.length > 0, 'the SVG encoder call');
      await settle(fixture);
      expect(run.exporting()).toBe(true);
      expect(statusText()).toBe('Exporting…');
      expect(radiosOf('Format').length).toBe(3);
      expect(radiosOf('Format').every((r) => r.disabled)).toBe(true);
    });
  });

  describe('options that do not apply to SVG', () => {
    it('shows no Quality, Scale, Layout or Tile size control, even when the store remembers them, and says why', async () => {
      rememberEverythingThenChooseSvg();
      await mount();
      // Anchor: the dialog is there, with SVG chosen, Export and a status line.
      expect(option('Format', 'SVG').chosen()).toBe(true);
      expect(exportButton()).toBeTruthy();
      expect(has(() => groupOf('Scale'))).toBe(false);
      expect(has(() => groupOf('Layout'))).toBe(false);
      expect(has(() => groupOf('Tile size'))).toBe(false);
      expect(Array.from(dialog().querySelectorAll('label')).some((l) => textOf(l) === 'Quality')).toBe(false);
      // The reason: a short hint that mentions what does not apply.
      expect(dialogText()).toMatch(/scal/i);

      // The same controls are there with another format chosen.
      option('Format', 'JPEG').choose();
      await settle(fixture);
      expect(has(() => groupOf('Scale'))).toBe(true);
      expect(has(() => groupOf('Layout'))).toBe(true);
      expect(has(() => groupOf('Tile size'))).toBe(true);
      expect(Array.from(dialog().querySelectorAll('label')).some((l) => textOf(l) === 'Quality')).toBe(true);
    });

    it('shows the map size as the output size whatever scale is remembered', async () => {
      choice.setExportScale(4);
      await mount();
      expect(dialogText()).toContain('8192 × 8192 px');
      option('Format', 'SVG').choose();
      await settle(fixture);
      expect(option('Format', 'SVG').chosen()).toBe(true);
      expect(dialogText()).toContain('2048 × 2048 px');
      expect(dialogText()).not.toContain('8192 × 8192 px');
    });

    it('brings the Scale, Layout and Tile size controls back with the remembered values when PNG is chosen again', async () => {
      choice.setExportLayout('tiles');
      choice.setExportScale(4);
      choice.setExportTileSize(2048);
      choice.setExportFormat('svg');
      await mount();
      expect(has(() => groupOf('Scale'))).toBe(false);
      option('Format', 'PNG').choose();
      await settle(fixture);
      expect(option('Scale', '4x').chosen()).toBe(true);
      expect(option('Layout', 'Tiles').chosen()).toBe(true);
      expect(option('Tile size', '2048 px').chosen()).toBe(true);
    });
  });

  describe('Export for SVG', () => {
    it('is enabled when the remembered scale is refused for the map, and shows no refusal', async () => {
      store.loadProject(createMapProject({ width: 8192, height: 8192 }));
      choice.setExportScale(4);
      await mount();
      // Anchor: with PNG the same remembered scale is refused.
      expect(exportButton().disabled).toBe(true);
      expect(statusText()).not.toBe('');
      const refusal = statusText();

      option('Format', 'SVG').choose();
      await settle(fixture);
      expect(option('Format', 'SVG').chosen()).toBe(true);
      expect(exportButton().disabled).toBe(false);
      expect(statusText()).toBe('');
      expect(dialogText()).not.toContain(refusal);
      expect(dialogText()).toContain('8192 × 8192 px');
    });

    it('is enabled when 8x and the Tiles layout are remembered, and runs a plain export without Cancel', async () => {
      rememberEverythingThenChooseSvg();
      await mount();
      expect(exportButton().disabled).toBe(false);
      await press(exportButton());
      await until(() => svgEncode.mock.calls.length > 0, 'the SVG encoder call');
      await settle(fixture);
      // Anchor: the export is running.
      expect(run.exporting()).toBe(true);
      expect(statusText()).toBe('Exporting…');
      expect(buttonByText('Close')).not.toBeNull();
      expect(buttonByText('Cancel')).toBeNull();
      expect(pngEncode).not.toHaveBeenCalled();
    });

    it('finishes with the file name and the map size, and downloads the SVG', async () => {
      choice.setExportFormat('svg');
      svgEncode.mockResolvedValue(new Blob(['<svg/>'], { type: 'image/svg+xml' }));
      await mount();
      await press(exportButton());
      await until(() => !run.exporting(), 'the end of the export');
      await settle(fixture);
      expect(statusText()).toBe('Exported untitled-map.svg (2048 × 2048 px).');
      expect(download).toHaveBeenCalledTimes(1);
      expect(download.mock.calls[0][1]).toBe('untitled-map.svg');
      expect(exportButton().disabled).toBe(false);
    });

    it('shows a failure of the SVG export and allows another try', async () => {
      choice.setExportFormat('svg');
      svgEncode.mockRejectedValueOnce(new Error('the SVG would be larger than 16 MiB'));
      await mount();
      await press(exportButton());
      await until(() => !run.exporting(), 'the end of the export');
      await settle(fixture);
      expect(statusText()).toBe('Could not export image: the SVG would be larger than 16 MiB.');
      expect(download).not.toHaveBeenCalled();
      expect(exportButton().disabled).toBe(false);
    });
  });
});
