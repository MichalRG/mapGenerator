import type { BiomeTextureTile } from './biome-textures';
import { hash2 } from './prng';

export function buildRandomisedBiomeTile(
  source: BiomeTextureTile,
  seed: number,
): BiomeTextureTile & { readonly data: Uint8ClampedArray<ArrayBuffer> } {
  const horizontal = copyAxis(source.width, seed);
  const vertical = copyAxis(source.height, seed ^ 0x71ac);
  const width = horizontal.length;
  const height = vertical.length;
  const data = new Uint8ClampedArray(width * height * 4);
  const stride = horizontal.findIndex(([sample]) => sample.copy === 1);
  // Stagger by a native copy stride, not an arbitrary phase that exposes horizontal bands.
  // Short rows cannot fit two ramps and a native interior: keep their phase continuous.
  const shifts = [
    0,
    source.width < 32 || source.height < 32
      ? 0
      : hash2(seed, 1, 17) % 2
        ? stride
        : width - stride,
  ];
  for (let y = 0; y < height; y++) {
    const rows = vertical[y];
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const columns = horizontal[(x + shifts[rows[0].copy]) % width];
      if (rows.length === 1 && columns.length === 1) {
        const at = (rows[0].pixel * source.width + columns[0].pixel) * 4;
        for (let c = 0; c < 4; c++) data[i + c] = source.data[at + c];
        continue;
      }
      let red = 0,
        green = 0,
        blue = 0,
        alpha = 0;
      for (const row of rows) {
        const columns = horizontal[(x + shifts[row.copy]) % width];
        for (const column of columns) {
          const at = (row.pixel * source.width + column.pixel) * 4;
          const weight = row.weight * column.weight;
          const opacity = source.data[at + 3] * weight;
          alpha += opacity;
          red += source.data[at] * opacity;
          green += source.data[at + 1] * opacity;
          blue += source.data[at + 2] * opacity;
        }
      }
      data[i] = alpha ? red / alpha : 0;
      data[i + 1] = alpha ? green / alpha : 0;
      data[i + 2] = alpha ? blue / alpha : 0;
      data[i + 3] = alpha;
    }
  }
  return { width, height, data };
}

interface CopySample {
  readonly pixel: number;
  readonly copy: number;
  readonly weight: number;
}

function copyAxis(
  size: number,
  seed: number,
): readonly (readonly CopySample[])[] {
  if (size === 1) return [[{ pixel: 0, copy: 0, weight: 1 }]];
  const band = Math.min(8, Math.max(4, Math.floor(size / 24)));
  const first = size < 32 ? 1 : band - (band > 4 ? hash2(seed, 0, 0) % 2 : 0);
  // Unequal joins break the short repeat without rescaling either copy.
  const second = size < 32 ? 0 : first === 8 ? 7 : first + 1;
  const step = size - second;
  const length = size * 2 - first - second;
  return Array.from({ length }, (_, t): readonly CopySample[] => {
    const copy = t < step ? 0 : 1;
    const pixel = copy === 0 ? t : t - step;
    const overlap = copy === 0 ? first : second;
    if (pixel >= overlap) return [{ pixel, copy, weight: 1 }];
    const weight = (pixel + 0.5) / overlap;
    return [
      { pixel, copy, weight },
      { pixel: size - overlap + pixel, copy: 1 - copy, weight: 1 - weight },
    ];
  });
}
