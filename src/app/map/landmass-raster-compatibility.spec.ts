/// <reference types="node" />
import { createHash } from 'node:crypto';
import { BiomeCode, TerrainCode } from './catalog';
import type { GenerationOptions } from './generation-options';
import { generateLandmass } from './landmass';
import { CELL_SIZE } from './map-project';

// Frozen from b1d496487db45de96e507df00c588432ce43181e, not calculated from candidate output.
const fixtures: readonly {
  options: GenerationOptions;
  width: number;
  height: number;
  terrain: string;
  biome: string;
}[] = [
  {
    options: { seed: 42, style: 'continents', landAmount: 0.4, decorate: true },
    width: 321,
    height: 249,
    terrain: '909ee169ca2b0f6e33cce2a05b0411c948a3ad60478405210e9597f44e03a421',
    biome: 'a72483f5d634cf245c6b64b8b4db91b0e654301f43399f3a03516a6a46bdbaa6',
  },
  {
    options: { seed: 11, style: 'islands', landAmount: 0.25, decorate: true },
    width: 256,
    height: 192,
    terrain: '1fad18d4c88c991b5959ad49a9ba8fc7d8957f3d23bd1e28b44a5a312c8d63e6',
    biome: '4c35cb926349b99f7f07e35d3cd2413faee0b30b2ced0f3242261ec99a413095',
  },
  {
    options: { seed: 3, style: 'archipelago', landAmount: 0.3, decorate: true },
    width: 300,
    height: 200,
    terrain: 'fdcea524b7769c0ba873dd6fa3e370cf50b5a311e205e49f9a2bb88fc8c7a5d0',
    biome: '7d71cf8efcc3dbcbf01be7f73c01869fcdcfd86cb6711707e5cb89589b90aafe',
  },
  {
    options: { seed: 1, style: 'pangaea', landAmount: 0.6, decorate: true },
    width: 384,
    height: 256,
    terrain: 'c33220d347ef7c8ebab9e734d2e4f79af67be4281d1a2d07987d4dbd71ba745b',
    biome: 'e9029afb78dfaf1e5c4981bb7a975241e0d0f3f82e3bff7f0e8ca6f7289eee66',
  },
];

describe('G1 pinned raster compatibility', () => {
  it('G1 preserves pinned-base terrain and biome bytes for every style with Decorations on and off', () => {
    for (const fixture of fixtures) {
      for (const decorate of [true, false]) {
        const g = generateLandmass({ ...fixture.options, decorate }, fixture);
        const label = `${fixture.options.style}, decorations=${decorate}`;
        expect(
          createHash('sha256').update(g.terrain).digest('hex'),
          label,
        ).toBe(fixture.terrain);
        expect(createHash('sha256').update(g.biome).digest('hex'), label).toBe(
          fixture.biome,
        );
        if (!decorate) expect(g.symbols).toEqual([]);
      }
    }
  });

  it('G1 tiny grids remain Sea and None without decorations in either orientation', () => {
    for (const size of [
      { width: CELL_SIZE * 2, height: CELL_SIZE * 5 + 1 },
      { width: CELL_SIZE * 5 + 1, height: CELL_SIZE * 2 },
    ]) {
      for (const { options } of fixtures) {
        const g = generateLandmass(options, size);
        expect(g.terrain.length).toBe(g.columns * g.rows);
        expect([...g.terrain].every((code) => code === TerrainCode.Sea)).toBe(
          true,
        );
        expect([...g.biome].every((code) => code === BiomeCode.None)).toBe(
          true,
        );
        expect(g.symbols).toEqual([]);
      }
    }
  });
});
