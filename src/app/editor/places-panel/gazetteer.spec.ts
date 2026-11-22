import { createMapProject } from '../../map/map-project';
import type { PlacedLabel } from '../../map/labels';
import { buildRegionOutline, hitTestRegion } from '../../map/region-geometry';
import type { PlacedRegion } from '../../map/regions';
import { SYMBOL_CATALOG } from '../../map/symbols';
import { GazetteerIndex, filterPlaces, type PlaceRow } from './gazetteer';

function gazetteerLabel(x: number, y: number, name?: string): PlacedLabel {
  return {
    text: 'Drawn text', x, y, size: 8, font: 'serif', bold: false, italic: false,
    color: 'ink', halo: true, letterSpacing: 0, ...(name ? { name } : {}),
  };
}

function gazetteerRegion(left: number, top: number, right: number, bottom: number, name?: string): PlacedRegion {
  return {
    kind: 'province', color: 'violet', borderStyle: 'solid',
    points: [{ x: left, y: top }, { x: right, y: top }, { x: right, y: bottom }, { x: left, y: bottom }],
    ...(name ? { name } : {}),
  };
}

function rowFor(rows: readonly PlaceRow[], item: object): PlaceRow {
  const row = rows.find((candidate) => candidate.target.item === item);
  if (!row) throw new Error('M3 named item missing from index');
  return row;
}

describe('M3 gazetteer source data and membership', () => {
  it('M3 lists every saved named kind and duplicate in locale order without inventing names', () => {
    const project = createMapProject({ width: 512, height: 512 });
    project.symbols = SYMBOL_CATALOG.map((entry, i) => ({
      kind: entry.kind, x: 20 + i, y: 20, scale: 1, name: i % 2 ? 'alpha' : 'Zulu',
    }));
    project.assets = [{
      id: 'icon-1', name: 'Owner drawing',
      data: 'data:image/svg+xml;base64,' + btoa('<svg xmlns="http://www.w3.org/2000/svg"/>'),
    }];
    const custom = { kind: 'custom' as const, asset: 'icon-1', x: 20, y: 20, scale: 1, name: 'Alpha' };
    project.symbols.push(custom, { kind: 'castle', x: 20, y: 20, scale: 1, description: 'Description alone' });
    project.labels.push(gazetteerLabel(20, 20, 'eclair'), { ...gazetteerLabel(20, 20), description: 'Only description' });
    project.regions.push(gazetteerRegion(200, 200, 300, 300, 'Éclair'), gazetteerRegion(350, 350, 400, 400));
    const rows = new GazetteerIndex().rows(project);
    const expected = [
      ...project.symbols.filter((item) => item.name).map((item) => item.name!),
      project.labels[0].name!, project.regions[0].name!,
    ].sort(new Intl.Collator(undefined, { sensitivity: 'base' }).compare);
    expect(rows.map((row) => row.name)).toEqual(expected);
    for (const entry of SYMBOL_CATALOG) {
      const item = project.symbols.find((symbol) => symbol.kind === entry.kind)!;
      expect(rowFor(rows, item).kindLabel).toBe(entry.label);
    }
    expect(rowFor(rows, custom).kindLabel).toBe('Owner drawing');
    expect(rowFor(rows, project.labels[0]).kindLabel).toBe('Label');
    expect(rowFor(rows, project.regions[0]).kindLabel).toBe('Province');
    expect(rows.filter((row) => row.name.toLowerCase() === 'alpha').length).toBe(expected.filter((name) => name.toLowerCase() === 'alpha').length);
  });

  it('M3 resolves smallest containment boundary ties unnamed winners and excludes pointer tolerance', () => {
    const project = createMapProject({ width: 512, height: 512 });
    const large = gazetteerRegion(20, 20, 320, 320, 'Outer');
    const first = gazetteerRegion(80, 80, 180, 180, 'First');
    const winner = gazetteerRegion(80, 80, 180, 180);
    project.regions.push(large, first, winner);
    const boundary = buildRegionOutline(winner.points).samples[0];
    const inside = { kind: 'castle' as const, x: 130, y: 130, scale: 1, name: 'Inside' };
    const edge = gazetteerLabel(boundary.x, boundary.y, 'Boundary');
    const outside = gazetteerLabel(19, 20, 'Outside');
    project.symbols.push(inside);
    project.labels.push(edge, outside);
    expect(hitTestRegion([large], outside, 1)).toBe(0);
    const rows = new GazetteerIndex().rows(project);
    expect(rowFor(rows, inside).containingRegionLabel).toBe('Province');
    expect(rowFor(rows, edge).containingRegionLabel).toBe('Province');
    expect(rowFor(rows, outside).containingRegionLabel ?? '').toBe('');
    expect(filterPlaces(rows, 'boundary', 'label').map((row) => row.target.item)).toEqual([edge]);
  });

  it('M3 ranks a self-crossing region by even-odd lobes instead of signed or box area', () => {
    const project = createMapProject({ width: 512, height: 512 });
    const crossing: PlacedRegion = {
      ...gazetteerRegion(0, 0, 200, 200, 'Crossed'),
      points: [{ x: 0, y: 0 }, { x: 200, y: 200 }, { x: 0, y: 200 }, { x: 200, y: 0 }],
    };
    const small = gazetteerRegion(80, 10, 120, 40, 'Small');
    const middle = gazetteerRegion(20, 0, 180, 160, 'Middle');
    const anchor = { kind: 'city' as const, x: 100, y: 25, scale: 1, name: 'City' };
    project.symbols.push(anchor);
    project.regions.push(crossing, small);
    const index = new GazetteerIndex();
    expect(rowFor(index.rows(project), anchor).containingRegionLabel).toBe('Small');
    project.regions = [crossing, middle];
    expect(rowFor(index.rows(project), anchor).containingRegionLabel).toBe('Crossed');
  });
});
