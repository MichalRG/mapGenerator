import { validateGenerationOptions, type GenerationOptions } from './generation-options';
import { generateLandmass } from './landmass';
import { createMapProject } from './map-project';
import { buildSettlementExport } from './settlement-export';
import { ISO_SETTLEMENT_OF } from './world-settlements';
import type { SymbolKind } from './symbols';
import { TerrainCode } from './catalog';

/** 3D trees and settlements from the generator, and 3D settlements in the settlement export. */

const SIZE = { width: 1024, height: 768 };
const WORLD: GenerationOptions = { seed: 1234, style: 'continents', landAmount: 0.4, decorate: true, generator: 'world' };
const CLASSIC: GenerationOptions = { seed: 1234, style: 'continents', landAmount: 0.4, decorate: true };
const ISO_TREES: Record<string, string> = {
  conifer: 'iso-conifer', 'conifer-group': 'iso-conifer-group',
  deciduous: 'iso-deciduous', 'deciduous-group': 'iso-deciduous-group',
};

const ISO_MOUNTAINS: Record<string, string> = {
  mountain: 'iso-peak', 'snowy-peak': 'iso-snowy-peak', 'mountain-trio': 'iso-range', 'mountain-range': 'iso-range',
  hill: 'iso-hill', foothills: 'iso-foothills',
};

