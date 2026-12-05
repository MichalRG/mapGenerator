import { validateGenerationOptions, type GenerationOptions } from './generation-options';
import { generateLandmass, type GeneratedLandmass } from './landmass';
import { ISO_KIND_OF, ISO_KINDS } from './symbol-categories';
import type { SymbolKind } from './symbols';

/** The Generate Symbols 2D / 3D switch (generation option symbols3d, spec-mapgen-generate-3d-switch). */

const SIZE = { width: 1024, height: 768 };
const WORLD: GenerationOptions = {
  seed: 1234, style: 'continents', landAmount: 0.4, decorate: true, generator: 'world',
  resources: 'many', crests: 'cities', cliffs: 'some', wilds: 'light', seaCreatures: true,
};
const CLASSIC: GenerationOptions = { seed: 1234, style: 'islands', landAmount: 0.4, decorate: true, seaCreatures: true };

const isoOf = (kind: string): string => ISO_KIND_OF[kind as SymbolKind] ?? kind;

/** Expects the 3D result to be the 2D one with every convertible symbol kind swapped, and returns the swapped kinds. */
function expectRemapped(flat: GeneratedLandmass, iso: GeneratedLandmass): Set<string> {
  const { symbols: flatSymbols, ...flatRest } = flat;
  const { symbols: isoSymbols, ...isoRest } = iso;
  expect(isoRest).toEqual(flatRest);
  expect(isoSymbols.length).toBe(flatSymbols.length);
  const swapped = new Set<string>();
  flatSymbols.forEach((symbol, k) => {
    expect(isoSymbols[k]).toEqual({ ...symbol, kind: isoOf(symbol.kind) });
    if (isoSymbols[k].kind !== symbol.kind) swapped.add(isoSymbols[k].kind);
  });
  for (const symbol of isoSymbols) expect(Object.hasOwn(ISO_KIND_OF, symbol.kind), symbol.kind).toBe(false);
  return swapped;
}

describe('Generate Symbols 3D switch', () => {
  it('validates symbols3d, keeps only true and rejects non-boolean values', () => {
    expect(validateGenerationOptions({ ...CLASSIC, symbols3d: true })).toEqual({ ok: true, options: { ...CLASSIC, symbols3d: true } });
    expect(validateGenerationOptions({ ...CLASSIC, symbols3d: false })).toEqual({ ok: true, options: CLASSIC });
    for (const value of ['yes', 1, null, '3d']) {
      expect(validateGenerationOptions({ ...CLASSIC, symbols3d: value })).toEqual({ ok: false, reason: 'symbols3d must be true or false' });
    }
  });

  it('maps only to 3D kinds and leaves the kinds without a 3D counterpart out', () => {
    for (const iso of Object.values(ISO_KIND_OF)) expect(ISO_KINDS).toContain(iso);
    for (const kind of ['dot', 'star-circle', 'sea-serpent', 'deer', 'dead-tree', 'jungle-tree', 'palm-tree', 'bush', 'desert-bush', 'fog', 'big-fish', 'whirlpool', 'resource-wood']) {
      expect(Object.hasOwn(ISO_KIND_OF, kind), kind).toBe(false);
    }
  });

  it('gives the baseline output when symbols3d is absent or false', () => {
    expect(generateLandmass({ ...WORLD, symbols3d: false }, SIZE)).toEqual(generateLandmass(WORLD, SIZE));
    expect(generateLandmass({ ...CLASSIC, symbols3d: false }, SIZE)).toEqual(generateLandmass(CLASSIC, SIZE));
  });

  it('turns every convertible World symbol 3D and keeps positions, names, paths, resources and crests', () => {
    const flat = generateLandmass(WORLD, SIZE);
    const iso = generateLandmass({ ...WORLD, symbols3d: true }, SIZE);
    const swapped = expectRemapped(flat, iso);
    expect(iso.settlementCount).toBeGreaterThan(0);
    for (const symbol of iso.symbols.slice(0, iso.settlementCount)) expect(symbol.kind).toMatch(/^iso-(hamlet|village|town|city|port)$/);
    for (const kind of ['iso-peak', 'iso-snowy-peak', 'iso-hill', 'iso-conifer-group', 'iso-deciduous-group', 'iso-sailing-ship']) expect(swapped).toContain(kind);
    expect(iso.resources?.length).toBeGreaterThan(0);
    expect(iso.crests?.length).toBeGreaterThan(0);
  });

  it('keeps marker settlements as markers and turns the other symbols 3D', () => {
    const markers: GenerationOptions = { ...WORLD, settlementStyle: 'markers' };
    const flat = generateLandmass(markers, SIZE);
    const iso = generateLandmass({ ...markers, symbols3d: true }, SIZE);
    const swapped = expectRemapped(flat, iso);
    for (const symbol of iso.symbols.slice(0, iso.settlementCount)) expect(symbol.kind).toMatch(/^(star-circle|ringed-dot|big-dot|dot)$/);
    expect(swapped).toContain('iso-peak');
  });

  it('turns the Classic decorations and ships 3D', () => {
    const swapped = new Set<string>();
    for (const seed of [1234, 7]) {
      const base = { ...CLASSIC, seed };
      for (const kind of expectRemapped(generateLandmass(base, SIZE), generateLandmass({ ...base, symbols3d: true }, SIZE))) swapped.add(kind);
    }
    for (const kind of ['iso-peak', 'iso-range', 'iso-conifer', 'iso-deciduous', 'iso-ship', 'iso-sailing-ship']) expect(swapped).toContain(kind);
  });

  it('turns the blended, sketched and flat style kinds 3D too', () => {
    for (const style of [{ mountainStyle: 'blended', treeStyle: 'flat' }, { mountainStyle: 'sketched' }] as const) {
      const options = { ...WORLD, ...style };
      const swapped = expectRemapped(generateLandmass(options, SIZE), generateLandmass({ ...options, symbols3d: true }, SIZE));
      expect(swapped).toContain('iso-peak');
    }
  });
});
