/// <reference types="node" />
import { createHash } from 'node:crypto';
import { BiomeCode } from './catalog';
import { type GenerationOptions } from './generation-options';
import { generateLandmass, MAX_DECORATIONS } from './landmass';
import { CELL_SIZE } from './map-project';

// Historical S7 fixtures. Lake clearance removes 18 overhanging Archipelago decorations.
const fixtures = [
  {
    style: 'continents',
    terrain: '38ce8f9fb3b3dc667520bc65adf86e4355cec6a639d41df6c171c52e671869dc',
    biome: '9da4ff7ac489a59ad2b126b39c67ba5d488160896ad2ece1e97b1d99ea9fa0a4',
    symbols: 'bb1b497d3e764b98734358a1e6ef1151311de9735f0bd38d9ee3f01bc746e433',
  },
  {
    style: 'islands',
    terrain: '7d3289d254b7dd2cee79dde17844edf865ee2802e6ced70dd3061817c6038fad',
    biome: '9b00ded953d3b13265872f4d3baa4794b89d4478634caaa745b0d5862f4c5048',
    symbols: '1dd2352c9e377c07e27df9a7f9ce159448ba8fab0fb1ca8eaad6046af185d64d',
  },
  {
    style: 'archipelago',
    terrain: '222d7051287baa83dd2edc6dac302138b21fbf0ee46e9356abdd666baf39f95f',
    biome: 'a62532724ae4b3cfedf9aa8a32ca816585c783eae998db3519d952e26acda60f',
    symbols: 'ee581538ad50cb7008e712ab07a33df74d21ed1c68a558b19e7453c48a36e1e4',
  },
  {
    style: 'pangaea',
    terrain: 'c9846738ec7a81a41ecc8e8445633c81fa1b25dbd3767ba7376caa3ec0fb686b',
    biome: '6e6a36a579619b74849170679f7f84263bfa9fe0a2f4a1fd33699972d4c8f72b',
    symbols: 'a92492acc15932b6cdcd22eeb53f04a6dd56388e2232623bfe3c46749b15e9c5',
  },
] as const;
const hash = (value: Uint8Array | string) =>
  createHash('sha256').update(value).digest('hex');
const replacements: Readonly<Record<string, string>> = {
  mountain: 'blended-peak',
  'mountain-trio': 'blended-range',
  'mountain-range': 'blended-range',
  hill: 'foothills',
};

describe('S7 deterministic mountain generation', () => {
  it('S7 omitted and explicit Classic preserve pinned raster bytes and full ordered decorations in every landmass style', () => {
    for (const fixture of fixtures) {
      const options: GenerationOptions = {
        seed: 42,
        style: fixture.style,
        landAmount: 0.4,
        decorate: true,
      };
      for (const input of [
        options,
        { ...options, mountainStyle: 'classic' as const },
      ]) {
        for (let repeat = 0; repeat < 2; repeat++) {
          const result = generateLandmass(input, { width: 1025, height: 769 });
          expect(hash(result.terrain)).toBe(fixture.terrain);
          expect(hash(result.biome)).toBe(fixture.biome);
          expect(hash(JSON.stringify(result.symbols))).toBe(fixture.symbols);
        }
      }
    }
  }, 120000);

  it('S7 Blended changes only the four specified kinds across biomes styles capacity and Decorations off', () => {
    const reached = new Set<string>();
    for (const fixture of [
      ...fixtures.map(({ style }) => ({
        style,
        landAmount: 0.4,
        width: 1025,
        height: 769,
      })),
      { style: 'pangaea' as const, landAmount: 0.7, width: 4096, height: 4096 },
    ]) {
      const options: GenerationOptions = {
        seed: 42,
        style: fixture.style,
        landAmount: fixture.landAmount,
        decorate: true,
      };
      const classic = generateLandmass(options, fixture);
      if (fixture.width === 4096) {
        expect(classic.symbols).toHaveLength(MAX_DECORATIONS);
        expect(hash(classic.terrain)).toBe(
          '611463f490f4d16297fa694ec35e72937e456bf21280d4ea76039b278f592122',
        );
        expect(hash(classic.biome)).toBe(
          '462a8f470a61e9efd4a4f6d25435f31e0529281f470db3e29d2d36eba8206dba',
        );
        expect(hash(JSON.stringify(classic.symbols))).toBe(
          'ffbd26f68fca0a11d00d3a2f4929085531e5a63158e70cf2efe239264f258424',
        );
      }
      const wanted = classic.symbols.map((symbol) => {
        const biome =
          classic.biome[
            Math.floor(symbol.y / CELL_SIZE) * classic.columns +
              Math.floor(symbol.x / CELL_SIZE)
          ];
        reached.add(`${symbol.kind}:${biome}`);
        return { ...symbol, kind: replacements[symbol.kind] ?? symbol.kind };
      });
      for (let repeat = 0; repeat < 2; repeat++) {
        const input = { ...options, mountainStyle: 'blended' as const };
        const blended = generateLandmass(input, fixture);
        expect(blended.terrain).toEqual(classic.terrain);
        expect(blended.biome).toEqual(classic.biome);
        expect(blended.symbols).toEqual(wanted);
      }
      for (const mountainStyle of ['classic', 'blended'] as const) {
        const input = { ...options, decorate: false, mountainStyle };
        const off = generateLandmass(input, fixture);
        expect(off.symbols).toEqual([]);
        expect(off.terrain).toEqual(classic.terrain);
        expect(off.biome).toEqual(classic.biome);
      }
    }
    for (const [kind, biome] of [
      ['mountain', BiomeCode.Snow],
      ['snowy-peak', BiomeCode.Snow],
      ['mountain', BiomeCode.Hills],
      ['hill', BiomeCode.Hills],
      ['mountain', BiomeCode.Rocks],
      ['mountain-trio', BiomeCode.Rocks],
      ['mountain-range', BiomeCode.Rocks],
    ])
      expect(reached.has(`${kind}:${biome}`)).toBe(true);
  }, 120000);

  it('Sketched keeps the Classic rasters and only swaps the four mountain kinds for the sketched art', () => {
    const sketched: Readonly<Record<string, string>> = {
      mountain: 'sketched-peak',
      'mountain-trio': 'sketched-range',
      'mountain-range': 'sketched-range',
      hill: 'sketched-ridge',
    };
    const swapped = new Set<string>();
    for (const { style } of fixtures) {
      const options: GenerationOptions = { seed: 42, style, landAmount: 0.4, decorate: true };
      const size = { width: 1025, height: 769 };
      const classic = generateLandmass(options, size);
      expect(hash(JSON.stringify(classic.symbols))).toBe(fixtures.find((f) => f.style === style)!.symbols);
      const result = generateLandmass({ ...options, mountainStyle: 'sketched' }, size);
      expect(result.terrain).toEqual(classic.terrain);
      expect(result.biome).toEqual(classic.biome);
      expect(result.symbols).toEqual(
        classic.symbols.map((symbol) => ({ ...symbol, kind: sketched[symbol.kind] ?? symbol.kind })),
      );
      for (const symbol of result.symbols) if (symbol.kind.startsWith('sketched-')) swapped.add(symbol.kind);
      const off = generateLandmass({ ...options, decorate: false, mountainStyle: 'sketched' }, size);
      expect(off.symbols).toEqual([]);
      expect(off.terrain).toEqual(classic.terrain);
    }
    expect([...swapped].sort()).toEqual(['sketched-peak', 'sketched-range', 'sketched-ridge']);
  }, 120000);
});
