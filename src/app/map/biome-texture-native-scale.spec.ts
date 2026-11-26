import { buildRandomisedBiomeTile } from './biome-texture-randomisation';
import {
  buildBiomeTextureTiles,
  type BiomeTextureTile,
} from './biome-textures';
import { BiomeCode } from './catalog';
import { MAX_TEXTURE_DIMENSION, textureSizeOk } from './textures';

function pixels(
  width: number,
  height: number,
  at: (x: number, y: number) => readonly number[],
): BiomeTextureTile {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) data.set(at(x, y), (y * width + x) * 4);
  return { width, height, data };
}

function offset(tile: BiomeTextureTile, x: number, y: number): number {
  const wrap = (value: number, size: number) => ((value % size) + size) % size;
  return (wrap(y, tile.height) * tile.width + wrap(x, tile.width)) * 4;
}

function patch(tile: BiomeTextureTile, x: number, y: number): string {
  const values: number[] = [];
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++) {
      const i = offset(tile, x + dx, y + dy);
      for (let c = 0; c < 4; c++) values.push(tile.data[i + c]);
    }
  return values.join(',');
}

function sourcePatches(source: BiomeTextureTile): ReadonlySet<string> {
  const result = new Set<string>();
  for (let y = 0; y < source.height; y++)
    for (let x = 0; x < source.width; x++) result.add(patch(source, x, y));
  return result;
}

function edgeEnergy(
  tile: BiomeTextureTile,
  left: number,
  top: number,
  right: number,
  bottom: number,
  dx: number,
  dy: number,
): number {
  let total = 0;
  let count = 0;
  for (let y = top; y < bottom - dy; y++)
    for (let x = left; x < right - dx; x++) {
      const a = offset(tile, x, y);
      const b = offset(tile, x + dx, y + dy);
      for (let c = 0; c < 3; c++) {
        total += (tile.data[a + c] - tile.data[b + c]) ** 2;
        count++;
      }
    }
  return total / count;
}

// Each region must contain intact neighborhoods; sharp joins cannot pay for blurred interiors.
function expectNativeInteriors(
  source: BiomeTextureTile,
  tile: BiomeTextureTile,
): void {
  const unchanged = sourcePatches(source);
  const nativeFractions: number[] = [];
  const contrastRatios: number[] = [];
  for (let row = 0; row < 3; row++)
    for (let col = 0; col < 3; col++) {
      const left = Math.floor((col * tile.width) / 3);
      const right = Math.floor(((col + 1) * tile.width) / 3);
      const top = Math.floor((row * tile.height) / 3);
      const bottom = Math.floor(((row + 1) * tile.height) / 3);
      let matches = 0;
      let samples = 0;
      for (let y = top + 1; y < bottom - 1; y += 2)
        for (let x = left + 1; x < right - 1; x += 2) {
          matches += Number(unchanged.has(patch(tile, x, y)));
          samples++;
        }
      expect(samples).toBeGreaterThan(0);
      nativeFractions.push(matches / samples);
      for (const [dx, dy] of [
        [1, 0],
        [0, 1],
      ]) {
        const original = edgeEnergy(
          source,
          0,
          0,
          source.width,
          source.height,
          dx,
          dy,
        );
        expect(original).toBeGreaterThan(0);
        const ratio =
          edgeEnergy(tile, left, top, right, bottom, dx, dy) / original;
        contrastRatios.push(ratio);
      }
    }
  expect(
    Math.min(...nativeFractions),
    `native neighborhood fractions by region: ${nativeFractions.join(', ')}`,
  ).toBeGreaterThan(0.55);
  expect(
    Math.min(...contrastRatios),
    `minimum directional contrast across individual regions`,
  ).toBeGreaterThan(0.6);
  expect(
    Math.max(...contrastRatios),
    `maximum directional contrast across individual regions`,
  ).toBeLessThan(1.5);
}

function fineDetail(width: number, height: number): BiomeTextureTile {
  return pixels(width, height, (x, y) => [
    x % 5 < 2 ? 31 : 211,
    y % 7 < 3 ? 47 : 193,
    (Math.imul(x + 1, 73) ^ Math.imul(y + 1, 151)) & 255,
    255,
  ]);
}

function variesAt(tile: BiomeTextureTile, dx: number, dy: number): boolean {
  for (
    let y = 0;
    y < tile.height;
    y += Math.max(1, Math.floor(tile.height / 31))
  )
    for (
      let x = 0;
      x < tile.width;
      x += Math.max(1, Math.floor(tile.width / 37))
    ) {
      const a = offset(tile, x, y);
      const b = offset(tile, x + dx, y + dy);
      for (let c = 0; c < 4; c++)
        if (tile.data[a + c] !== tile.data[b + c]) return true;
    }
  return false;
}

function expectSkinnyNative(source: BiomeTextureTile): void {
  expect(textureSizeOk(source.width, source.height)).toBe(true);
  const tile = buildRandomisedBiomeTile(source, 1831);
  const vertical = source.width === 1;
  const length = vertical ? tile.height : tile.width;
  const unchanged = sourcePatches(source);
  let matches = 0;
  for (let t = 0; t < length; t++)
    matches += Number(
      unchanged.has(patch(tile, vertical ? 0 : t, vertical ? t : 0)),
    );
  expect(
    matches / length,
    'one-pixel axes must not widen or filter the motif',
  ).toBeGreaterThan(0.7);
  expect(
    variesAt(tile, vertical ? 0 : source.width, vertical ? source.height : 0),
  ).toBe(true);
  expect(tile.data.length).toBe(tile.width * tile.height * 4);
}

