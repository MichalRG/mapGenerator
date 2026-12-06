import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BiomeCode, TerrainCode } from '../../map/catalog';
import { createMapProject, type MapProject } from '../../map/map-project';
import { WATER_TEXTURE_TILE_SIZE } from '../../map/water-textures';
import { waterTextureCanvas } from '../water-texture-tiles';
import { EditorStore } from '../editor-store';
import { MapCanvas } from './map-canvas';

const frames = vi.hoisted(() => {
  const queued = new Map<number, FrameRequestCallback>();
  let next = 0;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    const id = ++next;
    queued.set(id, callback);
    return id;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => { queued.delete(id); });
  return {
    queued,
    fire() {
      for (const [id, callback] of [...queued]) if (queued.delete(id)) callback(0);
    },
  };
});

type Call = [string, ...unknown[]];

/** Water tiles whose createPattern gives null, and tiles whose pattern throws when used as a fill. */
const failing = { nullPattern: new Set<unknown>(), throwingFill: new Set<unknown>() };
interface CanvasProbe {
  drawCoastlineLayer(context: CanvasRenderingContext2D): void;
}

/** A recording context; createPattern returns a token naming the tile it was made from. */
function recording(log: Call[]): CanvasRenderingContext2D {
  return new Proxy({} as Record<PropertyKey, unknown>, {
    get: (_t, key) => {
      if (key === 'createImageData') return (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) });
      if (key === 'getImageData') return (_x: number, _y: number, w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) });
      if (key === 'measureText') return (text: unknown) => ({ width: String(text).length * 8 });
      if (key === 'getLineDash') return () => [];
      if (key === 'isPointInPath') return () => false;
      if (key === 'createPattern') {
        return (image: unknown) => {
          if (failing.nullPattern.has(image)) return null;
          const token = { tile: image };
          log.push(['createPattern', token]);
          return token;
        };
      }
      return (...args: unknown[]) => { log.push([String(key), ...args]); };
    },
    set: (_t, key, value) => {
      if (key === 'fillStyle' && typeof value === 'object' && value !== null && failing.throwingFill.has((value as { tile?: unknown }).tile)) {
        throw new Error('the pattern cannot be used');
      }
      log.push([`set:${String(key)}`, value]);
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
}

function islandWithLake(): MapProject {
  const project = createMapProject({ width: 128, height: 128 });
  const { columns } = project;
  for (let row = 6; row < 26; row++) {
    for (let col = 6; col < 26; col++) {
      project.terrain[row * columns + col] = TerrainCode.Land;
      project.biome[row * columns + col] = BiomeCode.Grass;
    }
  }
  for (let row = 13; row < 18; row++) for (let col = 13; col < 18; col++) {
    project.terrain[row * columns + col] = TerrainCode.Water;
    project.biome[row * columns + col] = BiomeCode.None;
  }
  return project;
}

