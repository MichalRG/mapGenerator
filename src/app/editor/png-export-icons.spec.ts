import { TestBed } from '@angular/core/testing';
import type { MapAsset } from '../map/assets';
import { createMapProject, type MapProject } from '../map/map-project';
import { drawSymbols, type SymbolContext, type SymbolIcon, type SymbolIconLookup } from '../map/symbol-render';
import { CUSTOM_SYMBOL_KIND, type PlacedSymbol } from '../map/symbols';
import type { IconSource } from './icon-images';
import { PngEncoder } from './png-export';

/**
 * A1 T8 (AC19): Export PNG waits for every used icon, draws custom symbols with drawImage in array
 * order, and reports a missing icon by name instead of skipping it. Without custom symbols nothing
 * changes. The canvas context is a recording Proxy; decoding is a fake IconSource.
 */

type CallRecord = [string, ...unknown[]];

const pngBlob = new Blob(['png-bytes'], { type: 'image/png' });
const imageOf = (name: string): CanvasImageSource => ({ name }) as unknown as CanvasImageSource;

const DRAGON: MapAsset = { id: 'icon-1', name: 'Dragon', data: 'data:image/png;base64,AAAA' };
const TREE: MapAsset = { id: 'icon-2', name: 'Tree', data: 'data:image/svg+xml;base64,BBBB' };
const SPARE: MapAsset = { id: 'icon-3', name: 'Spare', data: 'data:image/png;base64,CCCC' };

const custom = (asset: string, x: number, y: number, scale = 1): PlacedSymbol =>
  ({ kind: CUSTOM_SYMBOL_KIND, asset, x, y, scale }) as unknown as PlacedSymbol;

function projectWith(assets: MapAsset[], symbols: PlacedSymbol[]): MapProject {
  const project = createMapProject({ width: 400, height: 300 });
  if (assets.length > 0) (project as unknown as { assets?: MapAsset[] }).assets = assets;
  project.symbols.push(...symbols);
  return project;
}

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

