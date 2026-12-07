import { TerrainCode } from './catalog';
import { CELL_SIZE, type MapProject } from './map-project';
import { hash2 } from './prng';

/** An independent Land overlay; existing Wilds codes retain their meaning. */
export type CrackCode = 0 | 1;

/** Segment endpoints in map coordinates, four numbers per segment. */
export interface CracksOverlay {
  readonly segments: Float64Array;
}

export function anyCracks(cracks: Uint8Array | undefined): boolean {
  return cracks?.some(value => value !== 0) ?? false;
}

export function pruneCracks(project: Pick<MapProject, 'cracks'>): void {
  if (project.cracks && !anyCracks(project.cracks)) delete project.cracks;
}

/** Deterministic, bounded fissures, wholly inside painted Land cells. */
export function buildCracksOverlay(
  source: Pick<MapProject, 'width' | 'height' | 'columns' | 'rows' | 'terrain'> & Partial<Pick<MapProject, 'cracks'>>,
): CracksOverlay | null {
  const { cracks, terrain, columns, rows, width, height } = source;
  if (!cracks || cracks.length !== columns * rows || terrain.length !== cracks.length) return null;
  const segments: number[] = [];
  for (let i = 0; i < cracks.length; i++) {
    if (cracks[i] !== 1 || terrain[i] !== TerrainCode.Land) continue;
    const col = i % columns, row = Math.floor(i / columns);
    const h = hash2(0x63726163, col, row);
    // Sparse branching strokes avoid a regular grid while retaining a fixed cost per painted cell.
    if (h % 3 !== 0) continue;
    const x = col * CELL_SIZE, y = row * CELL_SIZE;
    const w = Math.min(CELL_SIZE, width - x), t = Math.min(CELL_SIZE, height - y);
    const cx = x + w * (0.35 + ((h >>> 8) & 255) / 850);
    const cy = y + t * (0.35 + ((h >>> 16) & 255) / 850);
    segments.push(x + w * 0.1, y + t * 0.15, cx, cy,
      cx, cy, x + w * 0.9, y + t * 0.8,
      cx, cy, x + w * 0.2, y + t * 0.9);
  }
  return segments.length ? { segments: Float64Array.from(segments) } : null;
}
