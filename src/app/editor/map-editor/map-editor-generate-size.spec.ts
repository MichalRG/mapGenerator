import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { BiomeCode, TerrainCode } from '../../map/catalog';
import { fitView } from '../../map/coordinates';
import { MAP_GENERATOR_VERSION } from '../../map/generation-provenance';
import { createMapProject, DEFAULT_MAP_HEIGHT, DEFAULT_MAP_WIDTH, type MapProject } from '../../map/map-project';
import { parseProjectFile, serializeProject } from '../../map/project-file';
import { rasterDisplay } from '../../map/raster-display';
import { cellColor } from '../../map/raster-renderer';
import type { DesktopApi } from '../desktop-bridge';
import { EditorStore } from '../editor-store';
import type { GenerationClientRequest } from '../generation-client';
import { PngEncoder } from '../png-export';
import { SvgEncoder } from '../svg-encoder';
import { Toolbar } from '../toolbar/toolbar';
import { MapEditor } from './map-editor';

interface Z1PendingGeneration {
  request: GenerationClientRequest;
  resolve(value: unknown): void;
  reject(error: unknown): void;
}

function generated(size: { width: number; height: number }, decorate = true) {
  const project = createMapProject(size);
  project.terrain.fill(TerrainCode.Land);
  project.biome.fill(BiomeCode.Forest);
  return {
    columns: project.columns, rows: project.rows, terrain: project.terrain, biome: project.biome,
    symbols: decorate ? [{ kind: 'conifer', x: size.width - 1, y: size.height - 1, scale: 1 }] : [],
  };
}

function readableFile(text: string): Blob {
  const file = new Blob([text]);
  Object.defineProperty(file, 'text', { value: () => Promise.resolve(text) });
  return file;
}

