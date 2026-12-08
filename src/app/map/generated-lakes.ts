import { TerrainCode } from './catalog';
import type { Lakes } from './generation-options';
import { createPrng, hash2 } from './prng';

/**
 * Keep naturally enclosed water, and carve small inland basins as requested.
 * The complete basin and a two-cell shore must fit inside existing Land.
 */
export function generateLakes(
  seed: number, terrain: Uint8Array, elevation: Uint16Array, columns: number, rows: number, lakes: Lakes,
): void {
  if (lakes === 'natural') return;
  if (lakes === 'none') {
    for (let i = 0; i < terrain.length; i++) {
      if (terrain[i] === TerrainCode.Water) terrain[i] = TerrainCode.Land;
    }
    return;
  }
  const across = Math.min(columns, rows);
  if (across < 11) return;
  const baseCount = lakes === 'few' ? 1 : lakes === 'some' ? 3 : 6;
  const mapScale = Math.sqrt(terrain.length / 49152);
  const target = Math.min(24, Math.max(1, Math.round(baseCount * mapScale)));
  const maxRadius = Math.min(30, Math.max(3, Math.round(across * 0.055)));
  const shore = 2;
  const random = createPrng(hash2(seed, 143, 0));
  const candidates: { col: number; row: number; rx: number; ry: number; turn: number; height: number }[] = [];
  for (let i = 0; i < Math.min(720, 72 * Math.max(1, Math.round(6 * mapScale))); i++) {
    const col = Math.floor(random.next() * columns);
    const row = Math.floor(random.next() * rows);
    const rx = Math.max(2, Math.floor(maxRadius * (0.45 + random.next() * 0.55)));
    const ry = Math.max(2, Math.floor(rx * (0.55 + random.next() * 0.45)));
    const turn = random.next() < 0.5 ? -1 : 1;
    if (terrain[row * columns + col] === TerrainCode.Land) {
      candidates.push({ col, row, rx, ry, turn, height: elevation[row * columns + col] });
    }
  }
  // Favor lower ground. Use the same candidate sequence at all densities.
  candidates.sort((a, b) => a.height - b.height);
  let placed = 0;
  for (const { col, row, rx, ry, turn } of candidates) {
    const left = col - rx - shore, right = col + rx + shore;
    const top = row - ry - shore, bottom = row + ry + shore;
    if (left < 1 || top < 1 || right >= columns - 1 || bottom >= rows - 1) continue;
    let intact = true;
    for (let y = top; y <= bottom && intact; y++) {
      for (let x = left; x <= right; x++) {
        if (terrain[y * columns + x] !== TerrainCode.Land) { intact = false; break; }
      }
    }
    if (!intact) continue;
    for (let dy = -ry; dy <= ry; dy++) {
      for (let dx = -rx; dx <= rx; dx++) {
        const x = dx / rx, y = dy / ry;
        // A broad basin with an angled inlet, in one connected footprint.
        if (x * x + (y + turn * 0.24 * x) ** 2 <= 0.85 ||
            (x - turn * 0.38) ** 2 * 3 + (y + 0.24) ** 2 * 2 <= 0.76) {
          terrain[(row + dy) * columns + col + dx] = TerrainCode.Water;
        }
      }
    }
    if (++placed >= target) break;
  }
}