describe('MapCanvas water textures', () => {
  let fixture: ComponentFixture<MapCanvas>;
  let store: EditorStore;
  let seam: CanvasProbe;

  beforeEach(async () => {
    frames.queued.clear();
    failing.nullPattern.clear();
    failing.throwingFill.clear();
    const contexts = new Map<HTMLCanvasElement, CanvasRenderingContext2D>();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
      let context = contexts.get(this);
      if (!context) { context = recording([]); contexts.set(this, context); }
      return context;
    } as unknown as HTMLCanvasElement['getContext']);
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(640);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(480);
    vi.stubGlobal('Path2D', undefined);
    vi.stubGlobal('ResizeObserver', class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    });
    await TestBed.configureTestingModule({ imports: [MapCanvas], providers: [EditorStore] }).compileComponents();
    store = TestBed.inject(EditorStore);
    store.loadProject(islandWithLake());
    fixture = TestBed.createComponent(MapCanvas);
    seam = fixture.componentInstance as unknown as CanvasProbe;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    drain();
  });

  afterEach(() => {
    fixture?.destroy();
    drain();
    vi.restoreAllMocks();
  });
  afterAll(() => vi.unstubAllGlobals());

  function drain(): void {
    for (let i = 0; i < 20 && frames.queued.size; i++) frames.fire();
  }

  function draw(): Call[] {
    const log: Call[] = [];
    seam.drawCoastlineLayer(recording(log));
    return log;
  }

  /** The tiles whose patterns fill the water, in drawing order. */
  const filledTiles = (log: Call[]): unknown[] =>
    log
      .filter((c) => c[0] === 'set:fillStyle' && typeof c[1] === 'object' && c[1] !== null && 'tile' in c[1])
      .map((c) => (c[1] as { tile: unknown }).tile)
      .filter((tile) => tile instanceof HTMLCanvasElement && tile.width === WATER_TEXTURE_TILE_SIZE);

  it('draws nothing extra while the water textures are off', () => {
    expect(draw().some((c) => c[0] === 'createPattern')).toBe(false);
  });

  it('fills the sea, then the lakes, and redraws in the new tiles when the theme or a variant changes', () => {
    store.setWaterTextures({ sea: 'waves', water: 'ripples' });
    drain();
    const coloured = filledTiles(draw());
    expect(coloured.length).toBe(2);
    expect(coloured[0]).not.toBe(coloured[1]);
    expect(store.documentDirty()).toBe(true);

    store.setTheme('parchment');
    drain();
    const parchment = filledTiles(draw());
    expect(parchment.length).toBe(2);
    expect(parchment[0]).not.toBe(coloured[0]);
    expect(parchment[1]).not.toBe(coloured[1]);

    store.setWaterTextures({ sea: 'stipple', water: 'ripples' });
    drain();
    const stipple = filledTiles(draw());
    expect(stipple[0]).not.toBe(parchment[0]);
    expect(stipple[1]).toBe(parchment[1]);
  });

  it('fills the sea with the map-sized randomised tile while Randomise is on, and back after undo', () => {
    store.setWaterTextures({ sea: 'waves', water: 'ripples' });
    drain();
    const plain = filledTiles(draw());
    const allFilled = (log: Call[]): unknown[] =>
      log.filter((c) => c[0] === 'set:fillStyle' && typeof c[1] === 'object' && c[1] !== null && 'tile' in c[1]).map((c) => (c[1] as { tile: unknown }).tile);
    store.setWaterTextureRandomise('sea', true);
    drain();
    const project = store.project;
    const randomised = waterTextureCanvas('coloured', 'sea', 'waves', null, { width: project.width, height: project.height });
    expect([randomised.width, randomised.height]).toEqual([project.width, project.height]);
    expect(allFilled(draw())).toEqual([randomised, plain[1]]);
    store.undo();
    drain();
    expect(filledTiles(draw())).toEqual(plain);
  });

  it('redraws the coastline fringe and the water tiles in custom Sea and Lake colours', () => {
    store.setWaterTextures({ sea: 'waves', water: 'ripples' });
    drain();
    const fills = (log: Call[]): string[] => log.filter((c) => c[0] === 'set:fillStyle' && typeof c[1] === 'string').map((c) => String(c[1]));
    expect(fills(draw()).some((f) => f.includes('30,111,168') || f === '#1e6fa8')).toBe(false);
    store.setWaterColor('sea', '#1e6fa8');
    store.setWaterColor('water', '#7fc8e0');
    drain();
    const log = draw();
    expect(filledTiles(log)).toEqual([
      waterTextureCanvas('coloured', 'sea', 'waves', '#1e6fa8'),
      waterTextureCanvas('coloured', 'water', 'ripples', '#7fc8e0'),
    ]);
    expect(fills(log).some((f) => f.includes('30,111,168') || f === '#1e6fa8')).toBe(true);
    store.setWaterColor('sea', null);
    store.setWaterColor('water', null);
    drain();
    expect(filledTiles(draw())).toEqual([waterTextureCanvas('coloured', 'sea', 'waves'), waterTextureCanvas('coloured', 'water', 'ripples')]);
  });

  it('fills only the sea tile when only the sea is textured, without a problem', () => {
    const report = vi.spyOn(store, 'reportCanvasProblem');
    store.setWaterTexture('sea', 'waves');
    drain();
    expect(filledTiles(draw())).toEqual([waterTextureCanvas('coloured', 'sea', 'waves')]);
    expect(report).not.toHaveBeenCalled();
  });

  it('fills only the lake tile when only the lakes are textured, without a problem', () => {
    const report = vi.spyOn(store, 'reportCanvasProblem');
    store.setWaterTexture('water', 'ripples');
    drain();
    expect(filledTiles(draw())).toEqual([waterTextureCanvas('coloured', 'water', 'ripples')]);
    expect(report).not.toHaveBeenCalled();
  });

  it('draws both water tiles alongside the biome textures', async () => {
    store.setBiomeTextures(true);
    store.setWaterTextures({ sea: 'waves', water: 'ripples' });
    drain();
    const water = [waterTextureCanvas('coloured', 'sea', 'waves'), waterTextureCanvas('coloured', 'water', 'ripples')];
    await vi.waitFor(() => {
      const log = draw();
      expect(filledTiles(log).filter((tile) => water.includes(tile as HTMLCanvasElement))).toEqual(water);
      const biome = log.filter((c) => c[0] === 'set:fillStyle' && typeof c[1] === 'object' && c[1] !== null &&
        'tile' in c[1] && !water.includes((c[1] as { tile: HTMLCanvasElement }).tile));
      expect(biome.length).toBeGreaterThan(0);
    });
  });

  it('reports a water pattern that cannot be made and still draws the coastline', () => {
    const report = vi.spyOn(store, 'reportCanvasProblem');
    failing.nullPattern.add(waterTextureCanvas('coloured', 'sea', 'waves'));
    store.setWaterTextures({ sea: 'waves', water: 'ripples' });
    drain();
    const log = draw();
    expect(report).toHaveBeenCalledWith('The water textures could not be drawn.');
    expect(filledTiles(log)).toEqual([]);
    expect(log.some((c) => c[0] === 'stroke')).toBe(true);
  });

  it('reports a water fill that fails while drawing and redraws the coastline without water textures', () => {
    const report = vi.spyOn(store, 'reportCanvasProblem');
    store.setWaterTextures({ sea: 'waves', water: 'ripples' });
    drain();
    failing.throwingFill.add(waterTextureCanvas('coloured', 'sea', 'waves'));
    const log = draw();
    expect(report).toHaveBeenCalledWith('The water textures could not be drawn.');
    expect(report).not.toHaveBeenCalledWith('The biome textures could not be drawn.');
    expect(log.some((c) => c[0] === 'stroke')).toBe(true);
  });

  it('hides them with the Water layer', () => {
    store.setWaterTextures({ sea: 'waves', water: 'ripples' });
    store.setLayerVisible('water', false);
    drain();
    expect(filledTiles(draw())).toEqual([]);
  });
});
