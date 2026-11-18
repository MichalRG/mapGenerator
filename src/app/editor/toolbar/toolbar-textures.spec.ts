import { ComponentFixture, DeferBlockState, TestBed } from '@angular/core/testing';
import type { MapTexture, TextureArea } from '../../map/textures';
import { EditorStore, type TextureChoice } from '../editor-store';
import { FileDownload } from '../file-download';
import { IconDecoder } from '../icon-decoder';
import { PngEncoder } from '../png-export';
import type { TextureFile } from '../texture-import';
import { Toolbar } from './toolbar';

/**
 * A2 T11 (AC13): the Textures section of the Properties panel. It appears only in Parchment and
 * Monochrome, behind a 'Textures' summary that opens it for the editor session; its import and remove
 * controls sit outside the menu bar and outside the Symbol palette. Toolbar is mounted alone on a plain
 * host. Decoding is a fake IconDecoder and the file picker is driven by defining `files` on the hidden
 * input. Deferred content is resolved through getDeferBlocks, never through the native toggle event.
 */

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
}
const flush = (): Promise<void> => new Promise<void>((resolve) => setTimeout(resolve, 0));

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
function fileOf(name: string, bytes: Uint8Array, type = 'image/png'): TextureFile {
  return { name, type, size: bytes.length, arrayBuffer: () => Promise.resolve(bytes.slice().buffer) };
}
function png(name: string, tag = 0): TextureFile {
  const bytes = new Uint8Array(16);
  bytes.set(SIGNATURE);
  bytes[8] = tag;
  return fileOf(name, bytes);
}
const pngData = (n: number): string => 'data:image/png;base64,' + btoa(String.fromCharCode(...SIGNATURE, n));
/** The data URL of what png() makes: 16 bytes, the signature, then the tag at index 8. */
function fullData(tag: number): string {
  const bytes = new Uint8Array(16);
  bytes.set(SIGNATURE);
  bytes[8] = tag;
  return 'data:image/png;base64,' + btoa(String.fromCharCode(...bytes));
}
const tex = (name: string, n: number): MapTexture => ({ name, data: pngData(n) });

const LABELS: Record<TextureArea, { group: string; importButton: string; removeButton: string; input: string }> = {
  land: {
    group: 'Land texture',
    importButton: 'Import land texture…',
    removeButton: 'Remove land texture',
    input: '#texture-file-land',
  },
  sea: {
    group: 'Sea and water texture',
    importButton: 'Import sea and water texture…',
    removeButton: 'Remove sea and water texture',
    input: '#texture-file-sea',
  },
};
const AREAS: TextureArea[] = ['land', 'sea'];

