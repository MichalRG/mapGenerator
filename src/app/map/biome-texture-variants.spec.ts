/// <reference types="node" />
import { createHash } from 'node:crypto';
import { BIOME_TYPES, BiomeCode, TerrainCode } from './catalog';
import {
  buildBiomeTextureTiles,
  type BiomeTextureTile,
} from './biome-textures';
import { MAP_THEMES, mapThemePalette, type MapTheme } from './themes';

const build: (
  theme: MapTheme,
  variant?: 1 | 2 | 3,
) => ReadonlyMap<BiomeCode, BiomeTextureTile> = buildBiomeTextureTiles;
const digest = (data: Uint8ClampedArray) =>
  createHash('sha256').update(data).digest('hex');

// Captured from 5bdf44c6ab055cc4ef20dea93a8b6c87bc261392 before production edits.
const legacy = {
  coloured: [
    'dfb4035a377bddfac0cbe01b361fa3956d1dc3be46b104c2ca03a6506c6d1502',
    '20c9c28f5af08478d8d21dce0fc7de694d672d88347819a41ee8e760ec86b867',
    'af281b9b7d54a77cab6f7451b50ccf2cb298d0fcf209760c1f3b825d111db922',
    '6c8b1d7a1cb432db14d8590d3699dbe87eb9c12747833d71604b0dd95f7bc952',
    'e60acd55199acd91f0208c6b712a9e234ccaa6353dc7891e87e0b390af7c047a',
    'b2eecca2351714c71162ae89450f08b4bf1e66a14de47c473dc15afbd3dcf96b',
    '02bf28c589fade2a6e17925da10fa118c201b5b8e6e8a78086cbc9558b117cee',
    '0ef4d6e3cfa4c8751101a09198df153bb1e126cf579e7e0565b3cd74fac5f262',
  ],
  parchment: [
    '941e9209b5d81560a3e8a827c1c2650ea8c72e1f23624e37ae119bfc741351f3',
    'd1918e0bc3eb2c2a0b48bf2c9a9959f66fb1f2349af5eec25c51447db343e385',
    'd599b0912badba93c019827f71c927eadda955291d480a33aec9ed6495c70a04',
    '4040a6efce3e8feccfb2f0ebbbdb4864696fcb4ab71bf4d6606fc915a57941cf',
    'a2ce59e3d5d50099118d1dd838c8f87fe4f1299665aea40058eac89132346ca4',
    '2f9b16ef1e60294b36810f81e4813979e55687c54f2a04dd9b92e44fd0cc1fce',
    'e37a31a9837979c74e4aa0c0185e10e8df14831d426fb483b2def6eef22aac86',
    '452a71d064a834e58c65cbb83c9365603e3adae9e065dc3e8a667fea2b978991',
  ],
  monochrome: [
    '368c55daaa6007e7a7fe43f060e795f8b4694d310ae5a08e5bb7740eeca8ed65',
    '9016768f8ab4f24623c2ef07a7d71878c4721185fa0b37effcdc3d790714123a',
    'faf4dc8ccf680bb0e4adf59d5d580fc65f2494a14bb03982fde7bfdf42a8df7b',
    '2bfd9fbdfb0e08dcbe6198c296e93f59860fb08470de4c1b883385f57185f5ce',
    '8fca4066cbca6876486727680b04e2dd7c04f9d341bc3285c58864fb0e3770cd',
    '2f4dc88d2b1849f616e0622a0c7833314e49ff2439eaeec653c371a31b289c11',
    'cc427a5c8f6ab87388e32af738e28ab3d45eaf90ceed95c429f44c1e5c7dff0e',
    '73082796cd326e19ac438b50b94b2a63faf50573e1dce9c1ec214b99763d2780',
  ],
};

function motif(tile: BiomeTextureTile): string {
  const signs = new Uint8ClampedArray(tile.width * tile.height * 2);
  const light = (x: number, y: number) => {
    const i = ((y % tile.height) * tile.width + (x % tile.width)) * 4;
    return tile.data[i] + tile.data[i + 1] + tile.data[i + 2];
  };
  for (let y = 0; y < tile.height; y++)
    for (let x = 0; x < tile.width; x++) {
      const i = (y * tile.width + x) * 2;
      signs[i] = Math.sign(light(x + 1, y) - light(x, y)) + 1;
      signs[i + 1] = Math.sign(light(x, y + 1) - light(x, y)) + 1;
    }
  return `${tile.width},${tile.height}:${digest(signs)}`;
}

describe('T3 procedural texture choices', () => {
  it('T3 Built-in 1 preserves all pinned T1 pixel buffers and the omitted-variant default', () => {
    for (const theme of MAP_THEMES) {
      const defaults = build(theme);
      const reference = String(theme) === 'parchment-tinted' ? legacy.parchment : legacy[theme as keyof typeof legacy];
      for (const [code, tile] of build(theme, 1)) {
        expect(digest(tile.data), `${theme}/${code}`).toBe(reference[code]);
        expect(digest(defaults.get(code)!.data)).toBe(reference[code]);
      }
    }
  });

  it('T3 every land biome has three deterministic motifs in its theme palette rather than three tints', () => {
    for (const theme of MAP_THEMES) {
      const families = [1, 2, 3].map((v) => build(theme, v as 1 | 2 | 3));
      for (const { code } of BIOME_TYPES) {
        const tiles = families.map((family) => family.get(code as BiomeCode)!);
        expect(tiles.every(Boolean), `${theme}/${code}`).toBe(true);
        expect(new Set(tiles.map(motif)).size, `${theme}/${code}: motifs`).toBe(
          3,
        );
        for (const [index, tile] of tiles.entries()) {
          expect(
            digest(
              build(theme, (index + 1) as 1 | 2 | 3).get(code as BiomeCode)!
                .data,
            ),
          ).toBe(digest(tile.data));
          expect(tile.data.length).toBe(tile.width * tile.height * 4);
          const sums = [0, 0, 0];
          let opaque = true,
            grey = true;
          for (let i = 0; i < tile.data.length; i += 4) {
            for (let c = 0; c < 3; c++) sums[c] += tile.data[i + c];
            opaque &&= tile.data[i + 3] === 255;
            grey &&=
              tile.data[i] === tile.data[i + 1] &&
              tile.data[i + 1] === tile.data[i + 2];
          }
          expect(opaque).toBe(true);
          if (theme === 'monochrome') expect(grey).toBe(true);
          const palette = mapThemePalette(theme);
          const hex =
            code === BiomeCode.None
              ? palette.terrainColors[TerrainCode.Land]
              : palette.biomeColors[code];
          for (let c = 0; c < 3; c++)
            expect(
              Math.abs(
                sums[c] / (tile.width * tile.height) -
                  parseInt(hex.slice(1 + c * 2, 3 + c * 2), 16),
              ),
            ).toBeLessThan(48);
        }
      }
    }
  });
});
