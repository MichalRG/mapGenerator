import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { mapToScreen } from '../../map/coordinates';
import { createMapProject } from '../../map/map-project';
import { drawSymbol, type SymbolIcon, type SymbolIconLookup } from '../../map/symbol-render';
import { hitTestSymbol, SYMBOL_DESIGN_SIZE, type PlacedSymbol } from '../../map/symbols';
import { EditorStore } from '../editor-store';
import { IconDecoder } from '../icon-decoder';
import { IconImages } from '../icon-images';
import { MapEditor } from '../map-editor/map-editor';
import { MapCanvas } from './map-canvas';

interface DepthCanvasSeam {
  drawSymbolLayer(ctx: CanvasRenderingContext2D): void;
  drawSymbolOutline(ctx: CanvasRenderingContext2D): void;
  onPointerDown(event: unknown): void;
  onPointerMove(event: unknown): void;
  onPointerEnd(event: unknown): void;
  redraw(kind: string): void;
}

type CanvasDepthOp = [string, ...unknown[]];

function record(): { ctx: CanvasRenderingContext2D; log: CanvasDepthOp[] } {
  const log: CanvasDepthOp[] = [];
  const ctx = new Proxy(
    {},
    {
      get:
        (_target, key) =>
        (...args: unknown[]) => {
          log.push([String(key), ...args]);
        },
      set: (_target, key, value) => {
        log.push([`set:${String(key)}`, value]);
        return true;
      },
    },
  ) as CanvasRenderingContext2D;
  return { ctx, log };
}

function icon(width: number, height: number): SymbolIcon {
  return { image: document.createElement('img'), width, height };
}