describe('Toolbar Textures section (Toolbar mounted alone)', () => {
  let fixture: ComponentFixture<Toolbar>;
  let store: EditorStore;
  let choice: TextureChoice;
  let root: HTMLElement;

  beforeEach(async () => {
    const decoder = {
      decode: vi.fn((url: string) => Promise.resolve({ image: { url } as unknown as CanvasImageSource, width: 8, height: 8 })),
    };
    await TestBed.configureTestingModule({
      imports: [Toolbar],
      providers: [
        EditorStore,
        { provide: IconDecoder, useValue: decoder },
        { provide: FileDownload, useValue: { download: vi.fn() } },
        { provide: PngEncoder, useValue: { encode: vi.fn(() => Promise.resolve(new Blob(['png']))) } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(Toolbar);
    store = TestBed.inject(EditorStore);
    choice = store as unknown as TextureChoice;
    root = fixture.nativeElement as HTMLElement;
    await settle(fixture);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const all = <T extends Element = HTMLElement>(selector: string, scope: ParentNode = root): T[] =>
    Array.from(scope.querySelectorAll<T>(selector));
  const text = (el: Element | null | undefined): string => el?.textContent?.trim() ?? '';
  const properties = (): HTMLElement => {
    const found = all('aside.properties[aria-label="Properties"]');
    expect(found.length, 'one Properties panel').toBe(1);
    return found[0];
  };
  const menuBar = (): HTMLElement => {
    const found = all('nav.menu-bar');
    expect(found.length, 'one menu bar').toBe(1);
    return found[0];
  };
  const summaries = (): HTMLElement[] => all('summary', properties()).filter((s) => text(s) === 'Textures');
  const summary = (): HTMLElement => {
    const found = summaries();
    expect(found.length, 'exactly one Textures summary in the Properties panel').toBe(1);
    return found[0];
  };
  const groupOf = (area: TextureArea): HTMLElement | null =>
    all('[role="group"]', properties()).find((g) => g.getAttribute('aria-label') === LABELS[area].group) ?? null;
  const buttonNamed = (name: string): HTMLButtonElement | undefined =>
    all<HTMLButtonElement>('button', properties()).find((b) => text(b) === name);
  const inputOf = (area: TextureArea): HTMLInputElement | null => properties().querySelector<HTMLInputElement>(LABELS[area].input);
  const alerts = (): HTMLElement[] => all('[role="alert"]');
  const controlsShown = (): boolean => AREAS.some((a) => groupOf(a) !== null);

  async function renderDeferred(): Promise<void> {
    fixture.detectChanges();
    for (const block of await fixture.getDeferBlocks()) await block.render(DeferBlockState.Complete);
    await settle(fixture);
  }

  async function useTheme(theme: string): Promise<void> {
    expect(store.setTheme(theme)).toBe(true);
    await settle(fixture);
  }

  /** Opens the section when it is closed. */
  async function open(): Promise<void> {
    if (!controlsShown()) summary().click();
    await renderDeferred();
    expect(controlsShown(), 'the controls render once the section is open').toBe(true);
  }

  async function pick(area: TextureArea, file: TextureFile): Promise<void> {
    const input = inputOf(area);
    expect(input, `the ${area} file input`).not.toBeNull();
    if (!input) return;
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    Object.defineProperty(input, 'value', { configurable: true, get: () => 'C:\\fakepath\\t.png', set: () => undefined });
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await flush();
    await settle(fixture);
  }

  describe('visibility', () => {
    it('shows the Textures summary in Parchment and Monochrome and not in Coloured', async () => {
      for (const theme of ['parchment', 'monochrome']) {
        await useTheme(theme);
        expect(summaries().length, theme).toBe(1);
      }
      await useTheme('coloured');
      expect(summaries().length).toBe(0);
      expect(controlsShown()).toBe(false);
      await useTheme('parchment');
      expect(summaries().length).toBe(1);
    });

    it('shows the summary under every tool, with the controls outside the Symbol palette', async () => {
      await useTheme('parchment');
      for (const tool of ['pan', 'place-symbol', 'draw-path', 'add-label'] as const) {
        store.selectTool(tool);
        await settle(fixture);
        expect(summaries().length, tool).toBe(1);
      }
      store.selectTool('place-symbol');
      await settle(fixture);
      await open();
      const palette = all('[role="radiogroup"][aria-label="Symbol palette"]');
      expect(palette.length).toBe(1);
      for (const area of AREAS) {
        const group = groupOf(area);
        expect(group).not.toBeNull();
        expect(palette[0].contains(group)).toBe(false);
      }
    });

    it('renders no texture control while the section is closed, and renders both areas once it is opened', async () => {
      await useTheme('parchment');
      expect(summaries().length).toBe(1);
      expect(controlsShown()).toBe(false);
      for (const area of AREAS) {
        expect(buttonNamed(LABELS[area].importButton), `closed: ${area} import`).toBeUndefined();
        expect(inputOf(area), `closed: ${area} input`).toBeNull();
      }
      await open();
      for (const area of AREAS) {
        expect(buttonNamed(LABELS[area].importButton), `open: ${area} import`).toBeDefined();
        expect(buttonNamed(LABELS[area].removeButton), `open: ${area} remove`).toBeDefined();
        expect(inputOf(area), `open: ${area} input`).not.toBeNull();
      }
    });

    it('closes again when the summary is pressed a second time', async () => {
      await useTheme('parchment');
      await open();
      summary().click();
      await renderDeferred();
      expect(controlsShown()).toBe(false);
      expect(summaries().length).toBe(1);
    });
  });

  describe('the controls', () => {
    beforeEach(async () => {
      await useTheme('parchment');
      await open();
    });

    it('has per area one import button, one remove button and one hidden single PNG file input, each named after the area', () => {
      for (const area of AREAS) {
        const group = groupOf(area);
        expect(group, area).not.toBeNull();
        if (!group) continue;
        expect(all('button', group).map((b) => text(b)), area).toEqual([LABELS[area].importButton, LABELS[area].removeButton]);
        for (const b of all<HTMLButtonElement>('button', group)) expect(b.type, area).toBe('button');
        const inputs = all<HTMLInputElement>('input', group);
        expect(inputs.length, area).toBe(1);
        expect(inputs[0].type).toBe('file');
        expect(inputs[0].hidden).toBe(true);
        expect(inputs[0].multiple).toBe(false);
        expect(inputs[0].accept).toMatch(/\.png/);
        expect(inputs[0].accept).toMatch(/image\/png/);
        expect(inputs[0]).toBe(inputOf(area));
      }
    });

    it('shows a clear no-texture state per area, with Remove disabled', () => {
      for (const area of AREAS) {
        expect(text(groupOf(area)), area).toContain('No texture');
        expect(buttonNamed(LABELS[area].removeButton)?.disabled, area).toBe(true);
        expect(buttonNamed(LABELS[area].importButton)?.disabled, area).toBe(false);
      }
    });

    it('shows the texture name of an area and enables its Remove, following the store', async () => {
      choice.setTexture(store.project, 'land', tex('Grass', 1));
      await settle(fixture);
      expect(text(groupOf('land'))).toContain('Grass');
      expect(text(groupOf('land'))).not.toContain('No texture');
      expect(buttonNamed(LABELS.land.removeButton)?.disabled).toBe(false);
      expect(text(groupOf('sea'))).toContain('No texture');
      expect(buttonNamed(LABELS.sea.removeButton)?.disabled).toBe(true);
      // New gives a Coloured map, so the section is gone until a paper theme is chosen again.
      store.newProject();
      await settle(fixture);
      await useTheme('parchment');
      await open();
      expect(text(groupOf('land'))).toContain('No texture');
      expect(buttonNamed(LABELS.land.removeButton)?.disabled).toBe(true);
    });

    it('opens the picker of its own area by clicking the hidden input', () => {
      const spies = {
        land: vi.spyOn(inputOf('land') as HTMLInputElement, 'click').mockImplementation(() => undefined),
        sea: vi.spyOn(inputOf('sea') as HTMLInputElement, 'click').mockImplementation(() => undefined),
      };
      for (const area of AREAS) {
        const other = area === 'land' ? 'sea' : 'land';
        spies.land.mockClear();
        spies.sea.mockClear();
        buttonNamed(LABELS[area].importButton)?.click();
        expect(spies[area], area).toHaveBeenCalledTimes(1);
        expect(spies[other], area).not.toHaveBeenCalled();
      }
    });

    it('keeps every control out of the menu bar and out of the Symbol palette, with no checkbox, svg or layer wording', async () => {
      store.selectTool('place-symbol');
      await settle(fixture);
      await open();
      const menuLabels = all('button', menuBar()).map((b) => text(b));
      expect(menuLabels.some((l) => /textur/i.test(l))).toBe(false);
      for (const area of AREAS) {
        const group = groupOf(area) as HTMLElement;
        expect(group).not.toBeNull();
        expect(menuBar().contains(group)).toBe(false);
        expect(menuBar().contains(inputOf(area))).toBe(false);
        expect(all('input[type="checkbox"]', group).length).toBe(0);
        expect(all('svg', group).length).toBe(0);
        const wording = text(group) + ' ' + Array.from(group.querySelectorAll('*')).map((e) => e.getAttributeNames().map((n) => e.getAttribute(n)).join(' ')).join(' ');
        expect(/layer|visib/i.test(wording), area).toBe(false);
      }
      expect(/layer|visib/i.test(text(summary()))).toBe(false);
      expect(all('input[type="file"]', menuBar()).length).toBe(1);
    });
  });

  describe('importing and removing', () => {
    beforeEach(async () => {
      await useTheme('parchment');
      await open();
    });

    it('imports a PNG for an area: the state shows its name, Remove is enabled and no alert is shown', async () => {
      await pick('land', png('Grass.png', 1));
      expect(choice.textures().land?.name).toBe('Grass');
      expect(text(groupOf('land'))).toContain('Grass');
      expect(buttonNamed(LABELS.land.removeButton)?.disabled).toBe(false);
      expect(text(groupOf('sea'))).toContain('No texture');
      expect(alerts()).toEqual([]);
      expect(store.canUndo()).toBe(false);
    });

    it('imports the sea area on its own', async () => {
      await pick('sea', png('Waves.png', 2));
      expect(choice.textures()).toEqual({ sea: { name: 'Waves', data: fullData(2) } });
      expect(text(groupOf('sea'))).toContain('Waves');
      expect(text(groupOf('land'))).toContain('No texture');
    });

    it('removes the texture of an area again, without an undo step, and the state reads No texture', async () => {
      await pick('land', png('Grass.png', 1));
      await pick('sea', png('Waves.png', 2));
      buttonNamed(LABELS.land.removeButton)?.click();
      await settle(fixture);
      expect(choice.textures().land).toBeUndefined();
      expect(choice.textures().sea?.name).toBe('Waves');
      expect(text(groupOf('land'))).toContain('No texture');
      expect(buttonNamed(LABELS.land.removeButton)?.disabled).toBe(true);
      expect(text(groupOf('sea'))).toContain('Waves');
      expect(store.canUndo()).toBe(false);
      expect(store.canRedo()).toBe(false);
      expect(alerts()).toEqual([]);
    });

    it('shows a rejected file in the menu-bar alert and leaves the texture as it was', async () => {
      choice.setTexture(store.project, 'land', tex('Keep', 5));
      await settle(fixture);
      await pick('land', fileOf('bad.png', new Uint8Array(32)));
      const found = alerts();
      expect(found.length).toBe(1);
      expect(menuBar().contains(found[0])).toBe(true);
      expect(text(found[0])).toBe('Could not import texture "bad.png": the file is not a PNG image.');
      expect(choice.textures().land).toEqual(tex('Keep', 5));
      expect(text(groupOf('land'))).toContain('Keep');
    });

    it('clears the alert when a later import succeeds', async () => {
      await pick('land', fileOf('notes.txt', new Uint8Array([1, 2, 3]), 'text/plain'));
      expect(text(alerts()[0])).toBe('Could not import texture "notes.txt": only PNG files can be used as textures.');
      await pick('land', png('Grass.png', 1));
      expect(alerts()).toEqual([]);
    });

    it('keeps the section, its state and the textures when the theme changes to Monochrome', async () => {
      await pick('land', png('Grass.png', 1));
      await useTheme('monochrome');
      await open();
      expect(text(groupOf('land'))).toContain('Grass');
      expect(choice.textures().land?.name).toBe('Grass');
    });
  });
});
