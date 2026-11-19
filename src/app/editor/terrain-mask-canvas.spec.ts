import type { Mock } from 'vitest';
import { TerrainCode } from '../map/catalog';
import { createMapProject, type MapProject } from '../map/map-project';
import { renderHiddenTerrainMask } from '../map/raster-renderer';
import { TerrainMaskAllocator, terrainMaskMessage, type TerrainMaskBuffer } from './terrain-mask-canvas';

/**
 * P1 DEBT D2 (AC15, AC17, AC19): the allocation of a grey hidden-terrain mask never throws. A canvas that
 * cannot be created, a missing or throwing 2D context, a throwing createImageData or a throwing
 * putImageData gives a 'failed' result with the one-time message; the canvas that was created is released
 * (0 x 0); a failed area is skipped until reset(). jsdom has no 2D context, so every canvas and context
 * here is a plain double that is injected through the allocator's canvas factory.
 */

type AreaId = 'land' | 'water';

interface DoubleContext {
  readonly createImageData: ReturnType<typeof vi.fn>;
  readonly putImageData: ReturnType<typeof vi.fn>;
}

interface DoubleCanvas {
  width: number;
  height: number;
  readonly getContext: ReturnType<typeof vi.fn>;
}

interface DoubleKit {
  readonly canvases: DoubleCanvas[];
  readonly contexts: DoubleContext[];
  readonly factory: Mock<() => HTMLCanvasElement>;
}

interface DoubleFaults {
  factory?: boolean;
  context?: 'null' | 'throws';
  createImageData?: boolean;
  putImageData?: boolean;
}

/** A canvas factory whose canvases and contexts are recorded, with the chosen failure forced. */
function makeKit(faults: DoubleFaults = {}): DoubleKit {
  const canvases: DoubleCanvas[] = [];
  const contexts: DoubleContext[] = [];
  const factory = vi.fn((): HTMLCanvasElement => {
    if (faults.factory) throw new Error('no canvas');
    const context: DoubleContext = {
      createImageData: vi.fn((width: number, height: number) => {
        if (faults.createImageData) throw new Error('no memory');
        return { data: new Uint8ClampedArray(width * height * 4), width, height };
      }),
      putImageData: vi.fn(() => {
        if (faults.putImageData) throw new Error('put failed');
      }),
    };
    contexts.push(context);
    const canvas: DoubleCanvas = {
      width: 300,
      height: 150,
      getContext: vi.fn(() => {
        if (faults.context === 'throws') throw new Error('context lost');
        return faults.context === 'null' ? null : context;
      }),
    };
    canvases.push(canvas);
    return canvas as unknown as HTMLCanvasElement;
  });
  return { canvases, contexts, factory };
}

function landProject(landCells: readonly number[], width = 64, height = 48): MapProject {
  const project = createMapProject({ width, height });
  for (const cell of landCells) project.terrain[cell] = TerrainCode.Land;
  return project;
}

function expectedMask(project: MapProject, area: AreaId): Uint8ClampedArray {
  const data = new Uint8ClampedArray(project.columns * project.rows * 4);
  renderHiddenTerrainMask(project, { data, width: project.columns, height: project.rows }, undefined, area);
  return data;
}

function expectSameBytes(actual: ArrayLike<number>, expected: ArrayLike<number>, label: string): void {
  expect(actual.length, label).toBe(expected.length);
  for (let i = 0; i < expected.length; i++) {
    if (actual[i] !== expected[i]) throw new Error(`${label}: byte ${i} is ${actual[i]}, expected ${expected[i]}`);
  }
}

function okMask(allocator: TerrainMaskAllocator, project: MapProject, area: AreaId): TerrainMaskBuffer {
  const result = allocator.allocate(project, area);
  if (result.status !== 'ok') throw new Error(`expected an allocated mask, got ${result.status}`);
  return result.mask;
}

const LAND_PREFIX = 'Could not show the hidden Land layer: ';