describe('O1 canvas painting and pointer contracts', () => {
  let fixture: ComponentFixture<MapEditor>;
  let store: EditorStore;
  let canvas: DepthCanvasSeam;
  let root: HTMLElement;
  let images: IconImages;
  let decode: ReturnType<typeof vi.fn<(data: string) => Promise<SymbolIcon>>>;

  beforeEach(async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null);
    decode = vi.fn(() => Promise.resolve(icon(16, 128)));
    await TestBed.configureTestingModule({
      imports: [MapEditor],
      providers: [{ provide: IconDecoder, useValue: { decode } }],
    }).compileComponents();
    fixture = TestBed.createComponent(MapEditor);
    fixture.detectChanges();
    await fixture.whenStable();
    store = fixture.debugElement.injector.get(EditorStore);
    const component = fixture.debugElement.query(By.directive(MapCanvas));
    canvas = component.componentInstance as unknown as DepthCanvasSeam;
    root = component.nativeElement as HTMLElement;
    images = TestBed.inject(IconImages);
    const host = root.querySelector<HTMLElement>('.stage');
    if (!host) throw new Error('O1 canvas pointer host missing');
    vi.spyOn(host, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 512, 512));
    vi.spyOn(host, 'clientWidth', 'get').mockReturnValue(512);
    vi.spyOn(host, 'clientHeight', 'get').mockReturnValue(512);
    store.loadProject(createMapProject({ width: 512, height: 512 }));
    store.setViewportSize(512, 512);
  });

  afterEach(() => {
    fixture.destroy();
    vi.restoreAllMocks();
  });

  async function settle(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  function pointer(x: number, y: number): unknown {
    const screen = mapToScreen(store.view(), { x, y });
    return { clientX: screen.x, clientY: screen.y, button: 0, pointerId: 1, preventDefault: () => undefined };
  }

  function paint(): CanvasDepthOp[] {
    const rec = record();
    canvas.drawSymbolLayer(rec.ctx);
    return rec.log;
  }

  function expected(symbols: readonly PlacedSymbol[], lookup?: SymbolIconLookup): CanvasDepthOp[] {
    const rec = record();
    for (const symbol of symbols) drawSymbol(rec.ctx, symbol, store.theme(), lookup);
    return rec.log;
  }

  function overlap(): void {
    store.project.symbols.push(
      { kind: 'castle', x: 100, y: 110, scale: 1, name: 'Depth front' },
      { kind: 'tower', x: 100, y: 90, scale: 1, name: 'Behind' },
    );
    store.selectTool('select-symbol');
  }

  async function expectScene(mixed: boolean): Promise<void> {
    const project = createMapProject({ width: 512, height: 512 });
    project.symbols.push(
      { kind: 'castle', x: 100, y: 110, scale: 1 },
      { kind: 'mountain', x: 100, y: 90, scale: 4 },
      mixed
        ? { kind: 'custom', asset: 'tall', x: 110, y: 110, scale: 0.5 }
        : { kind: 'tower', x: 110, y: 110, scale: 0.5 },
      mixed ? { kind: 'custom', asset: 'wide', x: 110, y: 110, scale: 1 } : { kind: 'ship', x: 110, y: 110, scale: 1 },
      { kind: 'village', x: 95, y: 110, scale: 1 },
    );
    project.assets = [
      { id: 'tall', name: 'Tall', data: 'data:image/png;base64,AAAA' },
      { id: 'wide', name: 'Wide', data: 'data:image/png;base64,BBBB' },
    ];
    decode.mockImplementation((data) => Promise.resolve(data.endsWith('AAAA') ? icon(16, 128) : icon(128, 16)));
    store.loadProject(project);
    const symbols = store.project.symbols;
    const references = symbols.slice();
    const records = symbols.map((symbol) => ({ ...symbol }));
    if (mixed) await Promise.all(project.assets.map((asset) => images.load(asset)));
    const lookup = images.lookup(store.project);
    expect(paint()).toEqual(expected([symbols[1], symbols[4], symbols[0], symbols[2], symbols[3]], lookup));
    expect(symbols).toEqual(records);
    symbols.forEach((symbol, index) => expect(symbol).toBe(references[index]));
  }

  it('O1 built-in canvas orders stored centres and both tie breaks regardless of scale', async () => {
    await expectScene(false);
  });

  it('O1 mixed canvas orders stored centres and both tie breaks regardless of icon aspect', async () => {
    await expectScene(true);
  });

  it('O1 pointer selection outlines the depth front and an empty click clears the outline', () => {
    overlap();
    canvas.onPointerDown(pointer(100, 100));
    canvas.onPointerEnd(pointer(100, 100));
    expect(store.selectedSymbolIndex()).toBe(0);
    const selected = store.project.symbols[0];
    const side = SYMBOL_DESIGN_SIZE * selected.scale;
    const outline = record();
    canvas.drawSymbolOutline(outline.ctx);
    expect(outline.log.filter((op) => op[0] === 'strokeRect')).toEqual([
      ['strokeRect', selected.x - side / 2, selected.y - side / 2, side, side],
    ]);
    canvas.onPointerDown(pointer(400, 400));
    canvas.onPointerEnd(pointer(400, 400));
    expect(store.selectedSymbolIndex()).toBe(-1);
    const empty = record();
    canvas.drawSymbolOutline(empty.ctx);
    expect(empty.log.filter((op) => op[0] === 'strokeRect')).toEqual([]);
  });

  it('O1 hover names the depth front and an unnamed front suppresses the named symbol behind', async () => {
    overlap();
    canvas.onPointerMove(pointer(100, 100));
    await settle();
    expect(root.querySelector('[role="tooltip"]')?.textContent).toBe('Depth front');
    expect(store.selectedSymbolIndex()).toBe(-1);
    store.goToPlace({ kind: 'symbol', item: store.project.symbols[0] });
    store.setSelectedItemName('');
    store.selectSymbolAt({ x: 400, y: 400 });
    canvas.onPointerMove(pointer(101, 100));
    await settle();
    expect(root.querySelector('.stage')).not.toBeNull();
    expect(store.project.symbols[1].name).toBe('Behind');
    expect(root.querySelector('[role="tooltip"]')).toBeNull();
    expect(store.selectedSymbolIndex()).toBe(-1);
  });

  it('O1 pending icons stay hittable and their decode notification redraws them at depth', async () => {
    let resolve!: (value: SymbolIcon) => void;
    const pending = new Promise<SymbolIcon>((done) => {
      resolve = done;
    });
    decode.mockReturnValue(pending);
    store.project.assets = [{ id: 'pending', name: 'Pending', data: 'data:image/png;base64,CCCC' }];
    store.project.symbols.push(
      { kind: 'castle', x: 100, y: 120, scale: 1 },
      { kind: 'custom', asset: 'pending', x: 100, y: 110, scale: 1 },
      { kind: 'tower', x: 100, y: 90, scale: 1 },
    );
    const symbols = store.project.symbols;
    const initial = paint();
    expect(initial).toEqual(expected([symbols[2], symbols[0]]));
    expect(decode).toHaveBeenCalled();
    expect(hitTestSymbol([symbols[1], symbols[2]], { x: 100, y: 100 })).toBe(0);
    const redraws: CanvasDepthOp[][] = [];
    const redraw = vi.spyOn(canvas, 'redraw').mockImplementation((kind) => {
      if (kind === 'icons') redraws.push(paint());
    });
    const loaded = images.load(store.project.assets[0]);
    resolve(icon(128, 16));
    await loaded;
    expect(redraw).toHaveBeenCalledWith('icons');
    expect(redraws[redraws.length - 1]).toEqual(
      expected([symbols[2], symbols[1], symbols[0]], images.lookup(store.project)),
    );
  });
});