describe('3D generation', () => {
  it('validates the 3D styles and rejects unknown ones', () => {
    expect(validateGenerationOptions({ ...CLASSIC, treeStyle: '3d' })).toEqual({ ok: true, options: { ...CLASSIC, treeStyle: '3d' } });
    const world = validateGenerationOptions({ ...WORLD, settlementStyle: '3d' });
    expect(world.ok && world.options.settlementStyle).toBe('3d');
    expect(validateGenerationOptions({ ...CLASSIC, treeStyle: 'x' })).toEqual({ ok: false, reason: 'treeStyle must be classic, flat or 3d' });
    expect(validateGenerationOptions({ ...WORLD, settlementStyle: 'x' })).toEqual({ ok: false, reason: 'settlementStyle must be illustrated, markers or 3d' });
  });

  it('remaps generated trees to the 3D trees and keeps every position', () => {
    for (const base of [WORLD, CLASSIC]) {
      const classic = generateLandmass(base, SIZE);
      const iso = generateLandmass({ ...base, treeStyle: '3d' }, SIZE);
      expect(iso.symbols.length).toBe(classic.symbols.length);
      let remapped = 0;
      classic.symbols.forEach((symbol, k) => {
        const other = iso.symbols[k];
        expect({ x: other.x, y: other.y, scale: other.scale }).toEqual({ x: symbol.x, y: symbol.y, scale: symbol.scale });
        expect(other.kind).toBe(ISO_TREES[symbol.kind] ?? symbol.kind);
        if (ISO_TREES[symbol.kind]) remapped++;
      });
      expect(remapped).toBeGreaterThan(0);
      expect(iso.terrain).toEqual(classic.terrain);
      expect(iso.paths).toEqual(classic.paths);
      expect(iso.labels).toEqual(classic.labels);
    }
  });

  it('remaps World settlements to the 3D settlements by size class and keeps names, roads and positions', () => {
    const illustrated = generateLandmass(WORLD, SIZE);
    const iso = generateLandmass({ ...WORLD, settlementStyle: '3d' }, SIZE);
    const count = illustrated.settlementCount!;
    expect(count).toBeGreaterThan(0);
    expect(iso.settlementCount).toBe(count);
    expect(iso.labels).toEqual(illustrated.labels);
    expect(iso.paths).toEqual(illustrated.paths);
    expect(iso.roadLinks).toEqual(illustrated.roadLinks);
    expect(iso.symbols.slice(count)).toEqual(illustrated.symbols.slice(count));
    illustrated.symbols.slice(0, count).forEach((symbol, k) => {
      const other = iso.symbols[k];
      expect({ x: other.x, y: other.y, scale: other.scale }).toEqual({ x: symbol.x, y: symbol.y, scale: symbol.scale });
      expect(other.kind).toBe(ISO_SETTLEMENT_OF[symbol.kind as SymbolKind]);
    });
    expect(ISO_SETTLEMENT_OF).toEqual({
      hamlet: 'iso-hamlet', camp: 'iso-hamlet', village: 'iso-village',
      town: 'iso-town', 'market-town': 'iso-town', 'walled-town': 'iso-town', manor: 'iso-town',
      city: 'iso-city', 'cathedral-city': 'iso-city', 'castle-town': 'iso-city',
      castle: 'iso-castle', bastion: 'iso-castle', port: 'iso-port', 'harbour-town': 'iso-port',
    });
  });

  it('gives the same output when the styles are absent or at their default values', () => {
    expect(generateLandmass({ ...WORLD, settlementStyle: 'illustrated', treeStyle: 'classic' }, SIZE)).toEqual(generateLandmass(WORLD, SIZE));
    expect(generateLandmass({ ...WORLD, mountainStyle: 'classic' }, SIZE)).toEqual(generateLandmass(WORLD, SIZE));
  });

  it('validates the 3D mountain style and rejects unknown ones', () => {
    expect(validateGenerationOptions({ ...CLASSIC, mountainStyle: '3d' })).toEqual({ ok: true, options: { ...CLASSIC, mountainStyle: '3d' } });
    expect(validateGenerationOptions({ ...CLASSIC, mountainStyle: 'x' })).toEqual({ ok: false, reason: 'mountainStyle must be classic, blended, sketched or 3d' });
  });

  it('remaps generated mountains and hills to the 3D kinds and keeps every position, settlement and resource', () => {
    const remapped = new Set<string>();
    for (const base of [{ ...WORLD, resources: 'many' } as GenerationOptions, CLASSIC]) {
      const classic = generateLandmass(base, SIZE);
      const iso = generateLandmass({ ...base, mountainStyle: '3d' }, SIZE);
      expect(iso.symbols.length).toBe(classic.symbols.length);
      classic.symbols.forEach((symbol, k) => {
        const other = iso.symbols[k];
        expect({ x: other.x, y: other.y, scale: other.scale }).toEqual({ x: symbol.x, y: symbol.y, scale: symbol.scale });
        expect(other.kind).toBe(ISO_MOUNTAINS[symbol.kind] ?? symbol.kind);
        if (ISO_MOUNTAINS[symbol.kind]) remapped.add(other.kind);
      });
      expect(iso.terrain).toEqual(classic.terrain);
      expect(iso.paths).toEqual(classic.paths);
      expect(iso.labels).toEqual(classic.labels);
      expect(iso.settlementCount).toEqual(classic.settlementCount);
      expect(iso.resources).toEqual(classic.resources);
    }
    expect([...remapped].sort()).toEqual(['iso-hill', 'iso-peak', 'iso-range', 'iso-snowy-peak']);
  });

  it('exports 3D settlements as settlements with their size class, and leaves other settlements without one', () => {
    const project = createMapProject({ width: 512, height: 512 });
    project.terrain.fill(TerrainCode.Land);
    const kinds = ['iso-hamlet', 'iso-village', 'iso-town', 'iso-city', 'iso-castle', 'iso-port', 'town', 'iso-conifer'] as const;
    project.symbols.push(...kinds.map((kind, i) => ({ kind, x: 32 + i * 56, y: 256, scale: 1 })));
    const settlements = buildSettlementExport(project).settlements;
    expect(settlements.map((s) => [s.kind, s.category, s.sizeClass])).toEqual([
      ['iso-hamlet', 'settlements', 'hamlet'],
      ['iso-village', 'settlements', 'village'],
      ['iso-town', 'settlements', 'town'],
      ['iso-city', 'settlements', 'city'],
      ['iso-castle', 'settlements', 'castle'],
      ['iso-port', 'settlements', 'port'],
      ['town', 'settlements', undefined],
    ]);
    expect(Object.hasOwn(settlements[6], 'sizeClass')).toBe(false);
  });
});
