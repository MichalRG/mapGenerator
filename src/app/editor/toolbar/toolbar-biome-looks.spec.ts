import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BiomeCode, TerrainCode } from '../../map/catalog';
import { createMapProject } from '../../map/map-project';
import { serializeProject } from '../../map/project-file';
import { cellColor } from '../../map/raster-renderer';
import { EditorStore } from '../editor-store';
import { IconDecoder } from '../icon-decoder';
import { TextureImages } from '../texture-images';
import { TOOLS } from '../tools';
import { Toolbar } from './toolbar';

const png = {
  name: 'Leaf',
  data: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==',
};
const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe('T2 mounted biome Properties and Open', () => {
  let fixture: ComponentFixture<Toolbar>;
  let store: EditorStore;
  let root: HTMLElement;
  let decode: ReturnType<typeof vi.fn>;
  let rejectDecode: boolean;
  let dimensions: { width: number; height: number };
  let nativeText: string;
  let native: boolean;
  let failingData: string | null;
  beforeEach(async () => {
    rejectDecode = false;
    dimensions = { width: 1, height: 1 };
    nativeText = '';
    native = false;
    failingData = null;
    const NativeBlob = Blob;
    class ReadableBlob extends NativeBlob {
      override arrayBuffer(): Promise<ArrayBuffer> {
        return new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result as ArrayBuffer);
          reader.onerror = () => reject(new Error('test Blob read failed'));
          reader.readAsArrayBuffer(this);
        });
      }
      override async text(): Promise<string> {
        return new TextDecoder().decode(await this.arrayBuffer());
      }
    }
    vi.stubGlobal('Blob', ReadableBlob);
    // DesktopBridge decides availability when it is first injected.
    vi.stubGlobal('mapGeneratorDesktop', undefined);
    decode = vi.fn(async (url: string) => {
      if (rejectDecode || url === failingData)
        throw new Error('forced decode failure');
      return { image: document.createElement('canvas'), ...dimensions };
    });
    await TestBed.configureTestingModule({
      imports: [Toolbar],
      providers: [EditorStore, { provide: IconDecoder, useValue: { decode } }],
    }).compileComponents();
  });
  afterEach(() => {
    fixture?.destroy();
    root?.remove();
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
  async function mount(): Promise<void> {
    if (native) {
      vi.stubGlobal('mapGeneratorDesktop', {
        openProject: vi.fn(async () => ({
          status: 'opened',
          file: 't2-native',
          bytes: new TextEncoder().encode(nativeText).buffer,
        })),
        writeProject: vi.fn(),
        writeExport: vi.fn(),
        releaseFile: vi.fn(),
        onMenuCommand: vi.fn(() => vi.fn()),
        onCloseRequest: vi.fn(() => vi.fn()),
        editText: vi.fn(),
        setDocumentState: vi.fn(),
        ready: vi.fn(),
        requestCloseDecision: vi.fn(async () => 'cancel'),
        completeClose: vi.fn(),
      });
    }
    fixture = TestBed.createComponent(Toolbar);
    store = TestBed.inject(EditorStore);
    store.loadProject(createMapProject({ width: 128, height: 128 }));
    root = fixture.nativeElement as HTMLElement;
    document.body.appendChild(root);
    await settle();
  }
  async function settle(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    await fixture.whenStable();
  }
  async function tool(
    id: Parameters<EditorStore['selectTool']>[0],
  ): Promise<void> {
    store.selectTool(id);
    await settle();
  }
  function panel(): HTMLElement {
    const result = root.querySelector<HTMLElement>('[aria-label="Properties"]');
    expect(result).not.toBeNull();
    return result!;
  }
  function radio(label: RegExp): HTMLInputElement {
    const found = Array.from(
      panel().querySelectorAll<HTMLInputElement>('input[type=radio]'),
    ).find((r) =>
      label.test(
        r.getAttribute('aria-label') ?? r.labels?.[0]?.textContent ?? '',
      ),
    );
    expect(found, `look radio ${label}`).toBeDefined();
    return found!;
  }
  function action(label: RegExp): HTMLButtonElement {
    const result = Array.from(
      panel().querySelectorAll<HTMLButtonElement>('button'),
    ).find((b) =>
      label.test(b.getAttribute('aria-label') ?? b.textContent ?? ''),
    );
    expect(result, `look action ${label}`).toBeDefined();
    return result!;
  }
  function state(): unknown[] {
    return [
      serializeProject(store.project),
      store.documentRevision(),
      store.canUndo(),
      store.canRedo(),
    ];
  }

  it('TX1 biome brushes retain three accessible choices while base terrain brushes hide biome looks and retain brush controls', async () => {
    await mount();
    expect(store.biomeTextures()).toBe(false);
    for (const entry of TOOLS.filter((t) => t.group === 'biome')) {
      await tool(entry.id);
      const builtIn = radio(/^built.in 1$/i),
        manual = radio(/manual colou?r/i);
      expect(builtIn.checked, entry.label).toBe(true);
      expect(manual.checked).toBe(false);
      expect(builtIn.disabled).toBe(false);
      expect(manual.disabled).toBe(false);
      const group = builtIn.closest('fieldset,[role=group],[role=radiogroup]');
      expect(group, 'labelled look choices').not.toBeNull();
      const label =
        group?.getAttribute('aria-label') ??
        group?.querySelector('legend')?.textContent ??
        root.querySelector(`#${group?.getAttribute('aria-labelledby')}`)
          ?.textContent;
      expect(label).toMatch(/look|appearance|texture/i);
      expect(group!.querySelectorAll('input[type=radio]:checked').length).toBe(
        1,
      );
      for (const variant of [2, 3]) {
        const option = radio(new RegExp(`^built.in ${variant}$`, 'i'));
        expect(option.name).toBe(builtIn.name);
        expect(option.disabled).toBe(false);
        option.focus();
        expect(document.activeElement).toBe(option);
        option.click();
        await settle();
        expect(radio(new RegExp(`^built.in ${variant}$`, 'i')).checked).toBe(true);
        expect(group!.querySelectorAll('input[type=radio]:checked').length).toBe(1);
      }
      const randomise = Array.from(panel().querySelectorAll<HTMLInputElement>('input[type=checkbox]'))
        .find((box) => /randomise texture/i.test(box.getAttribute('aria-label') ?? box.labels?.[0]?.textContent ?? ''));
      expect(randomise, 'named Randomise texture checkbox with textures off').toBeDefined();
      expect(randomise!.checked).toBe(false);
      expect(randomise!.disabled).toBe(false);
      randomise!.focus();
      expect(document.activeElement).toBe(randomise);
      randomise!.click();
      await settle();
      expect(randomise!.checked).toBe(true);
      expect(action(/import.*PNG|add.*texture|^\+$/i).disabled).toBe(false);
      manual.focus();
      expect(document.activeElement).toBe(manual);
      manual.click();
      await settle();
      expect(radio(/manual colou?r/i).checked).toBe(true);
      expect(panel().querySelector('input[type=color]')).not.toBeNull();
      expect(Array.from(panel().querySelectorAll<HTMLInputElement>('input[type=checkbox]'))
        .some((box) => /randomise texture/i.test(box.getAttribute('aria-label') ?? box.labels?.[0]?.textContent ?? ''))).toBe(false);
      radio(/^built.in 3$/i).click();
      await settle();
      expect(radio(/^built.in 3$/i).checked).toBe(true);
      expect(Array.from(panel().querySelectorAll<HTMLInputElement>('input[type=checkbox]'))
        .find((box) => /randomise texture/i.test(box.getAttribute('aria-label') ?? box.labels?.[0]?.textContent ?? ''))?.checked).toBe(true);
    }
    await tool('land');
    expect(panel().querySelector('#brush-size')).not.toBeNull();
    expect(Array.from(panel().querySelectorAll<HTMLInputElement>('input[type=radio]'))
      .filter((r) => /built.in|manual|PNG/i.test(r.getAttribute('aria-label') ?? ''))).toEqual([]);
    expect(Array.from(panel().querySelectorAll<HTMLInputElement>('input[type=radio]'))
      .some((r) => /manual|PNG/i.test(r.getAttribute('aria-label') ?? ''))).toBe(false);
    expect(panel().querySelector('[aria-label="Randomise texture"]')).toBeNull();
    expect(Array.from(panel().querySelectorAll('button'))
      .some((b) => /PNG|import|remove/i.test(b.getAttribute('aria-label') ?? b.textContent ?? ''))).toBe(false);
    const reference = new EditorStore();
    reference.loadProject(createMapProject({ width: 128, height: 128 }));
    reference.selectTool('land');
    for (const target of [store, reference]) {
      target.setBrushRadius(target.project.cellSize * 2);
      target.beginStroke({ x: 66, y: 66 });
      target.endStroke();
    }
    expect(store.project.terrain).toEqual(reference.project.terrain);
    expect(store.project.biome).toEqual(reference.project.biome);
    for (const id of [
      'water',
      'sea',
      'pan',
      'place-symbol',
      'draw-path',
      'add-label',
    ] as const) {
      await tool(id);
      expect(
        root
          .querySelector('[aria-label="Tools"] [aria-pressed=true]')
          ?.textContent?.trim(),
      ).toBe(store.activeTool().label);
      if (id === 'water' || id === 'sea')
        expect(panel().querySelector('#brush-size')).not.toBeNull();
      expect(
        Array.from(
          panel().querySelectorAll<HTMLInputElement>('input[type=radio]'),
        ).filter((r) =>
          /built.in|manual colou?r/i.test(r.getAttribute('aria-label') ?? ''),
        ),
      ).toEqual([]);
      expect(panel().querySelector('[aria-label="Randomise texture"]')).toBeNull();
    }
  });

  it('T2 the picker captures Forest before a brush change and cancellation changes nothing', async () => {
    await mount();
    await tool('forest');
    let picked: HTMLInputElement | undefined;
    const nativeClick = HTMLInputElement.prototype.click;
    vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (
      this: HTMLInputElement,
    ) {
      if (this.type === 'file') picked = this;
      else nativeClick.call(this);
    });
    action(/import.*PNG|add.*texture|^\+$/i).click();
    expect(picked, 'PNG picker opened').toBeDefined();
    const input = picked!;
    const before = state();
    Object.defineProperty(input, 'files', { configurable: true, value: [] });
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await settle();
    expect(state()).toEqual(before);
    action(/import.*PNG|add.*texture|^\+$/i).click();
    const bytes = Uint8Array.from(atob(png.data.split(',')[1]), (c) =>
      c.charCodeAt(0),
    );
    const file = new File([bytes], 'Picked Forest.png', { type: 'image/png' });
    Object.defineProperty(file, 'arrayBuffer', {
      value: async () => bytes.buffer,
    });
    await tool('sand');
    Object.defineProperty(input, 'files', {
      configurable: true,
      value: [file],
    });
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await vi.waitFor(() => {
      const looks = Reflect.get(store.project.settings, 'biomeLooks');
      expect(looks?.[BiomeCode.Forest]?.png?.name).toBe('Picked Forest');
    });
    expect(
      Reflect.get(store.project.settings, 'biomeLooks')?.[BiomeCode.Sand],
    ).toBeUndefined();
    expect(input.value).toBe('');
    await tool('forest');
    expect(radio(/Picked Forest|imported/i).checked).toBe(true);
    expect(action(/remove/i).disabled).toBe(false);
    radio(/built.in/i).click();
    await settle();
    expect(radio(/Picked Forest|imported/i).checked).toBe(false);
    radio(/manual colou?r/i).click();
    await settle();
    expect(radio(/Picked Forest|imported/i).checked).toBe(false);
    action(/remove/i).click();
    await settle();
    expect(radio(/manual colou?r/i).checked).toBe(true);
    expect(
      Array.from(
        panel().querySelectorAll<HTMLInputElement>('input[type=radio]'),
      ).filter((r) =>
        /Picked Forest|imported/i.test(
          r.getAttribute('aria-label') ?? r.labels?.[0]?.textContent ?? '',
        ),
      ),
    ).toEqual([]);
    store.undo();
    await settle();
    radio(/Picked Forest|imported/i).click();
    await settle();
    action(/remove/i).click();
    await settle();
    expect(radio(/built.in/i).checked).toBe(true);
    store.undo();
    await settle();
    expect(radio(/Picked Forest|imported/i).checked).toBe(true);
    const prior = state();
    action(/import.*PNG|add.*texture|^\+$/i).click();
    Object.defineProperty(picked!, 'files', {
      configurable: true,
      value: [new File(['not a PNG'], 'bad.svg', { type: 'image/svg+xml' })],
    });
    picked!.dispatchEvent(new Event('change', { bubbles: true }));
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(root.querySelector('[role=alert]')?.textContent).toMatch(
        /Could not import texture.*only PNG/i,
      );
    });
    expect(state()).toEqual(prior);
  });

  it('T2 swatches follow the published biome snapshot and colour changes commit once rather than on preview', async () => {
    await mount();
    await tool('forest');
    radio(/manual colou?r/i).click();
    await settle();
    const input = panel().querySelector<HTMLInputElement>('input[type=color]');
    expect(input).not.toBeNull();
    const before = state();
    input!.value = '#123456';
    input!.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();
    expect(state()).toEqual(before);
    input!.dispatchEvent(new Event('change', { bubbles: true }));
    await settle();
    const look = Reflect.get(store.project.settings, 'biomeLooks')?.[
      BiomeCode.Forest
    ];
    expect(look?.mode).toBe('manual');
    if (!look || look.mode !== 'manual')
      throw new Error('Expected the committed Forest Manual colour look');
    expect(look.color).toBe('#123456');
    store.undo();
    await settle();
    expect(
      panel().querySelector<HTMLInputElement>('input[type=color]')?.value,
    ).not.toBe('#123456');
    store.redo();
    await settle();
    expect(
      panel().querySelector<HTMLInputElement>('input[type=color]')?.value,
    ).toBe('#123456');
    await tool('sand');
    expect(radio(/built.in/i).checked).toBe(true);
    await tool('forest');
    expect(radio(/manual colou?r/i).checked).toBe(true);
    expect(
      panel().querySelector<HTMLInputElement>('input[type=color]')?.value,
    ).toBe('#123456');
  });

  it('uses the picked colour for painting after leaving a picker that only emitted input', async () => {
    await mount();
    const project = createMapProject({ width: 128, height: 128 });
    project.terrain.fill(TerrainCode.Land);
    project.biome.fill(BiomeCode.Grass);
    store.loadProject(project);
    await tool('forest');
    radio(/manual colou?r/i).click();
    await settle();
    const input = panel().querySelector<HTMLInputElement>('#biome-manual-color')!;
    input.focus();
    input.value = '#a64c27';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.blur();
    store.beginStroke({ x: 34, y: 34 });
    store.endStroke();

    const cell = 8 * project.columns + 8;
    expect(project.biome[cell]).toBe(BiomeCode.Forest);
    expect(cellColor(project.terrain[cell], project.biome[cell], 'coloured', project)).toEqual([166, 76, 39]);
    store.undo();
    expect(project.biome[cell]).toBe(BiomeCode.Grass);
    store.undo();
    expect(store.biomeLooks()[BiomeCode.Forest]).toMatchObject({ mode: 'manual' });
    expect(cellColor(TerrainCode.Land, BiomeCode.Forest, 'coloured', project)).not.toEqual([166, 76, 39]);
  });

  it('changes and resets a texture colour without switching the selected texture', async () => {
    await mount();
    await tool('forest');
    radio(/built-in 2/i).click();
    await settle();
    const picker = panel().querySelector<HTMLInputElement>('#biome-texture-color')!;
    picker.value = '#a64c27';
    picker.dispatchEvent(new Event('change', { bubbles: true }));
    await settle();
    expect(store.biomeLooks()[BiomeCode.Forest]).toMatchObject({
      mode: 'built-in', builtInVariant: 2, textureColor: '#a64c27',
    });
    expect(radio(/built-in 2/i).checked).toBe(true);
    panel().querySelector<HTMLButtonElement>('[aria-label="Reset texture colour"]')!.click();
    await settle();
    expect(store.biomeLooks()[BiomeCode.Forest]?.textureColor).toBeUndefined();
    store.undo();
    expect(store.biomeLooks()[BiomeCode.Forest]?.textureColor).toBe('#a64c27');
  });

  it('T2 browser and native Open decode inactive PNGs before replacement and preserve current history and shared images on failure', async () => {
    for (const useNative of [false, true]) {
      if (useNative) {
        fixture.destroy();
        root.remove();
        TestBed.resetTestingModule();
        await TestBed.configureTestingModule({
          imports: [Toolbar],
          providers: [
            EditorStore,
            { provide: IconDecoder, useValue: { decode } },
          ],
        }).compileComponents();
      }
      native = useNative;
      const source = createMapProject({ width: 128, height: 128 });
      const file = JSON.parse(serializeProject(source));
      file.settings.biomeLooks = {
        [BiomeCode.Forest]: { mode: 'built-in', png },
      };
      nativeText = JSON.stringify(file);
      await mount();
      const project = store.project;
      Object.assign(project.settings, {
        biomeLooks: { [BiomeCode.Forest]: { mode: 'built-in', png } },
      });
      store.selectTool('place-symbol');
      store.placeSymbol({ x: 20, y: 20 });
      const before = state();
      const images = TestBed.inject(TextureImages);
      const originalImage = await images.decode(png);
      for (const failure of ['decode', 'dimensions'] as const) {
        images.retain({});
        rejectDecode = failure === 'decode';
        dimensions = { width: 1025, height: 1 };
        decode.mockClear();
        if (native) fixture.componentInstance.openPicker();
        else await fixture.componentInstance.openFile(new Blob([nativeText]));
        await vi.waitFor(() => {
          fixture.detectChanges();
          expect(root.querySelector('[role=alert]')?.textContent).toMatch(
            failure === 'decode'
              ? /biomeLooks.*could not be decoded/i
              : /biomeLooks.*1 to 1024/i,
          );
        });
        expect(decode).toHaveBeenCalledWith(png.data);
        expect(store.project).toBe(project);
        expect(state()).toEqual(before);
      }
      rejectDecode = false;
      dimensions = { width: 1, height: 1 };
      images.retain({});
      const shared = await images.decode(png);
      // Rejection cleanup must not evict an asset referenced by the current biome.
      const second = {
        ...file,
        settings: {
          ...file.settings,
          biomeLooks: {
            [BiomeCode.Forest]: { mode: 'built-in', png },
            [BiomeCode.Sand]: {
              mode: 'built-in',
              png: {
                ...png,
                data: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAYAAACddGYaAAAAEUlEQVR4nGOIkrvUAMMMyBwAiDQKvdr5HGoAAAAASUVORK5CYII=',
              },
            },
          },
        },
      };
      failingData = second.settings.biomeLooks[BiomeCode.Sand].png.data;
      nativeText = JSON.stringify(second);
      const calls = decode.mock.calls.filter(
        ([url]) => url === png.data,
      ).length;
      if (native) fixture.componentInstance.openPicker();
      else await fixture.componentInstance.openFile(new Blob([nativeText]));
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(root.querySelector('[role=alert]')?.textContent).toMatch(
          /biomeLooks.*could not be decoded/i,
        );
      });
      await tick();
      expect(await images.decode(png)).toBe(shared);
      expect(decode.mock.calls.filter(([url]) => url === png.data).length).toBe(
        calls,
      );
      expect(store.project).toBe(project);
      expect(state()).toEqual(before);
      expect(originalImage).toBeDefined();
      failingData = null;
    }
  });
});