describe('X1 native-scale biome randomisation', () => {
  it('X1 Grass retains native neighborhoods and edge contrast throughout the repeat', () => {
    const source = buildBiomeTextureTiles('coloured').get(BiomeCode.Grass)!;
    expectNativeInteriors(source, source);
    expectNativeInteriors(source, buildRandomisedBiomeTile(source, 1831));
  });

  it('X1 rectangular fine-detail PNG pixels retain spacing contrast and orientation above 128 pixels', () => {
    const grass = buildBiomeTextureTiles('coloured').get(BiomeCode.Grass)!;
    const source = fineDetail(
      grass.width * 2 + 1,
      Math.floor(grass.height / 2) - 1,
    );
    expect(textureSizeOk(source.width, source.height)).toBe(true);
    expectNativeInteriors(source, source);
    expectNativeInteriors(source, buildRandomisedBiomeTile(source, 1858));
  });

  it('X1 asymmetric native repeats vary on both usable axes deterministically without mutating their source', () => {
    const source = fineDetail(73, 59);
    const before = source.data.slice();
    const tile = buildRandomisedBiomeTile(source, 1858);
    const again = buildRandomisedBiomeTile(source, 1858);
    expect(tile.data).toEqual(again.data);
    expect([tile.width, tile.height]).toEqual([again.width, again.height]);
    expect(source.data).toEqual(before);
    expect(variesAt(tile, source.width, 0)).toBe(true);
    expect(variesAt(tile, 0, source.height)).toBe(true);
  });

  it('X1 transparent mismatched PNG edges wrap without outlier joins or hidden RGB contamination', () => {
    const source = pixels(89, 61, (x, y) =>
      x < 30 && y < 25 ? [255, 0, 255, 0] : [43, 121, 67, 173],
    );
    const tile = buildRandomisedBiomeTile(source, 1858);
    let unchangedVisible = 0;
    let transparent = 0;
    for (let i = 0; i < tile.data.length; i += 4) {
      transparent += Number(tile.data[i + 3] === 0);
      unchangedVisible += Number(tile.data[i + 3] === 173);
      if (tile.data[i + 3] > 8)
        expect(Array.from(tile.data.slice(i, i + 3))).toEqual([43, 121, 67]);
    }
    expect(transparent).toBeGreaterThan(0);
    expect(unchangedVisible / (tile.width * tile.height)).toBeGreaterThan(0.5);
    for (const horizontal of [true, false]) {
      const length = horizontal ? tile.width : tile.height;
      const cross = horizontal ? tile.height : tile.width;
      const differences = Array.from({ length }, (_, k) => {
        let total = 0;
        for (let t = 0; t < cross; t++) {
          const a = offset(tile, horizontal ? k : t, horizontal ? t : k);
          const b = offset(
            tile,
            horizontal ? k + 1 : t,
            horizontal ? t : k + 1,
          );
          for (let c = 0; c < 4; c++) {
            const value = (i: number) =>
              c === 3
                ? tile.data[i + c]
                : (tile.data[i + c] * tile.data[i + 3]) / 255;
            total += Math.abs(value(a) - value(b));
          }
        }
        return total / (cross * 4);
      });
      expect(differences.at(-1)!).toBeLessThanOrEqual(
        Math.max(...differences.slice(0, -1)) * 1.5 + 1,
      );
    }
  });

  it('X1 maximum-size PNG pixels retain native detail without a downsampled repeat', () => {
    const source = pixels(
      MAX_TEXTURE_DIMENSION,
      MAX_TEXTURE_DIMENSION,
      (x, y) => [x % 5 < 2 ? 31 : 211, y % 7 < 3 ? 47 : 193, 91, 255],
    );
    expect(textureSizeOk(source.width, source.height)).toBe(true);
    const tile = buildRandomisedBiomeTile(source, 1858);
    expect(tile.width).toBeGreaterThanOrEqual(source.width);
    expect(tile.height).toBeGreaterThanOrEqual(source.height);
    expect(tile.data.length).toBe(tile.width * tile.height * 4);
    for (let row = 0; row < 3; row++)
      for (let col = 0; col < 3; col++) {
        let intact = 0;
        let count = 0;
        for (
          let y = Math.floor((row * tile.height) / 3);
          y < ((row + 1) * tile.height) / 3;
          y += 7
        )
          for (
            let x = Math.floor((col * tile.width) / 3);
            x < ((col + 1) * tile.width) / 3;
            x += 5
          ) {
            const i = offset(tile, x, y);
            intact += Number(
              (tile.data[i] === 31 || tile.data[i] === 211) &&
                (tile.data[i + 1] === 47 || tile.data[i + 1] === 193) &&
                tile.data[i + 2] === 91 &&
                tile.data[i + 3] === 255,
            );
            count++;
          }
        expect(
          intact / count,
          `native detail in maximum-size region ${col},${row}`,
        ).toBeGreaterThan(0.8);
      }
    expect(variesAt(tile, source.width, 0)).toBe(true);
    expect(variesAt(tile, 0, source.height)).toBe(true);
  });

  it('X1 one-pixel-wide PNGs retain sharp samples and variation along their height', () => {
    expectSkinnyNative(fineDetail(1, 173));
  });

  it('X1 one-pixel-high PNGs retain sharp samples and variation along their width', () => {
    expectSkinnyNative(fineDetail(173, 1));
  });

  it('X1 a single translucent pixel remains drawable with unchanged colour and alpha', () => {
    const source = pixels(1, 1, () => [43, 121, 67, 173]);
    const tile = buildRandomisedBiomeTile(source, 1858);
    expect(tile.width).toBeGreaterThan(0);
    expect(tile.height).toBeGreaterThan(0);
    expect(tile.data.length).toBe(tile.width * tile.height * 4);
    for (let i = 0; i < tile.data.length; i += 4)
      expect(Array.from(tile.data.slice(i, i + 4))).toEqual(
        Array.from(source.data),
      );
  });
});
