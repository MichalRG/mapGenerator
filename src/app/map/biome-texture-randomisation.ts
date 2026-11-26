import type { BiomeTextureTile } from './biome-textures';
import { hash2 } from './prng';

export function buildRandomisedBiomeTile(
  source: BiomeTextureTile,
  seed: number,
): BiomeTextureTile & {
  readonly repeatWidth: number;
  readonly repeatHeight: number;
} {
  const repeatWidth = source.width * 4,
    repeatHeight = source.height * 4;
  const width = Math.min(512, repeatWidth),
    height = Math.min(512, repeatHeight);
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const gx = (x * 4) / width,
        gy = (y * 4) / height;
      const px =
        (x * repeatWidth) / width + phase(gx, gy, seed) * source.width * 0.8;
      const py =
        (y * repeatHeight) / height +
        phase(gx, gy, seed ^ 0x71ac) * source.height * 0.8;
      const sx = Math.floor(px),
        sy = Math.floor(py);
      const fx = px - sx,
        fy = py - sy;
      const rgba = [0, 0, 0, 0];
      for (let dy = 0; dy <= 1; dy++)
        for (let dx = 0; dx <= 1; dx++) {
          const weight = (dx ? fx : 1 - fx) * (dy ? fy : 1 - fy);
          const i =
            (wrap(sy + dy, source.height) * source.width +
              wrap(sx + dx, source.width)) *
            4;
          const alpha = source.data[i + 3] * weight;
          rgba[3] += alpha;
          for (let c = 0; c < 3; c++) rgba[c] += source.data[i + c] * alpha;
        }
      const i = (y * width + x) * 4;
      for (let c = 0; c < 3; c++) data[i + c] = rgba[3] ? rgba[c] / rgba[3] : 0;
      data[i + 3] = rgba[3];
    }
  }
  return { width, height, data, repeatWidth, repeatHeight };
}

function wrap(value: number, size: number): number {
  return ((value % size) + size) % size;
}

function phase(x: number, y: number, seed: number): number {
  const col = Math.floor(x),
    row = Math.floor(y);
  const smooth = (t: number) => t * t * (3 - 2 * t);
  const u = smooth(x - col),
    v = smooth(y - row);
  const at = (dx: number, dy: number) =>
    hash2(seed, wrap(col + dx, 4), wrap(row + dy, 4)) / 4294967296;
  return (
    (at(0, 0) * (1 - u) + at(1, 0) * u) * (1 - v) +
    (at(0, 1) * (1 - u) + at(1, 1) * u) * v
  );
}
