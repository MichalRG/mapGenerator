import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { createMapProject, type MapProject } from '../../map/map-project';
import { TerrainCode, BiomeCode } from '../../map/catalog';
import { itemNotes } from '../../map/place-notes';
import { drawSymbols, type SymbolContext } from '../../map/symbol-render';
import { drawLabels, type LabelContext } from '../../map/label-render';
import { EditorStore, type MapDetailsChoice } from '../editor-store';
import { MapCanvas } from '../map-canvas/map-canvas';
import { PngEncoder } from '../png-export';
import { SvgEncoder } from '../svg-encoder';
import { TileEncoder } from '../tile-encoder';
import { MapEditor } from './map-editor';

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
}

interface MetadataCanvasHandlers {
  onPointerDown(event: unknown): void;
  onPointerMove(event: unknown): void;
  onPointerEnd(event: unknown): void;
}

function pointer(x: number, y: number): object {
  return { button: 0, clientX: x, clientY: y, pointerId: 1, preventDefault: () => undefined };
}

describe('M1 modal editor input', () => {
  let fixture: ComponentFixture<MapEditor>;
  let store: EditorStore;
  let details: MapDetailsChoice;
  let canvas: MetadataCanvasHandlers;

  beforeEach(async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null);
    await TestBed.configureTestingModule({ imports: [MapEditor] }).compileComponents();
    fixture = TestBed.createComponent(MapEditor);
    await settle(fixture);
    store = fixture.debugElement.injector.get(EditorStore);
    details = store as unknown as MapDetailsChoice;
    canvas = fixture.debugElement.query(By.directive(MapCanvas)).componentInstance as MetadataCanvasHandlers;
  });

  afterEach(() => vi.restoreAllMocks());

  it('M1 modal ignores canvas presses moves and editor history and delete shortcuts', async () => {
    store.project.symbols.push({ kind: 'castle', x: 100, y: 100, scale: 1 });
    store.selectTool('select-symbol');
    store.selectSymbolAt({ x: 100, y: 100 });
    store.endSymbolDrag();
    details.setMapTitle('Journey');
    details.openMapDetails();
    await settle(fixture);
    expect(store.modalDialogOpen()).toBe(true);
    const original = store.project.symbols[0];
    for (const init of [
      { key: 'z', ctrlKey: true }, { key: 'z', metaKey: true },
      { key: 'y', ctrlKey: true }, { key: 'Z', ctrlKey: true, shiftKey: true },
      { key: 'Delete' }, { key: 'Backspace' }, { key: 'Enter' },
    ]) {
      document.body.dispatchEvent(new KeyboardEvent('keydown', { ...init, bubbles: true, cancelable: true }));
    }
    canvas.onPointerDown(pointer(100, 100));
    canvas.onPointerMove(pointer(300, 300));
    canvas.onPointerEnd(pointer(300, 300));
    expect(store.project.symbols).toEqual([original]);
    expect(original.x).toBe(100);
    expect(details.mapTitle()).toBe('Journey');
    expect(store.canUndo()).toBe(true);
    expect(store.canRedo()).toBe(false);
    details.closeMapDetails();
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }));
    expect(details.mapTitle()).toBe('Untitled map');
  });

  it('M1 modal stops an already-active canvas pan until a new press after closing', async () => {
    store.selectTool('pan');
    canvas.onPointerDown(pointer(100, 100));
    canvas.onPointerMove(pointer(120, 110));
    const before = { ...store.view() };
    details.openMapDetails();
    await settle(fixture);
    expect(store.modalDialogOpen()).toBe(true);
    canvas.onPointerMove(pointer(200, 180));
    expect(store.view()).toEqual(before);
    details.closeMapDetails();
    canvas.onPointerMove(pointer(240, 220));
    expect(store.view()).toEqual(before);
    canvas.onPointerEnd(pointer(240, 220));
    canvas.onPointerDown(pointer(100, 100));
    canvas.onPointerMove(pointer(130, 120));
    canvas.onPointerEnd(pointer(130, 120));
    expect(store.view().x).toBe(before.x + 30);
    expect(store.view().y).toBe(before.y + 20);
  });
});

type MetadataDrawOperation = [string, ...unknown[]];
interface MetadataCanvasRecord {
  width: number;
  height: number;
  log: MetadataDrawOperation[];
}

function drawValue(value: unknown): unknown {
  if (value instanceof HTMLCanvasElement) return { canvas: [value.width, value.height] };
  if (ArrayBuffer.isView(value)) return Array.from(value as Uint8Array);
  if (value && typeof value === 'object' && 'data' in value) {
    const image = value as { width: number; height: number; data: Uint8ClampedArray };
    return { width: image.width, height: image.height, data: Array.from(image.data) };
  }
  return typeof value === 'number' ? value + 0 : value;
}