describe('TerrainMaskAllocator', () => {
  describe('a successful allocation', () => {
    it('renders the grey mask of the area at one pixel per cell and puts it on its canvas', () => {
      for (const area of ['land', 'water'] as const) {
        const kit = makeKit();
        const allocator = new TerrainMaskAllocator(kit.factory as unknown as () => HTMLCanvasElement);
        const project = landProject([0, 1, 17, 18, 100]);
        const mask = okMask(allocator, project, area);
        expect(mask.canvas, area).toBe(kit.canvases[0] as unknown as HTMLCanvasElement);
        expect(mask.canvas.width, area).toBe(project.columns);
        expect(mask.canvas.height, area).toBe(project.rows);
        expect(mask.imageData.width, area).toBe(project.columns);
        expect(mask.imageData.height, area).toBe(project.rows);
        expectSameBytes(mask.imageData.data, expectedMask(project, area), `${area} pixels`);
        const calls = kit.contexts[0].putImageData.mock.calls;
        expect(calls.length, area).toBe(1);
        expect(calls[0][0], area).toBe(mask.imageData);
      }
    });

    it('shows no cell of an earlier project when the next project has the same size', () => {
      const kit = makeKit();
      const allocator = new TerrainMaskAllocator(kit.factory as unknown as () => HTMLCanvasElement);
      const first = landProject([0, 1, 2, 3, 40, 41]);
      const second = landProject([150]);
      okMask(allocator, first, 'land');
      const mask = okMask(allocator, second, 'land');
      expectSameBytes(mask.imageData.data, expectedMask(second, 'land'), 'pixels of the second project');
      expect(mask.canvas.width).toBe(second.columns);
      expect(mask.canvas.height).toBe(second.rows);
    });

    it('sizes the mask for a project of another size', () => {
      const kit = makeKit();
      const allocator = new TerrainMaskAllocator(kit.factory as unknown as () => HTMLCanvasElement);
      okMask(allocator, landProject([0], 64, 48), 'water');
      const big = landProject([5, 6], 128, 80);
      const mask = okMask(allocator, big, 'water');
      expect(mask.canvas.width).toBe(32);
      expect(mask.canvas.height).toBe(20);
      expectSameBytes(mask.imageData.data, expectedMask(big, 'water'), 'pixels');
    });

    it('releases a mask canvas to 0 x 0 when asked', () => {
      const kit = makeKit();
      const allocator = new TerrainMaskAllocator(kit.factory as unknown as () => HTMLCanvasElement);
      const mask = okMask(allocator, landProject([0]), 'land');
      expect(mask.canvas.width).toBeGreaterThan(0);
      allocator.release(mask);
      expect(mask.canvas.width).toBe(0);
      expect(mask.canvas.height).toBe(0);
    });
  });

  describe('a failed allocation', () => {
    it('reports a failure instead of throwing when the canvas cannot be created', () => {
      const kit = makeKit({ factory: true });
      const allocator = new TerrainMaskAllocator(kit.factory as unknown as () => HTMLCanvasElement);
      const result = allocator.allocate(landProject([0]), 'land');
      expect(result).toEqual({ status: 'failed', message: `${LAND_PREFIX}no canvas.` });
    });

    it('reports a failure when the canvas has no 2D context, and releases the canvas', () => {
      const kit = makeKit({ context: 'null' });
      const allocator = new TerrainMaskAllocator(kit.factory as unknown as () => HTMLCanvasElement);
      const result = allocator.allocate(landProject([0]), 'land');
      expect(result.status).toBe('failed');
      if (result.status !== 'failed') throw new Error('unreachable');
      expect(result.message.startsWith(LAND_PREFIX)).toBe(true);
      expect(result.message.length).toBeGreaterThan(LAND_PREFIX.length + 1);
      expect(result.message.endsWith('.')).toBe(true);
      expect(kit.canvases[0].width).toBe(0);
      expect(kit.canvases[0].height).toBe(0);
    });

    it('reports a failure when getContext throws, and releases the canvas', () => {
      const kit = makeKit({ context: 'throws' });
      const allocator = new TerrainMaskAllocator(kit.factory as unknown as () => HTMLCanvasElement);
      const result = allocator.allocate(landProject([0]), 'land');
      expect(result).toEqual({ status: 'failed', message: `${LAND_PREFIX}context lost.` });
      expect(kit.canvases[0].width).toBe(0);
      expect(kit.canvases[0].height).toBe(0);
    });

    it('reports a failure when createImageData throws, and releases the canvas', () => {
      const kit = makeKit({ createImageData: true });
      const allocator = new TerrainMaskAllocator(kit.factory as unknown as () => HTMLCanvasElement);
      const result = allocator.allocate(landProject([0]), 'land');
      expect(result).toEqual({ status: 'failed', message: `${LAND_PREFIX}no memory.` });
      expect(kit.canvases[0].width).toBe(0);
      expect(kit.canvases[0].height).toBe(0);
    });

    it('reports a failure when putImageData throws, and releases the canvas', () => {
      const kit = makeKit({ putImageData: true });
      const allocator = new TerrainMaskAllocator(kit.factory as unknown as () => HTMLCanvasElement);
      const result = allocator.allocate(landProject([0]), 'land');
      expect(result).toEqual({ status: 'failed', message: `${LAND_PREFIX}put failed.` });
      expect(kit.canvases[0].width).toBe(0);
      expect(kit.canvases[0].height).toBe(0);
    });

    it('names the Water layer in the message of a failed water mask', () => {
      const kit = makeKit({ createImageData: true });
      const allocator = new TerrainMaskAllocator(kit.factory as unknown as () => HTMLCanvasElement);
      const result = allocator.allocate(landProject([0]), 'water');
      expect(result).toEqual({ status: 'failed', message: 'Could not show the hidden Water layer: no memory.' });
    });
  });

  describe('after a failure', () => {
    it('skips the failed area without calling the factory again, so it is reported only once', () => {
      const kit = makeKit({ createImageData: true });
      const allocator = new TerrainMaskAllocator(kit.factory as unknown as () => HTMLCanvasElement);
      const project = landProject([0]);
      expect(allocator.allocate(project, 'land').status).toBe('failed');
      expect(kit.factory).toHaveBeenCalledTimes(1);
      expect(allocator.allocate(project, 'land')).toEqual({ status: 'skipped' });
      expect(allocator.allocate(project, 'land')).toEqual({ status: 'skipped' });
      expect(kit.factory).toHaveBeenCalledTimes(1);
    });

    it('still allocates the other area after one area failed', () => {
      let failFirst = true;
      const kit = makeKit();
      const factory = vi.fn((): HTMLCanvasElement => {
        if (failFirst) {
          failFirst = false;
          throw new Error('first fails');
        }
        return kit.factory();
      });
      const allocator = new TerrainMaskAllocator(factory);
      const project = landProject([0, 1]);
      expect(allocator.allocate(project, 'land').status).toBe('failed');
      const mask = okMask(allocator, project, 'water');
      expectSameBytes(mask.imageData.data, expectedMask(project, 'water'), 'water pixels');
    });

    it('tries the failed area again after reset', () => {
      let failing = true;
      const kit = makeKit();
      const factory = vi.fn((): HTMLCanvasElement => {
        if (failing) throw new Error('not yet');
        return kit.factory();
      });
      const allocator = new TerrainMaskAllocator(factory);
      const project = landProject([3]);
      expect(allocator.allocate(project, 'land').status).toBe('failed');
      expect(allocator.allocate(project, 'land').status).toBe('skipped');
      failing = false;
      allocator.reset();
      const mask = okMask(allocator, project, 'land');
      expectSameBytes(mask.imageData.data, expectedMask(project, 'land'), 'land pixels');
    });

    it('reports a second failure after reset, because reset starts a new project', () => {
      const kit = makeKit({ createImageData: true });
      const allocator = new TerrainMaskAllocator(kit.factory as unknown as () => HTMLCanvasElement);
      const project = landProject([0]);
      expect(allocator.allocate(project, 'land').status).toBe('failed');
      allocator.reset();
      expect(allocator.allocate(project, 'land')).toEqual({ status: 'failed', message: `${LAND_PREFIX}no memory.` });
    });
  });
});

describe('terrainMaskMessage', () => {
  it('names the layer and ends the reason with one full stop', () => {
    expect(terrainMaskMessage('land', new Error('boom'))).toBe('Could not show the hidden Land layer: boom.');
    expect(terrainMaskMessage('water', new Error('boom.'))).toBe('Could not show the hidden Water layer: boom.');
    expect(terrainMaskMessage('land', 'plain text')).toBe('Could not show the hidden Land layer: plain text.');
    expect(terrainMaskMessage('land', new Error('   '))).toBe('Could not show the hidden Land layer: unknown error.');
  });
});