describe('Z1 Generate map size acceptance', () => {
  let fixture: ComponentFixture<MapEditor>;
  let store: EditorStore;
  let toolbar: Toolbar;
  let root: HTMLElement;
  let calls: Z1PendingGeneration[];
  let api: ReturnType<typeof makeApi>;

  function makeApi() {
    return {
      openProject: vi.fn<() => Promise<unknown>>(async () => ({ status: 'cancelled' })),
      writeProject: vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({ status: 'saved', file: 'source-file' })),
      writeExport: vi.fn(async () => ({ status: 'saved' })),
      releaseFile: vi.fn(),
      onMenuCommand: vi.fn(() => () => undefined), onCloseRequest: vi.fn(() => () => undefined),
      editText: vi.fn(), setDocumentState: vi.fn(), ready: vi.fn(),
      requestCloseDecision: vi.fn(async () => 'cancel'), completeClose: vi.fn(),
    };
  }

  async function settle(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    await fixture.whenStable();
  }

  async function until(predicate: () => boolean): Promise<void> {
    for (let i = 0; i < 80; i++) {
      await settle();
      if (predicate()) return;
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
    throw new Error('Z1 expected generation state did not arrive');
  }

  function name(element: HTMLElement): string {
    const ids = element.getAttribute('aria-labelledby')?.split(/\s+/);
    if (ids) return ids.map((id) => document.getElementById(id)?.textContent ?? '').join(' ').trim();
    return element.getAttribute('aria-label') ??
      (element instanceof HTMLInputElement || element instanceof HTMLSelectElement
        ? Array.from(element.labels ?? []).map((label) => label.textContent).join(' ').trim()
        : element.textContent?.trim() ?? '');
  }

  function dialog(): HTMLElement {
    const element = root.querySelector<HTMLElement>('[role="dialog"]');
    expect(element, 'Generate must display a named dialog').not.toBeNull();
    expect(name(element!)).toMatch(/Generate.*map/i);
    return element!;
  }

  function button(label: RegExp): HTMLButtonElement {
    const matches = Array.from(dialog().querySelectorAll<HTMLButtonElement>('button'))
      .filter((control) => label.test(name(control)) && !control.disabled);
    expect(matches.length, `enabled ${label} action`).toBe(1);
    return matches[0];
  }

  function field(label: RegExp): HTMLInputElement {
    const matches = Array.from(dialog().querySelectorAll<HTMLInputElement>('input'))
      .filter((input) => label.test(name(input)));
    expect(matches.length, `accessible ${label} field`).toBe(1);
    return matches[0];
  }

  function setSize(size: { width: number; height: number }): void {
    for (const dimension of ['width', 'height'] as const) {
      const input = field(new RegExp(`\\b${dimension}\\b`, 'i'));
      input.focus();
      input.value = String(size[dimension]);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }

  async function open(): Promise<void> {
    store.openGenerateDialog();
    await settle();
    dialog();
  }

  async function close(): Promise<void> {
    button(/^Close$/i).click();
    await settle();
  }

  async function submit(): Promise<void> {
    button(/^Generate$/i).click();
    await settle();
  }

  async function confirm(): Promise<void> {
    button(/^(?:Discard|Replace)\b/i).click();
    await settle();
  }

  async function saveSource(): Promise<void> {
    expect(await toolbar.saveDesktop()).toBe('saved');
    expect(store.documentDirty()).toBe(false);
    api.writeProject.mockClear();
    api.releaseFile.mockClear();
  }

  function snapshot() {
    return {
      project: store.project, text: serializeProject(store.project), dirty: store.documentDirty(),
      revision: store.documentRevision(), undo: store.canUndo(), redo: store.canRedo(), view: { ...store.view() },
    };
  }

  function unchanged(before: ReturnType<typeof snapshot>): void {
    expect(store.project).toBe(before.project);
    expect(serializeProject(store.project)).toBe(before.text);
    expect(store.documentDirty()).toBe(before.dirty);
    expect(store.documentRevision()).toBe(before.revision);
    expect(store.canUndo()).toBe(before.undo);
    expect(store.canRedo()).toBe(before.redo);
    expect(store.view()).toEqual(before.view);
  }

  beforeEach(async () => {
    calls = [];
    api = makeApi();
    const OriginalBlob = Blob;
    class Z1GenerateBlob extends OriginalBlob {
      override arrayBuffer(): Promise<ArrayBuffer> {
        return new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result as ArrayBuffer);
          reader.onerror = () => reject(new Error('Z1 Blob read failed'));
          reader.readAsArrayBuffer(this);
        });
      }
    }
    vi.stubGlobal('Blob', Z1GenerateBlob);
    vi.stubGlobal('mapGeneratorDesktop', api as unknown as DesktopApi);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null);
    await TestBed.configureTestingModule({ imports: [MapEditor] }).compileComponents();
    fixture = TestBed.createComponent(MapEditor);
    await settle();
    root = fixture.nativeElement as HTMLElement;
    store = fixture.componentInstance.store;
    toolbar = fixture.debugElement.query(By.directive(Toolbar)).componentInstance as Toolbar;
    store.setViewportSize(800, 600);
    store.setGenerationClient({
      generate: (request) => new Promise((resolve, reject) => { calls.push({ request, resolve, reject }); }),
      dispose: vi.fn(),
    });
  });

  afterEach(() => {
    fixture.destroy();
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('Z1 Generate reopens at the exact active dimensions including a file-opened custom rectangle', async () => {
    for (const size of [
      { width: DEFAULT_MAP_WIDTH, height: DEFAULT_MAP_HEIGHT },
      { width: 1001, height: 603 },
    ]) {
      if (size.width !== DEFAULT_MAP_WIDTH) await toolbar.openFile(readableFile(serializeProject(createMapProject(size))));
      for (let opening = 0; opening < 2; opening++) {
        await open();
        expect(field(/\bwidth\b/i).value).toBe(String(size.width));
        expect(field(/\bheight\b/i).value).toBe(String(size.height));
        setSize({ width: 701, height: 503 });
        await close();
        expect({ width: store.project.width, height: store.project.height }).toEqual(size);
      }
    }
    expect(calls).toHaveLength(0);
  });

  it('Z1 exact-size Generate preserves locks Keep behavior one undo step settings and save target', async () => {
    for (const keep of [true, false]) {
      const size = { width: 64, height: 48 };
      store.loadProject(createMapProject(size));
      store.setTheme('parchment');
      store.selectTool('place-symbol');
      store.placeSymbol({ x: 20, y: 20 });
      store.markDocumentSaved(store.documentRevision());
      await saveSource();
      store.setGenerationKeepExisting(keep);
      store.setGenerationDecorate(false);
      store.setLayerLocked('land', true);
      await open();
      setSize(size);
      const count = calls.length;
      await submit();
      expect(calls).toHaveLength(count);
      expect(store.generationMessage()).toMatch(/lock/i);
      store.setLayerLocked('land', false);
      const before = snapshot();
      const settings = structuredClone(store.project.settings);
      await submit();
      if (!keep) {
        expect(calls).toHaveLength(count);
        await confirm();
      }
      const call = calls.at(-1)!;
      expect(call.request).toMatchObject(size);
      call.resolve(generated(size, false));
      await until(() => !store.generating());
      expect(store.project).toBe(before.project);
      expect(store.project.settings).toEqual({
        ...settings, generation: { generatorVersion: MAP_GENERATOR_VERSION, options: call.request.options },
      });
      expect(store.project.symbols.length).toBe(keep ? 1 : 0);
      expect(store.canUndo()).toBe(true);
      store.undo();
      expect(serializeProject(store.project)).toBe(before.text);
      store.redo();
      expect(store.project.terrain[0]).toBe(TerrainCode.Land);
      await close();
      expect(await toolbar.saveDesktop()).toBe('saved');
      expect(api.writeProject.mock.calls.at(-1)?.[2]).toBe('source-file');
    }
  });

  it('Z1 changed-size Generate explains replacement and asks dirty sources even after accepted generation', async () => {
    for (const keep of [true, false]) {
      store.loadProject(createMapProject({ width: 64, height: 48 }));
      store.setGenerationKeepExisting(keep);
      store.setGenerationDecorate(false);
      await open();
      await submit();
      calls.at(-1)!.resolve(generated({ width: 64, height: 48 }, false));
      await until(() => !store.generating());
      expect(store.documentDirty()).toBe(true);
      const source = snapshot();
      const count = calls.length;
      for (const target of [{ width: 65, height: 48 }, { width: 64, height: 49 }]) {
        setSize(target);
        await settle();
        const text = dialog().textContent ?? '';
        expect(text).toMatch(/(?:new|fresh)\s+(?:map|document)/i);
        expect(text).toMatch(/(?:settings|nothing.*carr)/i);
        expect(text).toMatch(/(?:not|no|default|discard|won.t)/i);
        await submit();
        expect(calls).toHaveLength(count);
        button(/^(?:Discard|Replace)\b/i);
        button(/^Back$/i).click();
        await settle();
        unchanged(source);
      }
      await submit();
      expect(calls).toHaveLength(count);
      await close();
      unchanged(source);
      expect(store.generationKeepExisting()).toBe(keep);
    }
  });

  it('Z1 changed-size Generate ignores source locks and commits only a successful fresh document after Close', async () => {
    store.loadProject(createMapProject({ width: 64, height: 48 }));
    store.setMapTitle('Source realm');
    store.setTheme('parchment');
    store.setBorderFrame(true);
    store.selectTool('place-symbol');
    store.placeSymbol({ x: 20, y: 20 });
    store.placeSymbol({ x: 40, y: 30 });
    store.undo();
    for (const layer of ['land', 'water', 'symbols', 'paths', 'labels', 'regions'] as const) {
      store.setLayerLocked(layer, true);
    }
    await saveSource();
    store.setMapDescription('Unsaved source description');
    store.setGenerationKeepExisting(true);
    store.setGenerationStyle('islands');
    store.setGenerationLandAmount(0.6);
    store.setGenerationDecorate(true);
    const source = snapshot();
    const size = { width: 101, height: 67 };
    await open();
    setSize(size);
    const seed = field(/^Seed$/i);
    seed.value = '17';
    seed.dispatchEvent(new Event('input', { bubbles: true }));
    await submit();
    expect(calls).toHaveLength(0);
    await confirm();
    expect(calls.at(-1)!.request).toEqual({
      options: { seed: 17, style: 'islands', landAmount: 0.6, decorate: true, mountainStyle: 'blended', terrainRelief: true, mirrorDecorations: true, generator: 'world', mountains: 'normal', mountainPasses: 'some', coastline: 'mixed', cliffs: 'some', wilds: 'light', seaCreatures: true, resources: 'some', crests: 'cities' }, ...size,
    });
    expect(store.generating()).toBe(true);
    unchanged(source);
    await close();
    expect(store.generating()).toBe(true);
    unchanged(source);
    const result = generated(size);
    calls.at(-1)!.resolve(result);
    await until(() => !store.generating());
    expect(store.project).not.toBe(source.project);
    expect({ width: store.project.width, height: store.project.height }).toEqual(size);
    expect(store.project.settings).toEqual({
      ...createMapProject(size).settings,
      generation: { generatorVersion: MAP_GENERATOR_VERSION, options: calls.at(-1)!.request.options },
    });
    expect(Array.from(store.project.terrain)).toEqual(Array.from(result.terrain));
    expect(Array.from(store.project.biome)).toEqual(Array.from(result.biome));
    expect(store.project.symbols).toEqual(result.symbols);
    expect(store.project.paths).toEqual([]);
    expect(store.project.labels).toEqual([]);
    expect(store.project.regions).toEqual([]);
    expect(store.canUndo()).toBe(false);
    expect(store.canRedo()).toBe(false);
    expect(store.documentDirty()).toBe(true);
    expect(store.view()).toEqual(fitView(size.width, size.height, 800, 600));
    expect(await toolbar.saveDesktop()).toBe('saved');
    expect(api.writeProject.mock.calls.at(-1)?.[2]).toBeUndefined();
  });

  it('Z1 changed-size failure keeps the original desktop destination and dirty checkpoint', async () => {
    store.loadProject(createMapProject({ width: 64, height: 48 }));
    store.selectTool('place-symbol');
    store.placeSymbol({ x: 20, y: 20 });
    await saveSource();
    for (const failure of ['worker', 'source-grid'] as const) {
      store.setMapDescription(failure);
      const before = snapshot();
      await open();
      setSize({ width: 101, height: 67 });
      await submit();
      await confirm();
      const call = calls.at(-1)!;
      expect(call.request).toMatchObject({ width: 101, height: 67 });
      if (failure === 'worker') call.reject(new Error('generation failed'));
      else call.resolve(generated({ width: before.project.width, height: before.project.height }));
      await until(() => !store.generating());
      expect(dialog().querySelector('[role="status"]')?.textContent).toMatch(/not generated|error|fail/i);
      unchanged(before);
      await close();
      expect(api.releaseFile).not.toHaveBeenCalled();
      expect(await toolbar.saveDesktop()).toBe('saved');
      expect(api.writeProject.mock.calls.at(-1)?.[2]).toBe('source-file');
    }
  });

  it('Z1 an obsolete changed-size discard confirmation cannot dispatch against newer source edits', async () => {
    store.loadProject(createMapProject({ width: 64, height: 48 }));
    store.setMapTitle('Dirty source');
    await open();
    setSize({ width: 101, height: 67 });
    await submit();
    const discard = button(/^(?:Discard|Replace)\b/i);
    store.setMapDescription('Edited after the confirmation appeared');
    const before = snapshot();
    discard.click();
    await settle();
    expect(calls).toHaveLength(0);
    unchanged(before);
  });

  it('Z1 generated custom rectangles survive Save and Open with exact dimensions and content', async () => {
    store.loadProject(createMapProject({ width: 64, height: 48 }));
    const size = { width: 1001, height: 603 };
    store.setGenerationDecorate(false);
    await open();
    setSize(size);
    await submit();
    expect(calls.at(-1)!.request).toMatchObject(size);
    const result = generated(size, false);
    result.terrain[result.terrain.length - 1] = TerrainCode.Water;
    result.biome[result.biome.length - 1] = BiomeCode.None;
    calls.at(-1)!.resolve(result);
    await until(() => !store.generating());
    await close();
    const expected = serializeProject(store.project);
    expect(await toolbar.saveDesktop()).toBe('saved');
    const bytes = api.writeProject.mock.calls.at(-1)![0] as ArrayBuffer;
    const saved = new TextDecoder().decode(bytes);
    const parsed = parseProjectFile(saved);
    expect(parsed.ok).toBe(true);
    store.loadProject(createMapProject({ width: 32, height: 32 }));
    await toolbar.openFile(readableFile(saved));
    expect(serializeProject(store.project)).toBe(expected);
    expect({ width: store.project.width, height: store.project.height }).toEqual(size);
  });

  it('Z1 custom rectangle raster display PNG and SVG preserve exact bounds and edge content', async () => {
    const size = { width: 1001, height: 603 };
    const project = createMapProject(size);
    project.terrain.fill(TerrainCode.Land);
    project.biome.fill(BiomeCode.Forest);
    project.terrain[project.terrain.length - 1] = TerrainCode.Water;
    project.biome[project.biome.length - 1] = BiomeCode.None;
    store.loadProject(project);
    const display = rasterDisplay(store.project);
    expect(display.clip).toEqual({ x: 0, y: 0, ...size });
    expect(display.cropped).toBe(true);

    interface Z1Pixels { data: Uint8ClampedArray; width: number; height: number }
    const pixels = new Map<HTMLCanvasElement, Z1Pixels>();
    const outputSizes: Array<{ width: number; height: number }> = [];
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
      const canvas = this;
      return new Proxy({} as Record<string, unknown>, {
        get(_target, key) {
          if (key === 'createImageData') return (width: number, height: number): Z1Pixels =>
            ({ data: new Uint8ClampedArray(width * height * 4), width, height });
          if (key === 'putImageData') return (image: Z1Pixels) => { pixels.set(canvas, image); };
          if (key === 'measureText') return () => ({ width: 0 });
          return () => undefined;
        },
      });
    } as unknown as HTMLCanvasElement['getContext']);
    const png = new Blob(['recorded PNG'], { type: 'image/png' });
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (this: HTMLCanvasElement, callback) {
      outputSizes.push({ width: this.width, height: this.height });
      callback(png);
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(function (this: HTMLCanvasElement) {
      return 'data:image/png;base64,' + btoa(`${this.width}x${this.height}`);
    });
    expect(await TestBed.inject(PngEncoder).encode(store.project)).toBe(png);
    expect(outputSizes).toEqual([size]);
    const svgBlob = await TestBed.inject(SvgEncoder).encode(store.project);
    const svgText = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('Z1 SVG read failed'));
      reader.readAsText(svgBlob);
    });
    const svg = new DOMParser().parseFromString(svgText, 'image/svg+xml').documentElement;
    expect(Number(svg.getAttribute('width'))).toBe(size.width);
    expect(Number(svg.getAttribute('height'))).toBe(size.height);
    expect(svg.getAttribute('viewBox')?.trim().split(/\s+/).map(Number)).toEqual([0, 0, size.width, size.height]);
    const rasterImages = Array.from(pixels.values()).filter((image) => image.width === size.width && image.height === size.height);
    expect(rasterImages.length).toBeGreaterThanOrEqual(2);
    for (const image of rasterImages) {
      for (const [x, y] of [[0, 0], [size.width - 1, size.height - 1]]) {
        const project: MapProject = store.project;
        const cell = Math.floor(y / project.cellSize) * project.columns + Math.floor(x / project.cellSize);
        const offset = (y * size.width + x) * 4;
        expect(Array.from(image.data.slice(offset, offset + 4)))
          .toEqual([...cellColor(project.terrain[cell], project.biome[cell]), 255]);
      }
    }
  });
});