function recording(log: MetadataDrawOperation[]): Record<string, unknown> {
  const target: Record<string, unknown> = {};
  return new Proxy(target, {
    get(obj, key): unknown {
      if (Object.hasOwn(obj, key)) return obj[String(key)];
      if (key === 'createImageData') return (width: number, height: number) => {
        log.push(['createImageData', width, height]);
        return { width, height, data: new Uint8ClampedArray(width * height * 4) };
      };
      if (key === 'measureText') return (text: string) => {
        log.push(['measureText', text]);
        return { width: text.length * 6 };
      };
      return (...args: unknown[]): void => { log.push([String(key), ...args.map(drawValue)]); };
    },
    set(obj, key, value): boolean {
      obj[String(key)] = value;
      log.push([`set:${String(key)}`, drawValue(value)]);
      return true;
    },
  });
}

function readBlob(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('M1 could not read export'));
    reader.readAsText(blob);
  });
}

function project(noted: boolean): MapProject {
  const p = createMapProject({ width: 16, height: 16 });
  p.settings.name = 'Same title in both exports';
  p.terrain[5] = TerrainCode.Land;
  p.biome[5] = BiomeCode.Grass;
  p.symbols.push({ kind: 'castle', x: 8, y: 8, scale: 1 });
  p.labels.push({
    text: 'Visible Harbour', x: 8, y: 12, size: 8, font: 'serif',
    bold: false, italic: false, color: 'ink', halo: true, letterSpacing: 0, curve: 40,
  });
  p.paths.push({ kind: 'road', width: 2, points: [{ x: 2, y: 2 }, { x: 14, y: 14 }] });
  if (noted) {
    Object.assign(p.settings, { description: 'Map description never drawn' });
    for (const item of [...p.symbols, ...p.labels]) Object.assign(item, {
      name: 'Secret place title', description: 'Lore never drawn\nSecond line',
    });
  }
  return p;
}

describe('M1 metadata rendering and export contract', () => {
  let records: MetadataCanvasRecord[];
  let contexts: WeakMap<HTMLCanvasElement, Record<string, unknown>>;

  beforeEach(() => {
    records = [];
    contexts = new WeakMap();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
      const known = contexts.get(this);
      if (known) return known;
      const rec: MetadataCanvasRecord = { width: this.width, height: this.height, log: [] };
      records.push(rec);
      const context = recording(rec.log);
      contexts.set(this, context);
      return context;
    } as unknown as HTMLCanvasElement['getContext']);
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(function (this: HTMLCanvasElement) {
      return 'data:image/png;base64,' + btoa(`${this.width}x${this.height}`);
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (this: HTMLCanvasElement, callback, type) {
      // Deterministic encoder double compares the actual drawing inputs, not constant mock bytes.
      callback(new Blob([JSON.stringify(records), String(type)], { type: type ?? 'image/png' }));
    });
  });

  afterEach(() => vi.restoreAllMocks());

  it('M1 notes leave shared canvas drawing and PNG JPEG tiled and SVG output unchanged', async () => {
    const plain = project(false);
    const noted = project(true);
    expect(itemNotes(noted.symbols[0]).name).toBe('Secret place title');
    const logs: MetadataDrawOperation[][] = [];
    for (const p of [plain, noted]) {
      const log: MetadataDrawOperation[] = [];
      const ctx = recording(log);
      drawSymbols(ctx as unknown as SymbolContext, p.symbols);
      drawLabels(ctx as unknown as LabelContext, p.labels);
      expect(log.some((op) => op[0] === 'fillText')).toBe(true);
      logs.push(log);
    }
    expect(logs[1]).toEqual(logs[0]);
    const png = TestBed.inject(PngEncoder);
    const svg = TestBed.inject(SvgEncoder);
    const tiles = TestBed.inject(TileEncoder);
    async function exportOne(p: MapProject, mode: 'png' | 'jpeg' | 'tiles' | 'svg'): Promise<{ text: string; calls: MetadataCanvasRecord[] }> {
      records = [];
      let blob: Blob;
      if (mode === 'svg') blob = await svg.encode(p);
      else if (mode === 'tiles') {
        const job = await tiles.prepareSnapshot(p, undefined, undefined, { format: 'png', scale: 1, tileSize: 8 });
        try {
          const parts: string[] = [];
          for (const tile of job.grid.tiles) parts.push(await readBlob(await job.encodeTile(tile)));
          blob = new Blob(parts);
        } finally {
          job.release();
        }
      } else blob = await png.encode(p, undefined, undefined, { format: mode, scale: 1, quality: 0.9 });
      return { text: await readBlob(blob), calls: records };
    }
    for (const mode of ['png', 'jpeg', 'tiles', 'svg'] as const) {
      const before = await exportOne(plain, mode);
      const after = await exportOne(noted, mode);
      expect(before.calls.length).toBeGreaterThan(0);
      expect(after.calls).toEqual(before.calls);
      expect(after.text).toBe(before.text);
      expect(after.text).not.toContain('Secret place title');
      expect(after.text).not.toContain('Lore never drawn');
    }
  });
});
