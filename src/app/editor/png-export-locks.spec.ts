import { TestBed } from '@angular/core/testing';
import { BiomeCode, TerrainCode } from '../map/catalog';
import type { PlacedLabel } from '../map/labels';
import {
  MAP_LAYERS,
  isProjectLayerLocked,
  projectLockedLayers,
  setProjectLayerHidden,
  setProjectLayerLocked,
  type MapLayer,
} from '../map/layers';
import { setProjectBorderFrame, setProjectCompassRose } from '../map/map-decorations';
import { createMapProject, type MapProject } from '../map/map-project';
import type { PlacedPath } from '../map/paths';
import type { PlacedRegion } from '../map/regions';
import type { PlacedSymbol } from '../map/symbols';
import { MAP_THEMES, setProjectTheme, type MapTheme } from '../map/themes';
import { PngEncoder } from './png-export';

/**
 * Export PNG ignores layer locks (P1 LAYERS L2, AC21): a project with locked layers makes exactly the
 * same draw calls and writes exactly the same pixels as the same project without locks, and hidden
 * layers are still left out as in L1. The context is a recording Proxy. Every project holds a map, a
 * lake, paths, symbols and labels, so each kind of drawing is part of the compared log.
 */

type LoggedOp = [string, ...unknown[]];

interface FakeImagePixels {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

interface FakeRecording {
  log: LoggedOp[];
  images: FakeImagePixels[];
  context: Record<string, unknown>;
}

function recording(): FakeRecording {
  const log: LoggedOp[] = [];
  const images: FakeImagePixels[] = [];
  let alpha = 1;
  const alphas: number[] = [];
  const context = new Proxy({} as Record<string, unknown>, {
    get(_target, key): unknown {
      const name = String(key);
      if (name === 'globalAlpha') return alpha;
      if (name === 'createLinearGradient') return (...axis: number[]) => {
        const stops: [number, string][] = [];
        const gradient = { axis, stops };
        Object.defineProperty(gradient, 'addColorStop', { value: (offset: number, colour: string) => stops.push([offset, colour]) });
        log.push([name, ...axis]);
        return gradient;
      };
      if (name === 'createImageData') {
        return (w: number, h: number): FakeImagePixels => {
          log.push(['createImageData', w, h]);
          const image = { data: new Uint8ClampedArray(w * h * 4), width: w, height: h };
          images.push(image);
          return image;
        };
      }
      return (...args: unknown[]): void => {
        log.push([name, ...args]);
        if (name === 'save') alphas.push(alpha);
        if (name === 'restore') alpha = alphas.pop() ?? alpha;
      };
    },
    set(_target, key, value): boolean {
      if (key === 'globalAlpha') alpha = Number(value);
      log.push([`set:${String(key)}`, value]);
      return true;
    },
  });
  return { log, images, context: context as unknown as Record<string, unknown> };
}

const PATHS: PlacedPath[] = [
  { kind: 'river', width: 6, points: [{ x: 10, y: 10 }, { x: 60, y: 60 }, { x: 120, y: 50 }] },
  { kind: 'road', width: 3, points: [{ x: 5, y: 120 }, { x: 150, y: 100 }] },
];
const SYMBOLS: PlacedSymbol[] = [
  { kind: 'castle', x: 80, y: 40, scale: 1 },
  { kind: 'camp', x: 40, y: 90, scale: 1 },
];
const LABELS: PlacedLabel[] = [
  { text: 'Northmere', x: 96, y: 72, size: 12, font: 'serif', bold: false, italic: false, color: 'ink', halo: true, letterSpacing: 0 },
];

/** An island with a lake on a sea map, with paths, symbols and labels, in one theme with the frame and the compass. */
function build(theme: MapTheme): MapProject {
  const project = createMapProject({ width: 192, height: 144 });
  const put = (col: number, row: number, terrain: number, biome: number): void => {
    project.terrain[row * project.columns + col] = terrain;
    project.biome[row * project.columns + col] = biome;
  };
  for (let row = 3; row <= 12; row++) {
    for (let col = 3; col <= 14; col++) put(col, row, TerrainCode.Land, col < 8 ? BiomeCode.Forest : BiomeCode.Sand);
  }
  put(6, 6, TerrainCode.Water, BiomeCode.None);
  put(7, 6, TerrainCode.Water, BiomeCode.None);
  setProjectTheme(project, theme);
  project.paths.push(...PATHS.map((p: PlacedPath) => JSON.parse(JSON.stringify(p)) as PlacedPath));
  project.symbols.push(...SYMBOLS.map((s: PlacedSymbol) => ({ ...s })));
  project.labels.push(...LABELS.map((l: PlacedLabel) => ({ ...l })));
  setProjectBorderFrame(project, true);
  setProjectCompassRose(project, true);
  return project;
}

function sameBytes(a: ArrayLike<number>, b: ArrayLike<number>): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

describe('PngEncoder with locked layers', () => {
  let encoder: PngEncoder;
  let fake: FakeRecording;
  const pngBlob = new Blob(['png-bytes'], { type: 'image/png' });

  function install(): void {
    fake = recording();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => fake.context) as unknown as HTMLCanvasElement['getContext']);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback) => {
      fake.log.push(['toBlob']);
      callback(pngBlob);
    });
  }

  beforeEach(() => {
    encoder = TestBed.inject(PngEncoder);
    install();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** The calls after the terrain pixels are written and the terrain pixels themselves. */
  async function exportOf(project: MapProject): Promise<{ calls: LoggedOp[]; pixels: Uint8ClampedArray }> {
    install();
    await encoder.encode(project);
    const putIndex = fake.log.findIndex((c: LoggedOp) => c[0] === 'putImageData');
    expect(putIndex, 'the terrain pixels are written').toBeGreaterThanOrEqual(0);
    const before = fake.log.slice(0, putIndex).filter((c: LoggedOp) => c[0] !== 'createImageData');
    const after = fake.log.slice(putIndex + 1);
    // The image objects differ per call, so the pixels are compared as bytes and the log without them.
    return { calls: [...before, ...after], pixels: fake.images[0].data };
  }

  function lockAll(project: MapProject, ids: readonly MapLayer[] = MAP_LAYERS): void {
    for (const id of ids) setProjectLayerLocked(project, id, true);
    for (const id of ids) expect(isProjectLayerLocked(project, id), `${id} is locked`).toBe(true);
  }

  it('makes the same calls and writes the same pixels with every layer locked, for every theme', async () => {
    for (const theme of MAP_THEMES) {
      const plain = await exportOf(build(theme));
      const locked = build(theme);
      lockAll(locked);
      expect(projectLockedLayers(locked)).toEqual([...MAP_LAYERS]);
      const result = await exportOf(locked);
      expect(result.calls.length, `${theme} has drawing calls`).toBeGreaterThan(20);
      expect(result.calls, theme).toEqual(plain.calls);
      expect(sameBytes(result.pixels, plain.pixels), `${theme} pixels`).toBe(true);
    }
  });

  it('makes the same calls for each single locked layer', async () => {
    const plain = await exportOf(build('parchment'));
    for (const id of MAP_LAYERS) {
      const project = build('parchment');
      lockAll(project, [id]);
      const result = await exportOf(project);
      expect(result.calls, id).toEqual(plain.calls);
      expect(sameBytes(result.pixels, plain.pixels), `${id} pixels`).toBe(true);
    }
  });

  it('still leaves a hidden layer out when it is also locked, exactly as when it is only hidden', async () => {
    for (const id of MAP_LAYERS) {
      const hiddenOnly = build('coloured');
      const visibleProject = build('coloured');
      const both = build('coloured');
      if (String(id) === 'regions') {
        for (const project of [hiddenOnly, both, visibleProject]) {
          Object.assign(project, { regions: [{
            kind: 'kingdom', color: 'violet', borderStyle: 'dashed',
            points: [{ x: 20, y: 20 }, { x: 140, y: 20 }, { x: 80, y: 100 }],
          } satisfies PlacedRegion] });
        }
      }
      if (String(id) === 'resources') {
        for (const project of [hiddenOnly, both, visibleProject]) project.symbols.push({ kind: 'resource-gold', x: 60, y: 60, scale: 1 });
      }
      if (String(id) === 'crests') {
        for (const project of [hiddenOnly, both, visibleProject]) project.symbols.push({ kind: 'crest-lion', x: 60, y: 60, scale: 1, opacity: 0.7 });
      }
      setProjectLayerHidden(hiddenOnly, id, true);
      setProjectLayerHidden(both, id, true);
      lockAll(both, [id]);
      const reference = await exportOf(hiddenOnly);
      const result = await exportOf(both);
      expect(result.calls, id).toEqual(reference.calls);
      expect(sameBytes(result.pixels, reference.pixels), `${id} pixels`).toBe(true);
      // The hidden layer really is left out, so the comparison above is not vacuous.
      const visible = await exportOf(visibleProject);
      const differs = result.calls.length !== visible.calls.length || !sameBytes(result.pixels, visible.pixels);
      expect(differs, `${id} hidden export differs from the visible export`).toBe(true);
    }
  });
});
