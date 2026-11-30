import { TerrainCode } from './catalog';
import type { NormalizedWorldGenerationOptions } from './generation-options';
import { createNoise2D, fractalNoise2D } from './noise';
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
  const shorter = Math.min(columns, rows);
  const hills = createNoise2D(hash2(seed, 71, 0));
  const hillWarp = createNoise2D(hash2(seed, 75, 0));
  const spacing = Math.max(1, shorter / 256);
  const latticeColumns = Math.ceil(columns / spacing) + 1;
  const latticeRows = Math.ceil(rows / spacing) + 1;
  const heights = new Float64Array(latticeColumns * latticeRows);
  for (let y = 0; y < latticeRows; y++) {
    for (let x = 0; x < latticeColumns; x++) {
      const u = (x * spacing) / shorter,
        v = (y * spacing) / shorter;
      const wx =
        u + (fractalNoise2D(hillWarp, u * 24, v * 24, 2, 0.5) - 0.5) * 0.12;
      const wy =
        v +
        (fractalNoise2D(hillWarp, u * 24 + 31.7, v * 24 + 19.3, 2, 0.5) - 0.5) *
          0.12;
      heights[y * latticeColumns + x] =
        12000 +
        16000 *
          (fractalNoise2D(hills, wx * 8, wy * 8, 4, 0.55) * 0.35 +
            fractalNoise2D(hills, u * 64 + 31.7, v * 64 + 19.3, 2, 0.5) * 0.65);
    }
  }
  for (let r = 0; r < rows; r++) {
    const y = Math.floor(r / spacing),
      fy = r / spacing - y;
    for (let c = 0; c < columns; c++) {
      const i = r * columns + c;
      if (terrain[i] === TerrainCode.Land) {
        const x = Math.floor(c / spacing),
          fx = c / spacing - x;
        const j = y * latticeColumns + x;
        const top = heights[j] + (heights[j + 1] - heights[j]) * fx;
        const bottom =
          heights[j + latticeColumns] +
          (heights[j + latticeColumns + 1] - heights[j + latticeColumns]) * fx;
        field[i] = Math.floor(top + (bottom - top) * fy);
      }
    }
  }
  if (options.mountains === 'none') return field;

  const density =
    options.mountains === 'few' ? 2 : options.mountains === 'normal' ? 4 : 8;
  const random = createPrng(hash2(seed, 72, 0));
  const crests = createNoise2D(hash2(seed, 73, 0));
  const centres = createNoise2D(hash2(seed, 76, 0));
  const widths = createNoise2D(hash2(seed, 77, 0));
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
      shorter *
      ((options.mountains === 'few' ? 0.22 : 0.3) + random.next() * 0.18);
    const ridge: Ridge = {
      x: anchor % columns,
      y: Math.floor(anchor / columns),
      dx,
      dy,
      half: length / 2,
      width: Math.max(2, shorter * (0.012 + random.next() * 0.004)),
    };
    const stations = Math.ceil(ridge.half * 2) + 2;
    ridge.offsets = new Float64Array(stations);
    ridge.widths = new Float64Array(stations);
    ridge.envelope = 0;
    for (let s = 0; s < stations; s++) {
      const t = (s - ridge.half) / shorter;
      // Alternating seeded bends prevent the long flat stretches of value noise.
      const phase = t / 0.018 + n * 3.17;
      const knot = Math.floor(phase),
        fraction = phase - knot;
      const a =
        (knot % 2 === 0 ? 1 : -1) *
        (0.55 + (hash2(seed, n * 97 + 79, knot) / 4294967296) * 0.25);
      const b =
        ((knot + 1) % 2 === 0 ? 1 : -1) *
        (0.55 + (hash2(seed, n * 97 + 79, knot + 1) / 4294967296) * 0.25);
      const bend = a + (b - a) * fraction * fraction * (3 - 2 * fraction);
      ridge.offsets[s] =
        ridge.width *
        ((centres(t * 12 + n * 13.7, n * 7.31) - 0.5) * 1.5 + bend);
      ridge.widths[s] =
        ridge.width * (0.45 + widths(t * 48 + n * 23.1, n * 11.7) * 1.4);
      ridge.envelope = Math.max(
        ridge.envelope,
        Math.abs(ridge.offsets[s]) + ridge.widths[s],
      );
    }
    ridges.push(ridge);
    visitCorridor(ridge, columns, rows, (i, along, across) => {
      if (terrain[i] !== TerrainCode.Land) return;
      const taper = Math.min(
        1,
        (ridge.half - Math.abs(along)) / (ridge.half * 0.2),
      );
      const noise =
        1 - Math.abs(2 * crests((along / shorter) * 48 + n * 11, n * 7.31) - 1);
      const width = profile(ridge.widths, ridge, along, ridge.width);
      const height = Math.floor(
        24000 + (32000 + noise * 9000) * taper * (1 - across / width),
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
      const offset = profile(ridge.offsets, ridge, along, 0);
      const width = profile(ridge.widths, ridge, along, ridge.width);
      const slope =
        (profile(ridge.offsets, ridge, along + 1, 0) -
          profile(ridge.offsets, ridge, along - 1, 0)) /
        2;
      const norm = Math.sqrt(1 + slope * slope);
      const dx = (ridge.dx - ridge.dy * slope) / norm;
      const dy = (ridge.dy + ridge.dx * slope) / norm;
      const x = ridge.x + ridge.dx * along - ridge.dy * offset;
      const y = ridge.y + ridge.dy * along + ridge.dx * offset;
      // Intersections cannot provide a low crossing with raised, unmasked flanks.
      if (
        ridges.some(
          (other) => other !== ridge && inCorridor(other, x, y, width * 2),
        )
      )
        continue;
      const gap: Ridge = {
        x,
        y,
        dx: -dy,
        dy: dx,
        half: width * 1.25,
        width: Math.max(1.25, shorter * 0.005),
      };
      const leftX = Math.round(x - dx * gap.width * 3);
      const leftY = Math.round(y - dy * gap.width * 3);
      const rightX = Math.round(x + dx * gap.width * 3);
      const rightY = Math.round(y + dy * gap.width * 3);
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
  offsets?: Float64Array;
  widths?: Float64Array;
  envelope?: number;
}

function profile(
  values: Float64Array | undefined,
  ridge: Ridge,
  along: number,
  fallback: number,
): number {
  if (!values) return fallback;
  const station = Math.max(0, Math.min(values.length - 1, along + ridge.half));
  const i = Math.min(values.length - 2, Math.floor(station));
  return values[i] + (values[i + 1] - values[i]) * (station - i);
}

function inCorridor(
  ridge: Ridge,
  x: number,
  y: number,
  margin: number,
): boolean {
  const dx = x - ridge.x,
    dy = y - ridge.y;
  const along = dx * ridge.dx + dy * ridge.dy;
  return (
    Math.abs(along) < ridge.half + margin &&
    Math.abs(
      -dx * ridge.dy + dy * ridge.dx - profile(ridge.offsets, ridge, along, 0),
    ) <
      profile(ridge.widths, ridge, along, ridge.width) + margin
  );
}

function visitCorridor(
  ridge: Ridge,
  columns: number,
  rows: number,
  visit: (i: number, along: number, across: number) => void,
): void {
  const envelope = ridge.envelope ?? ridge.width;
  const extentX =
    Math.abs(ridge.dx) * ridge.half + Math.abs(ridge.dy) * envelope;
  const extentY =
    Math.abs(ridge.dy) * ridge.half + Math.abs(ridge.dx) * envelope;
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
      [-ridge.dy, dy * ridge.dx, envelope],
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
      const across = Math.abs(
        -dx * ridge.dy +
          dy * ridge.dx -
          profile(ridge.offsets, ridge, along, 0),
      );
      if (
        Math.abs(along) < ridge.half &&
        across < profile(ridge.widths, ridge, along, ridge.width)
      )
        visit(y * columns + x, along, across);
    }
  }
}
