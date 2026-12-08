import { distanceToSegment, type Point } from './coordinates';
import { TerrainCode } from './catalog';
import { CELL_SIZE } from './map-project';
import type { GeneratedRiver } from './paths';
import { SYMBOL_DESIGN_SIZE } from './symbols';

export type DecorationClearance = (symbol: Point & { readonly scale: number }) => boolean;

const BUCKET_SIZE = 64;
const footprintRadius = (scale: number): number => SYMBOL_DESIGN_SIZE * scale / Math.sqrt(2);

/** Checks the full design box and river width, including segments between river points. */
export function riverDecorationClearance(rivers: readonly GeneratedRiver[]): DecorationClearance {
  if (!rivers.length) return () => true;
  const buckets = new Map<string, { a: Point; b: Point; radius: number }[]>();
  const bucket = (position: number) => Math.floor(position / BUCKET_SIZE);
  for (const river of rivers) {
    const radius = river.width / 2 + 1;
    for (let i = 1; i < river.points.length; i++) {
      const a = river.points[i - 1], b = river.points[i];
      const segment = { a, b, radius };
      for (let y = bucket(Math.min(a.y, b.y) - radius); y <= bucket(Math.max(a.y, b.y) + radius); y++) {
        for (let x = bucket(Math.min(a.x, b.x) - radius); x <= bucket(Math.max(a.x, b.x) + radius); x++) {
          const key = `${x},${y}`;
          const list = buckets.get(key);
          if (list) list.push(segment);
          else buckets.set(key, [segment]);
        }
      }
    }
  }
  return (symbol) => {
    // The circumscribed radius also covers asymmetric and isometric artwork within the box.
    const radius = footprintRadius(symbol.scale);
    for (let y = bucket(symbol.y - radius); y <= bucket(symbol.y + radius); y++) {
      for (let x = bucket(symbol.x - radius); x <= bucket(symbol.x + radius); x++) {
        for (const segment of buckets.get(`${x},${y}`) ?? []) {
          if (distanceToSegment(symbol, segment.a, segment.b) < radius + segment.radius) return false;
        }
      }
    }
    return true;
  };
}

/** Leave open water visible even when the symbol center is safely on land. */
export function lakeDecorationClearance(
  terrain: Uint8Array, columns: number, rows: number,
): DecorationClearance {
  if (!terrain.includes(TerrainCode.Water)) return () => true;
  return ({ x, y, scale }) => {
    const radius = footprintRadius(scale);
    const left = Math.max(0, Math.floor((x - radius) / CELL_SIZE));
    const right = Math.min(columns - 1, Math.floor((x + radius) / CELL_SIZE));
    const top = Math.max(0, Math.floor((y - radius) / CELL_SIZE));
    const bottom = Math.min(rows - 1, Math.floor((y + radius) / CELL_SIZE));
    for (let row = top; row <= bottom; row++) {
      for (let col = left; col <= right; col++) {
        if (terrain[row * columns + col] !== TerrainCode.Water) continue;
        const dx = Math.max(col * CELL_SIZE - x, 0, x - (col + 1) * CELL_SIZE);
        const dy = Math.max(row * CELL_SIZE - y, 0, y - (row + 1) * CELL_SIZE);
        if (dx * dx + dy * dy < radius * radius) return false;
      }
    }
    return true;
  };
}
