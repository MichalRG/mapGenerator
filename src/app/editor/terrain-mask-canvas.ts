import { mapLayerEntry } from '../map/layers';
import type { MapProject } from '../map/map-project';
import { renderHiddenTerrainMask, type PixelBuffer } from '../map/raster-renderer';
import { messageReason, messageSentence } from './error-text';

/**
 * Allocates the grey masks of hidden Land and Water areas (P1 DEBT D2). Allocation never throws: a canvas
 * that cannot be created, a missing or throwing 2D context, or a throwing createImageData, render or
 * putImageData gives a 'failed' result with a message, once per area until reset() (a new project). The
 * canvas that was created is released at once. No Konva and no Angular, so specs test it with doubles.
 * Buffers are not reused across projects (A8): every mask is a fresh canvas rendered for its project.
 */

export type TerrainMaskArea = 'land' | 'water';

export interface TerrainMaskBuffer {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  readonly imageData: ImageData;
}

export type TerrainMaskAllocation =
  | { status: 'ok'; mask: TerrainMaskBuffer }
  | { status: 'failed'; message: string }
  | { status: 'skipped' };

/** 'Could not show the hidden <Layer> layer: <reason>.' */
export function terrainMaskMessage(area: TerrainMaskArea, error: unknown): string {
  const label = mapLayerEntry(area)?.label ?? area;
  return messageSentence(`Could not show the hidden ${label} layer: ${messageReason(error)}`);
}

function releaseCanvas(canvas: HTMLCanvasElement | null): void {
  if (!canvas) return;
  try {
    canvas.width = 0;
    canvas.height = 0;
  } catch {
    // Nothing more can be freed.
  }
}

export class TerrainMaskAllocator {
  private readonly failed = new Set<TerrainMaskArea>();

  constructor(private readonly createCanvas: () => HTMLCanvasElement = () => document.createElement('canvas')) {}

  allocate(project: MapProject, area: TerrainMaskArea, prepared?: PixelBuffer): TerrainMaskAllocation {
    if (this.failed.has(area)) return { status: 'skipped' };
    let canvas: HTMLCanvasElement | null = null;
    try {
      canvas = this.createCanvas();
      canvas.width = project.columns;
      canvas.height = project.rows;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('the canvas has no 2D context');
      const imageData = ctx.createImageData(project.columns, project.rows);
      if (prepared) {
        if (prepared.width !== project.columns || prepared.height !== project.rows ||
            prepared.data.length !== imageData.data.length) throw new Error('the prepared mask has invalid dimensions');
        imageData.data.set(prepared.data);
      } else renderHiddenTerrainMask(project, imageData, undefined, area);
      ctx.putImageData(imageData, 0, 0);
      return { status: 'ok', mask: { canvas, ctx, imageData } };
    } catch (error) {
      releaseCanvas(canvas);
      this.failed.add(area);
      return { status: 'failed', message: terrainMaskMessage(area, error) };
    }
  }

  /** Frees the pixels of a mask canvas at once. */
  release(mask: TerrainMaskBuffer): void {
    releaseCanvas(mask.canvas);
  }

  /** Releases a mask whose later setup failed and skips its area until reset(), so it is reported once. */
  fail(area: TerrainMaskArea, mask: TerrainMaskBuffer): void {
    releaseCanvas(mask.canvas);
    this.failed.add(area);
  }

  /** Forgets the failed areas, so the next project tries them again. */
  reset(): void {
    this.failed.clear();
  }
}
