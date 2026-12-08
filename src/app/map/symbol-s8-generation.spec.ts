/// <reference types="node" />
import { createHash } from 'node:crypto';
import type { GenerationOptions } from './generation-options';
import { generateLandmass } from './landmass';

// S7 Classic fixtures with the Archipelago lake-shore clearance applied.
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
const hash = (value: Uint8Array | string): string =>
  createHash('sha256').update(value).digest('hex');

describe('S8 generation compatibility', () => {
  it('S8 seeded Classic keeps pinned rasters and placements while Blended changes only mountain kinds', () => {
    const replacements: Readonly<Record<string, string>> = {
      mountain: 'blended-peak',
      'mountain-trio': 'blended-range',
      'mountain-range': 'blended-range',
      hill: 'foothills',
    };
    const reached = new Set<string>();
    for (const fixture of fixtures) {
      const options: GenerationOptions = {
        seed: 42,
        style: fixture.style,
        landAmount: 0.4,
        decorate: true,
      };
      const size = { width: 1025, height: 769 };
      const classic = generateLandmass(options, size);
      expect(hash(classic.terrain)).toBe(fixture.terrain);
      expect(hash(classic.biome)).toBe(fixture.biome);
      expect(hash(JSON.stringify(classic.symbols))).toBe(fixture.symbols);
      expect(generateLandmass({ ...options, mountainStyle: 'classic' }, size))
        .toEqual(classic);
      const wanted = classic.symbols.map((symbol) => {
        reached.add(symbol.kind);
        return { ...symbol, kind: replacements[symbol.kind] ?? symbol.kind };
      });
      for (let repeat = 0; repeat < 2; repeat++) {
        const blended = generateLandmass({ ...options, mountainStyle: 'blended' }, size);
        expect(blended.terrain).toEqual(classic.terrain);
        expect(blended.biome).toEqual(classic.biome);
        expect(blended.symbols).toEqual(wanted);
        expect(blended.symbols.some((symbol) => symbol.kind === 'shaded-peak')).toBe(false);
      }
      for (const mountainStyle of ['classic', 'blended'] as const) {
        const off = generateLandmass({ ...options, decorate: false, mountainStyle }, size);
        expect(off.symbols).toEqual([]);
        expect(off.terrain).toEqual(classic.terrain);
        expect(off.biome).toEqual(classic.biome);
      }
    }
    for (const kind of [...Object.keys(replacements), 'snowy-peak'])
      expect(reached.has(kind), `fixture exercises ${kind}`).toBe(true);
  }, 120000);
});
