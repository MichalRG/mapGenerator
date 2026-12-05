import { BiomeCode, TerrainCode } from './catalog';
import { createMapProject } from './map-project';
import { PICTOGRAM_MARKER_HALF } from './marker-art';
import { parchmentSymbolArt } from './parchment-symbol-art';
import { buildSettlementExport } from './settlement-export';
import { INK, type PathCommand, type SymbolShape } from './symbol-art';
import { PICTOGRAM_MARKER_KINDS, SYMBOL_CATEGORIES } from './symbol-categories';
import { symbolThumbnail } from './symbol-render';
import { hitTestSymbol, symbolEntry, type SymbolKind } from './symbols';

const KINDS = [
  ['marker-battle', 'Battle'],
  ['marker-skull', 'Skull'],
  ['marker-pickaxe', 'Pickaxe'],
  ['marker-axe', 'Axe'],
  ['marker-scythe', 'Scythe'],
  ['marker-hammer', 'Hammer'],
  ['marker-bow', 'Bow'],
  ['marker-shield', 'Shield'],
  ['marker-flag', 'Flag'],
  ['marker-treasure', 'Treasure'],
  ['marker-x', 'X marks the spot'],
  ['marker-campfire', 'Campfire'],
  ['marker-quest', 'Quest'],
  ['marker-unknown', 'Unknown'],
] as const;

function art(kind: SymbolKind): readonly SymbolShape[] {
  const entry = symbolEntry(kind);
  expect(entry, kind).toBeDefined();
  return entry!.art;
}

/** Every coordinate in a path, control points included. */
function coordinates(path: readonly PathCommand[]): (readonly [number, number])[] {
  return path.flatMap((command) => {
    const values = command.slice(1) as number[];
    const points: [number, number][] = [];
    for (let i = 0; i < values.length; i += 2) points.push([values[i], values[i + 1]]);
    return points;
  });
}

const fills = (kind: SymbolKind) => art(kind).map((shape) => shape.fill);

describe('Pictogram markers', () => {
  it('follow the dots in Markers with their labels', () => {
    expect([...PICTOGRAM_MARKER_KINDS]).toEqual(KINDS.map(([kind]) => kind));
    const markers = SYMBOL_CATEGORIES.find((category) => category.id === 'markers')!;
    expect([...markers.kinds]).toEqual(['dot', 'big-dot', 'ringed-dot', 'double-ring', 'star-circle', 'square-dot', ...KINDS.map(([kind]) => kind)]);
    for (const [kind, label] of KINDS) expect(symbolEntry(kind)?.label).toBe(label);
  });

  it('paint a filled, ink-outlined picture inside the marker footprint with a non-empty thumbnail', () => {
    const outsideFootprint: Record<string, string> = {};
    for (const kind of PICTOGRAM_MARKER_KINDS) {
      const shapes = art(kind);
      expect(shapes.some((shape) => shape.fill !== null), `${kind} fill`).toBe(true);
      expect(shapes.some((shape) => shape.stroke === INK), `${kind} ink stroke`).toBe(true);
      for (const shape of shapes) expect(shape.path[0][0], `${kind} path starts with M`).toBe('M');
      // Small enough for the Markers palette preview (scaled 2.25 around the centre) to show it whole.
      const outside = shapes.flatMap((shape) => coordinates(shape.path))
        .filter(([x, y]) => Math.abs(x - 32) > PICTOGRAM_MARKER_HALF || Math.abs(y - 32) > PICTOGRAM_MARKER_HALF);
      if (outside.length) outsideFootprint[kind] = outside.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
      // Wider than a dot marker: no pictogram is a speck.
      const xs = shapes.flatMap((shape) => coordinates(shape.path).map(([x]) => x));
      const ys = shapes.flatMap((shape) => coordinates(shape.path).map(([, y]) => y));
      expect(Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)), `${kind} size`).toBeGreaterThan(22);
      const thumbnail = symbolThumbnail(symbolEntry(kind)!);
      expect(thumbnail.length).toBe(shapes.length);
      expect(thumbnail.every((path) => path.d.trim().length > 0), `${kind} thumbnail`).toBe(true);
    }
    expect(outsideFootprint).toEqual({});
  });

  it('give Coloured small accents: steel blades, wooden handles, gold and red', () => {
    const steel = '#c3cad0', wood = '#9a6334', gold = '#e3b23c', red = '#c0392b';
    expect(fills('marker-battle')).toEqual(expect.arrayContaining([steel, gold]));
    for (const kind of ['marker-pickaxe', 'marker-axe', 'marker-scythe'] as const) expect(fills(kind)).toEqual(expect.arrayContaining([steel, wood]));
    expect(fills('marker-treasure')).toContain(gold);
    expect(fills('marker-x').filter((fill) => fill !== null)).toEqual([red, red]);
    expect(fills('marker-flag')).toContain(red);
    expect(new Set(fills('marker-quest')).size).toBeGreaterThan(1);
    expect(fills('marker-quest')[0]).not.toBe(fills('marker-unknown')[0]);
  });

  it('turn the ink sepia on Parchment like other symbols', () => {
    for (const kind of PICTOGRAM_MARKER_KINDS) {
      const paper = parchmentSymbolArt(kind, art(kind));
      expect(paper.some((shape) => shape.stroke === INK || shape.fill === INK), kind).toBe(false);
      expect(paper.some((shape) => shape.stroke === '#3b2a1a'), kind).toBe(true);
    }
  });

  it('are hit on their footprint, not on the empty rest of the design box', () => {
    for (const kind of PICTOGRAM_MARKER_KINDS) {
      const symbols = [{ kind, x: 100, y: 100, scale: 2 }];
      expect(hitTestSymbol(symbols, { x: 100 + PICTOGRAM_MARKER_HALF * 2 - 1, y: 100 - PICTOGRAM_MARKER_HALF * 2 + 1 }), kind).toBe(0);
      expect(hitTestSymbol(symbols, { x: 100 + PICTOGRAM_MARKER_HALF * 2 + 4, y: 100 }), kind).toBe(-1);
    }
  });

  it('are not exported as settlements, while dot markers still are', () => {
    const project = createMapProject({ width: 256, height: 256 });
    project.terrain.fill(TerrainCode.Land);
    project.biome.fill(BiomeCode.Grass);
    project.symbols.push({ kind: 'marker-skull', x: 40, y: 40, scale: 1 }, { kind: 'star-circle', x: 120, y: 120, scale: 1 });
    expect(buildSettlementExport(project).settlements.map((settlement) => settlement.kind)).toEqual(['star-circle']);
  });
});
