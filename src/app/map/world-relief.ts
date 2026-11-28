import { TerrainCode } from './catalog';
import type { NormalizedWorldGenerationOptions } from './generation-options';
import { createNoise2D } from './noise';
import { createPrng, hash2 } from './prng';

export const WORLD_MOUNTAIN_MIN = 40000;

export function buildWorldRelief(
  seed: number,
  terrain: Uint8Array,
  columns: number,
  rows: number,
  options: Pick<
    NormalizedWorldGenerationOptions,
    'mountains' | 'mountainPasses'
  >,
): Uint16Array {
  const field = new Uint16Array(terrain.length);
  const longer = Math.max(columns, rows);
  const hills = createNoise2D(hash2(seed, 71, 0));
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) {
      const i = r * columns + c;
      if (terrain[i] === TerrainCode.Land) {
        field[i] = Math.floor(
          12000 + 16000 * hills((c / longer) * 4, (r / longer) * 4),
        );
      }
    }
  }
  if (options.mountains === 'none') return field;

  const density =
    options.mountains === 'few' ? 2 : options.mountains === 'normal' ? 4 : 8;
  const random = createPrng(hash2(seed, 72, 0));
  const crests = createNoise2D(hash2(seed, 73, 0));
  const ridges: Ridge[] = [];
  for (let n = 0; n < density; n++) {
    let anchor = -1;
    for (let attempt = 0; attempt < 256; attempt++) {
      const i = Math.floor(random.next() * terrain.length);
      if (terrain[i] === TerrainCode.Land) {
        anchor = i;
        break;
      }
    }
    if (anchor < 0) continue;
    let dx = random.next() * 2 - 1;
    let dy = random.next() * 2 - 1;
    const norm = Math.sqrt(dx * dx + dy * dy);
    if (norm < 0.000001) {
      dx = 1;
      dy = 0;
    } else {
      dx /= norm;
      dy /= norm;
    }
    const length =
      longer *
      ((options.mountains === 'few' ? 0.22 : 0.3) + random.next() * 0.18);
    const ridge: Ridge = {
      x: anchor % columns,
      y: Math.floor(anchor / columns),
      dx,
      dy,
      half: length / 2,
      width: Math.max(2, longer * (0.009 + random.next() * 0.003)),
    };
    ridges.push(ridge);
    visitCorridor(ridge, columns, rows, (i, along, across) => {
      if (terrain[i] !== TerrainCode.Land) return;
      const taper = Math.min(
        1,
        (ridge.half - Math.abs(along)) / (ridge.half * 0.2),
      );
      const noise =
        1 - Math.abs(2 * crests((along / longer) * 48 + n * 11, n * 7.31) - 1);
      const height = Math.floor(
        24000 + (32000 + noise * 9000) * taper * (1 - across / ridge.width),
      );
      if (height > field[i]) field[i] = height;
    });
  }

  if (options.mountainPasses === 'none') return field;
  const passes = createPrng(hash2(seed, 74, 0));
  const count = options.mountainPasses === 'some' ? 1 : 3;
  for (const ridge of ridges) {
    const phase = passes.next() * 0.12 - 0.06;
    for (let p = 0; p < count; p++) {
      const along = ridge.half * ((p - (count - 1) / 2) * 0.55 + phase);
      const x = ridge.x + ridge.dx * along;
      const y = ridge.y + ridge.dy * along;
      // Intersections cannot provide a low crossing with raised, unmasked flanks.
      if (
        ridges.some(
          (other) =>
            other !== ridge && inCorridor(other, x, y, ridge.width * 2),
        )
      )
        continue;
      const gap: Ridge = {
        x,
        y,
        dx: -ridge.dy,
        dy: ridge.dx,
        half: ridge.width * 1.25,
        width: Math.max(1.25, longer * 0.005),
      };
      const leftX = Math.round(x - ridge.dx * gap.width * 3);
      const leftY = Math.round(y - ridge.dy * gap.width * 3);
      const rightX = Math.round(x + ridge.dx * gap.width * 3);
      const rightY = Math.round(y + ridge.dy * gap.width * 3);
      if (
        leftX < 0 ||
        leftX >= columns ||
        rightX < 0 ||
        rightX >= columns ||
        leftY < 0 ||
        leftY >= rows ||
        rightY < 0 ||
        rightY >= rows
      )
        continue;
      const left = leftY * columns + leftX;
      const right = rightY * columns + rightX;
      if (
        field[left] < WORLD_MOUNTAIN_MIN ||
        field[right] < WORLD_MOUNTAIN_MIN ||
        terrain[left] !== TerrainCode.Land ||
        terrain[right] !== TerrainCode.Land
      )
        continue;
      visitCorridor(gap, columns, rows, (i, _along, across) => {
        if (terrain[i] !== TerrainCode.Land) return;
        const ceiling = Math.floor(28000 + 16000 * (across / gap.width));
        field[i] = Math.min(field[i], ceiling);
      });
    }
  }
  return field;
}

interface Ridge {
  x: number;
  y: number;
  dx: number;
  dy: number;
  half: number;
  width: number;
}

function inCorridor(
  ridge: Ridge,
  x: number,
  y: number,
  margin: number,
): boolean {
  const dx = x - ridge.x,
    dy = y - ridge.y;
  return (
    Math.abs(dx * ridge.dx + dy * ridge.dy) < ridge.half + margin &&
    Math.abs(-dx * ridge.dy + dy * ridge.dx) < ridge.width + margin
  );
}

function visitCorridor(
  ridge: Ridge,
  columns: number,
  rows: number,
  visit: (i: number, along: number, across: number) => void,
): void {
  const extentX =
    Math.abs(ridge.dx) * ridge.half + Math.abs(ridge.dy) * ridge.width;
  const extentY =
    Math.abs(ridge.dy) * ridge.half + Math.abs(ridge.dx) * ridge.width;
  const minX = Math.max(0, Math.floor(ridge.x - extentX));
  const maxX = Math.min(columns - 1, Math.ceil(ridge.x + extentX));
  const minY = Math.max(0, Math.floor(ridge.y - extentY));
  const maxY = Math.min(rows - 1, Math.ceil(ridge.y + extentY));
  for (let y = minY; y <= maxY; y++) {
    let rowMin = minX;
    let rowMax = maxX;
    const dy = y - ridge.y;
    // Clip each scanline to both projections, avoiding the empty corners of a diagonal ridge.
    for (const [coefficient, offset, limit] of [
      [ridge.dx, dy * ridge.dy, ridge.half],
      [-ridge.dy, dy * ridge.dx, ridge.width],
    ]) {
      if (coefficient === 0) {
        if (Math.abs(offset) >= limit) rowMax = -1;
        continue;
      }
      const a = ridge.x + (-limit - offset) / coefficient;
      const b = ridge.x + (limit - offset) / coefficient;
      rowMin = Math.max(rowMin, Math.ceil(Math.min(a, b)));
      rowMax = Math.min(rowMax, Math.floor(Math.max(a, b)));
    }
    for (let x = rowMin; x <= rowMax; x++) {
      const dx = x - ridge.x,
        dy = y - ridge.y;
      const along = dx * ridge.dx + dy * ridge.dy;
      const across = Math.abs(-dx * ridge.dy + dy * ridge.dx);
      if (Math.abs(along) < ridge.half && across < ridge.width)
        visit(y * columns + x, along, across);
    }
  }
}
