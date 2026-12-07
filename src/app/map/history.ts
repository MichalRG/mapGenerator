import { Brush, resolveCell, resolveWilds, resolveCracks } from './brush';
import { unionRect, type CellRect, type MapProject } from './map-project';
import { pruneCracks } from './cracks';
import { pruneWilds } from './wilds';

export const MAX_HISTORY = 100;

/** Only the cells a stroke changed, so history never holds full-raster snapshots. */
export interface EditPatch {
  indices: Uint32Array;
  terrainBefore: Uint8Array;
  terrainAfter: Uint8Array;
  biomeBefore: Uint8Array;
  biomeAfter: Uint8Array;
  /** The Wilds values before and after; present only when the edit changed some Wilds cell. */
  wildsBefore?: Uint8Array;
  wildsAfter?: Uint8Array;
  cracksBefore?: Uint8Array;
  cracksAfter?: Uint8Array;
  bounds: CellRect;
}

function cellRect(idx: number, columns: number): CellRect {
  const col = idx % columns;
  const row = Math.floor(idx / columns);
  return { minCol: col, minRow: row, maxCol: col, maxRow: row };
}

export class StrokeRecorder {
  // Packed (cracks << 24) | (terrain << 16) | (biome << 8) | wilds of each cell before the stroke first changed it.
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
      const w = this.project.wilds?.[idx] ?? 0;
      const c = this.project.cracks?.[idx] ?? 0;
      const next = resolveCell(brush, t, b);
      const nextWilds = resolveWilds(brush, next.terrain, w);
      const nextCracks = resolveCracks(brush, next.terrain, c);
      if (next.terrain === t && next.biome === b && nextWilds === w && nextCracks === c) continue;
      // An unmodified cell still holds its original value, so recording on first change suffices.
      if (!this.originals.has(idx)) this.originals.set(idx, (c << 24) | (t << 16) | (b << 8) | w);
      terrain[idx] = next.terrain;
      biome[idx] = next.biome;
      if (nextWilds !== w) (this.project.wilds ??= new Uint8Array(terrain.length))[idx] = nextWilds;
      if (nextCracks !== c) (this.project.cracks ??= new Uint8Array(terrain.length))[idx] = nextCracks;
      changed?.push(idx);
      rect = unionRect(rect, cellRect(idx, columns));
    }
    return rect;
  }

  finish(): EditPatch | null {
    this.finished = true;
    const { terrain, biome, columns } = this.project;
    const wilds = this.project.wilds;
    const changed: number[] = [];
    let wildsChanged = false;
    let cracksChanged = false;
    for (const [idx, packed] of this.originals) {
      const w = wilds?.[idx] ?? 0;
      const c = this.project.cracks?.[idx] ?? 0;
      if (((c << 24) | (terrain[idx] << 16) | (biome[idx] << 8) | w) !== packed) changed.push(idx);
      if ((packed & 0xff) !== w) wildsChanged = true;
      if ((packed >>> 24) !== c) cracksChanged = true;
    }
    pruneWilds(this.project);
    pruneCracks(this.project);
    if (changed.length === 0) return null;
    changed.sort((a, b) => a - b);

    const n = changed.length;
    const patch: EditPatch = {
      indices: new Uint32Array(changed),
      terrainBefore: new Uint8Array(n),
      terrainAfter: new Uint8Array(n),
      biomeBefore: new Uint8Array(n),
      biomeAfter: new Uint8Array(n),
      ...(cracksChanged ? { cracksBefore: new Uint8Array(n), cracksAfter: new Uint8Array(n) } : {}),
      ...(wildsChanged ? { wildsBefore: new Uint8Array(n), wildsAfter: new Uint8Array(n) } : {}),
      bounds: { minCol: 0, minRow: 0, maxCol: 0, maxRow: 0 },
    };
    let rect: CellRect | null = null;
    for (let i = 0; i < n; i++) {
      const idx = changed[i];
      const packed = this.originals.get(idx)!;
      patch.terrainBefore[i] = (packed >> 16) & 0xff;
      patch.biomeBefore[i] = (packed >> 8) & 0xff;
      patch.terrainAfter[i] = terrain[idx];
      patch.biomeAfter[i] = biome[idx];
      if (patch.wildsBefore && patch.wildsAfter) {
        patch.wildsBefore[i] = packed & 0xff;
        patch.wildsAfter[i] = wilds?.[idx] ?? 0;
      }
      if (patch.cracksBefore && patch.cracksAfter) {
        patch.cracksBefore[i] = packed >>> 24;
        patch.cracksAfter[i] = this.project.cracks?.[idx] ?? 0;
      }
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
  const wildsValues = direction === 'undo' ? patch.wildsBefore : patch.wildsAfter;
  if (wildsValues) {
    const wilds = (project.wilds ??= new Uint8Array(project.terrain.length));
    for (let i = 0; i < patch.indices.length; i++) wilds[patch.indices[i]] = wildsValues[i];
    pruneWilds(project);
  }
  const cracksValues = direction === 'undo' ? patch.cracksBefore : patch.cracksAfter;
  if (cracksValues) {
    const cracks = (project.cracks ??= new Uint8Array(project.terrain.length));
    for (let i = 0; i < patch.indices.length; i++) cracks[patch.indices[i]] = cracksValues[i];
    pruneCracks(project);
  }
  return patch.bounds;
}
