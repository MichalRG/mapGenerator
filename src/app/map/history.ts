import { Brush, resolveCell } from './brush';
import { unionRect, type CellRect, type MapProject } from './map-project';

export const MAX_HISTORY = 100;

/** Only the cells a stroke changed, so history never holds full-raster snapshots. */
export interface EditPatch {
  indices: Uint32Array;
  terrainBefore: Uint8Array;
  terrainAfter: Uint8Array;
  biomeBefore: Uint8Array;
  biomeAfter: Uint8Array;
  bounds: CellRect;
}

function cellRect(idx: number, columns: number): CellRect {
  const col = idx % columns;
  const row = Math.floor(idx / columns);
  return { minCol: col, minRow: row, maxCol: col, maxRow: row };
}

export class StrokeRecorder {
  // Packed (terrain << 8) | biome of each cell before the stroke first changed it.
  private readonly originals = new Map<number, number>();
  private finished = false;

  constructor(private readonly project: MapProject) {}

  paint(brush: Brush, indices: Iterable<number>, changed?: number[]): CellRect | null {
    if (this.finished) return null;
    const { terrain, biome, columns } = this.project;
    let rect: CellRect | null = null;
    for (const idx of indices) {
      if (!Number.isInteger(idx) || idx < 0 || idx >= terrain.length) continue;
      const t = terrain[idx];
      const b = biome[idx];
      const next = resolveCell(brush, t, b);
      if (next.terrain === t && next.biome === b) continue;
      // An unmodified cell still holds its original value, so recording on first change suffices.
      if (!this.originals.has(idx)) this.originals.set(idx, (t << 8) | b);
      terrain[idx] = next.terrain;
      biome[idx] = next.biome;
      changed?.push(idx);
      rect = unionRect(rect, cellRect(idx, columns));
    }
    return rect;
  }

  finish(): EditPatch | null {
    this.finished = true;
    const { terrain, biome, columns } = this.project;
    const changed: number[] = [];
    for (const [idx, packed] of this.originals) {
      if (((terrain[idx] << 8) | biome[idx]) !== packed) changed.push(idx);
    }
    if (changed.length === 0) return null;
    changed.sort((a, b) => a - b);

    const n = changed.length;
    const patch: EditPatch = {
      indices: new Uint32Array(changed),
      terrainBefore: new Uint8Array(n),
      terrainAfter: new Uint8Array(n),
      biomeBefore: new Uint8Array(n),
      biomeAfter: new Uint8Array(n),
      bounds: { minCol: 0, minRow: 0, maxCol: 0, maxRow: 0 },
    };
    let rect: CellRect | null = null;
    for (let i = 0; i < n; i++) {
      const idx = changed[i];
      const packed = this.originals.get(idx)!;
      patch.terrainBefore[i] = packed >> 8;
      patch.biomeBefore[i] = packed & 0xff;
      patch.terrainAfter[i] = terrain[idx];
      patch.biomeAfter[i] = biome[idx];
      rect = unionRect(rect, cellRect(idx, columns));
    }
    patch.bounds = rect!;
    return patch;
  }
}

export function applyPatch(
  project: MapProject,
  patch: EditPatch,
  direction: 'undo' | 'redo',
): CellRect {
  const terrainValues = direction === 'undo' ? patch.terrainBefore : patch.terrainAfter;
  const biomeValues = direction === 'undo' ? patch.biomeBefore : patch.biomeAfter;
  for (let i = 0; i < patch.indices.length; i++) {
    const idx = patch.indices[i];
    project.terrain[idx] = terrainValues[i];
    project.biome[idx] = biomeValues[i];
  }
  return patch.bounds;
}

export class EditHistory {
  private readonly maxEntries: number;
  private readonly undoStack: EditPatch[] = [];
  private readonly redoStack: EditPatch[] = [];

  constructor(maxEntries = MAX_HISTORY) {
    this.maxEntries = Number.isFinite(maxEntries) ? Math.max(1, Math.floor(maxEntries)) : MAX_HISTORY;
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  get undoSize(): number {
    return this.undoStack.length;
  }

  get redoSize(): number {
    return this.redoStack.length;
  }

  push(patch: EditPatch): void {
    this.undoStack.push(patch);
    this.redoStack.length = 0;
    while (this.undoStack.length > this.maxEntries) {
      this.undoStack.shift();
    }
  }

  undo(project: MapProject): CellRect | null {
    const patch = this.undoStack.pop();
    if (!patch) return null;
    this.redoStack.push(patch);
    return applyPatch(project, patch, 'undo');
  }

  redo(project: MapProject): CellRect | null {
    const patch = this.redoStack.pop();
    if (!patch) return null;
    this.undoStack.push(patch);
    return applyPatch(project, patch, 'redo');
  }
}