const flush = (): Promise<void> => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe('PngEncoder with imported icons', () => {
  let encoder: PngEncoder;
  let log: CallRecord[];
  let toBlobCalls: number;

  type EncodeWithIcons = (project: MapProject, icons?: IconSource) => Promise<Blob>;
  const encode = (project: MapProject, icons?: IconSource): Promise<Blob> =>
    (encoder.encode as unknown as EncodeWithIcons).call(encoder, project, icons);

  /** An icon source whose load() resolves from a table, rejects for ids marked failing. */
  function source(table: Record<string, SymbolIcon | 'fail'>): IconSource & { load: ReturnType<typeof vi.fn> } {
    const load = vi.fn((asset: MapAsset): Promise<SymbolIcon> => {
      const entry = Object.prototype.hasOwnProperty.call(table, asset.id) ? table[asset.id] : undefined;
      if (!entry || entry === 'fail') return Promise.reject(new Error('cannot decode'));
      return Promise.resolve(entry);
    });
    return { load } as unknown as IconSource & { load: ReturnType<typeof vi.fn> };
  }

  beforeEach(() => {
    encoder = TestBed.inject(PngEncoder);
    log = [];
    toBlobCalls = 0;
    const context = new Proxy({} as Record<PropertyKey, unknown>, {
      get: (_target, key) => {
        if (key === 'createImageData') {
          return (w: number, h: number) => {
            log.push(['createImageData', w, h]);
            return { data: new Uint8ClampedArray(w * h * 4), width: w, height: h };
          };
        }
        return (...args: unknown[]) => {
          log.push([String(key), ...args]);
        };
      },
      set: (_target, key, value) => {
        log.push([`set:${String(key)}`, value]);
        return true;
      },
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      (() => context) as unknown as HTMLCanvasElement['getContext'],
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback) => {
      toBlobCalls++;
      log.push(['toBlob']);
      callback(pngBlob);
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function rejection(project: MapProject, icons?: IconSource): Promise<Error> {
    try {
      await encode(project, icons);
    } catch (e) {
      expect(e).toBeInstanceOf(Error);
      return e as Error;
    }
    throw new Error('expected the promise to reject');
  }

  const tail = (): CallRecord[] => {
    const from = log.findIndex((c) => c[0] === 'putImageData');
    const to = log.findIndex((c) => c[0] === 'toBlob');
    return log.slice(from + 1, to);
  };

  it('draws a custom symbol with drawImage of the loaded image, fitted into its design square', async () => {
    const image = imageOf('dragon');
    const icons = source({ 'icon-1': { image, width: 32, height: 16 } });
    const blob = await encode(projectWith([DRAGON], [custom('icon-1', 100, 120, 1)]), icons);
    expect(blob).toBe(pngBlob);
    expect(tail()).toEqual([['save'], ['drawImage', image, 68, 104, 64, 32], ['restore']]);
  });

  it('draws built-in and custom symbols together in array order, exactly as drawSymbols does', async () => {
    const dragonImage = imageOf('dragon');
    const treeImage = imageOf('tree');
    const symbols = [
      { kind: 'castle', x: 50, y: 60, scale: 1 } as PlacedSymbol,
      custom('icon-1', 200, 100, 2),
      custom('icon-2', 300, 200, 0.5),
      { kind: 'ship', x: 20, y: 250, scale: 1 } as PlacedSymbol,
    ];
    const table: Record<string, SymbolIcon> = {
      'icon-1': { image: dragonImage, width: 10, height: 10 },
      'icon-2': { image: treeImage, width: 16, height: 32 },
    };
    await encode(projectWith([DRAGON, TREE], symbols), source(table));

    const expected: CallRecord[] = [];
    const recorder = new Proxy({} as Record<PropertyKey, unknown>, {
      get: (_t, key) => (...args: unknown[]) => {
        expected.push([String(key), ...args]);
      },
      set: (_t, key, value) => {
        expected.push([`set:${String(key)}`, value]);
        return true;
      },
    });
    const lookup: SymbolIconLookup = (id: string) => table[id];
    (drawSymbols as unknown as (c: SymbolContext, s: PlacedSymbol[], t?: string, l?: SymbolIconLookup) => void)(
      recorder as unknown as SymbolContext,
      symbols,
      'coloured',
      lookup,
    );
    expect(expected.filter((c: CallRecord) => c[0] === 'drawImage').length).toBe(2);
    expect(tail()).toEqual(expected);
  });

  it('waits for every used icon before it draws or finishes', async () => {
    const first = deferred<SymbolIcon>();
    const second = deferred<SymbolIcon>();
    const load = vi.fn((asset: MapAsset) => (asset.id === 'icon-1' ? first.promise : second.promise));
    const icons = { load } as unknown as IconSource;
    const pending = encode(projectWith([DRAGON, TREE], [custom('icon-1', 50, 50), custom('icon-2', 90, 90)]), icons);

    await flush();
    expect(toBlobCalls).toBe(0);
    expect(log.some((c) => c[0] === 'drawImage')).toBe(false);

    first.resolve({ image: imageOf('dragon'), width: 8, height: 8 });
    await flush();
    expect(toBlobCalls).toBe(0);

    second.resolve({ image: imageOf('tree'), width: 8, height: 8 });
    await expect(pending).resolves.toBe(pngBlob);
    expect(toBlobCalls).toBe(1);
    expect(log.filter((c) => c[0] === 'drawImage').length).toBe(2);
  });

  it('loads each used icon once, in order of first use, and no unused icon', async () => {
    const icons = source({
      'icon-1': { image: imageOf('dragon'), width: 8, height: 8 },
      'icon-2': { image: imageOf('tree'), width: 8, height: 8 },
      'icon-3': { image: imageOf('spare'), width: 8, height: 8 },
    });
    const project = projectWith(
      [DRAGON, TREE, SPARE],
      [custom('icon-2', 10, 10), custom('icon-1', 20, 20), custom('icon-2', 30, 30), custom('icon-1', 40, 40)],
    );
    await encode(project, icons);
    expect(icons.load.mock.calls.map((c: unknown[]) => (c[0] as MapAsset).id)).toEqual(['icon-2', 'icon-1']);
    expect(log.filter((c) => c[0] === 'drawImage').length).toBe(4);
  });

  it('rejects with the icon name and finishes nothing when the icon source is missing', async () => {
    const error = await rejection(projectWith([DRAGON], [custom('icon-1', 50, 50)]));
    expect(error.message).toBe('the icon "Dragon" could not be drawn');
    expect(toBlobCalls).toBe(0);
    expect(log.some((c) => c[0] === 'drawImage')).toBe(false);
  });

  it('rejects with the icon name when an icon cannot be decoded, even if others can', async () => {
    const icons = source({ 'icon-1': { image: imageOf('dragon'), width: 8, height: 8 }, 'icon-2': 'fail' });
    const error = await rejection(projectWith([DRAGON, TREE], [custom('icon-1', 50, 50), custom('icon-2', 90, 90)]), icons);
    expect(error.message).toBe('the icon "Tree" could not be drawn');
    expect(toBlobCalls).toBe(0);
  });

  it('rejects with the id when a symbol refers to an icon that the project does not hold', async () => {
    const icons = source({});
    const error = await rejection(projectWith([DRAGON], [custom('icon-9', 50, 50)]), icons);
    expect(error.message).toBe('the icon "icon-9" could not be drawn');
    expect(toBlobCalls).toBe(0);
  });

  it('never skips a missing icon silently when other symbols are fine', async () => {
    const icons = source({ 'icon-1': { image: imageOf('dragon'), width: 8, height: 8 } });
    const project = projectWith(
      [DRAGON, TREE],
      [{ kind: 'castle', x: 5, y: 5, scale: 1 } as PlacedSymbol, custom('icon-1', 50, 50), custom('icon-2', 90, 90)],
    );
    await expect(encode(project, icons)).rejects.toBeInstanceOf(Error);
    expect(toBlobCalls).toBe(0);
  });

  it('does not load icons and draws exactly the same calls when no symbol is custom', async () => {
    const symbols = [{ kind: 'castle', x: 50, y: 60, scale: 1 } as PlacedSymbol];
    await encode(projectWith([], symbols));
    const withoutIcons = log.slice();

    log.length = 0;
    const icons = source({});
    await encode(projectWith([DRAGON, TREE], symbols), icons);
    expect(icons.load).not.toHaveBeenCalled();
    expect(log).toEqual(withoutIcons);
    expect(log.some((c) => c[0] === 'drawImage')).toBe(false);
  });
});
