import type { Signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { buildDetailProject } from '../map/detail-project';
import { createMapProject } from '../map/map-project';
import { serializeProject } from '../map/project-file';
import { hitTestRegion } from '../map/region-geometry';
import type { PlacedRegion } from '../map/regions';
import { EditorStore, type RegionEditing } from './editor-store';
import { GazetteerIndex } from './places-panel/gazetteer';
import { PlaceContainment } from './places-panel/place-containment';

interface StyleOverrides {
  borderColor?: string;
  fillColor?: string;
  borderWidth?: number;
  fillOpacity?: number;
}

interface RegionStyleApi extends RegionEditing {
  readonly drawRegionStyle: Signal<Readonly<Omit<PlacedRegion, 'points'> & StyleOverrides>>;
  readonly draftRegionPreview: Signal<(PlacedRegion & StyleOverrides) | null>;
  setRegionBorderColor(input: unknown): boolean;
  setRegionFillColor(input: unknown): boolean;
  setRegionBorderWidth(input: unknown): boolean;
  setRegionFillOpacity(input: unknown): boolean;
}

function region(extra: object = {}): PlacedRegion & StyleOverrides {
  return Object.assign({
    kind: 'region' as const, color: 'violet' as const, borderStyle: 'solid' as const,
    points: [{ x: 12, y: 12 }, { x: 116, y: 12 }, { x: 116, y: 116 }, { x: 12, y: 116 }],
    name: 'Realm',
  }, extra);
}

const custom = { borderColor: '#192aB3', fillColor: '#e53572', borderWidth: 3.125, fillOpacity: 0 };

describe('RG1 region style editing', () => {
  let store: EditorStore;
  let editing: EditorStore & RegionStyleApi;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [EditorStore] });
    store = TestBed.inject(EditorStore);
    editing = store as EditorStore & RegionStyleApi;
    store.loadProject(createMapProject({ width: 256, height: 256 }));
  });

  function select(index = 0): void {
    store.selectTool('select-region');
    expect(store.goToPlace({ kind: 'region', item: store.project.regions[index] })).toBe('selected');
    expect(store.selectedRegionIndex()).toBe(index);
  }

  function draft(): void {
    store.selectTool('draw-region');
    for (const point of region().points) store.addRegionPoint(point);
  }

  it('RG1 keeps drawing preferences clean independent and shared by draft and finished region', () => {
    store.selectTool('draw-region');
    expect(store.setRegionColor('gold')).toBe(true);
    expect(editing.drawRegionStyle()).toMatchObject({ kind: 'region', color: 'gold', borderStyle: 'solid' });
    expect(editing.setRegionBorderColor(custom.borderColor)).toBe(true);
    expect(editing.setRegionFillColor(custom.fillColor)).toBe(true);
    expect(editing.setRegionBorderWidth(custom.borderWidth)).toBe(true);
    expect(editing.setRegionFillOpacity(custom.fillOpacity)).toBe(true);
    expect(store.setRegionBorderStyle('dotted')).toBe(true);
    expect(store.documentDirty()).toBe(false);
    expect(store.canUndo()).toBe(false);
    const saved = serializeProject(store.project);
    draft();
    expect(editing.draftRegionPreview()).toMatchObject({ ...custom, color: 'gold', borderStyle: 'dotted', points: region().points });
    expect(serializeProject(store.project)).toBe(saved);
    expect(store.project.regions).toEqual([]);
    expect(store.setRegionBorderStyle('dash-dot')).toBe(true);
    expect(editing.draftRegionPreview()).toMatchObject({ ...custom, borderStyle: 'dash-dot' });
    expect(store.documentDirty()).toBe(false);
    expect(store.cancelRegion()).toBe(true);
    expect(editing.draftRegionPreview()).toBeNull();
    expect(store.project.regions).toEqual([]);
    expect(store.canUndo()).toBe(false);

    draft();
    const preview = editing.draftRegionPreview();
    expect(preview).not.toBeNull();
    expect(store.finishRegion()).toBe(true);
    expect(store.project.regions[0]).toEqual(preview);
    expect(store.documentDirty()).toBe(true);
    store.undo();
    expect(store.project.regions).toEqual([]);
    expect(store.canUndo()).toBe(false);
    store.redo();
    expect(store.project.regions[0]).toEqual(preview);
    select();
    expect(editing.setRegionFillColor('#248a17')).toBe(true);
    store.selectTool('draw-region');
    expect(editing.drawRegionStyle()).toMatchObject({ ...custom, color: 'gold', borderStyle: 'dash-dot' });
    store.selectTool('select-region');
    store.selectTool('draw-region');
    expect(editing.drawRegionStyle()).toMatchObject({ ...custom, color: 'gold', borderStyle: 'dash-dot' });
    store.loadProject(createMapProject({ width: 256, height: 256 }));
    store.selectTool('draw-region');
    expect(editing.drawRegionStyle()).toEqual({ kind: 'region', color: 'violet', borderStyle: 'solid' });
    expect(store.documentDirty()).toBe(false);
    expect(store.canUndo()).toBe(false);
  });

  it('RG1 commits independent selected styles once and rejects invalid no-op and blocked edits', () => {
    const other = region({ name: 'Other', points: region().points.map((p) => ({ x: p.x + 128, y: p.y })) });
    store.project.regions.push(region(), other);
    select();
    expect(store.setRegionBorderStyle('dash-dot')).toBe(true);
    store.undo();
    expect(store.project.regions[0].borderStyle).toBe('solid');
    expect(store.canUndo()).toBe(false);
    store.redo();
    select();
    expect(editing.setRegionBorderColor(custom.borderColor)).toBe(true);
    const borderSnapshot = { ...store.project.regions[0] };
    expect(editing.setRegionFillColor(custom.fillColor)).toBe(true);
    expect(store.project.regions[0]).toMatchObject({ borderColor: custom.borderColor, fillColor: custom.fillColor });
    store.undo();
    expect(store.project.regions[0]).toEqual(borderSnapshot);
    store.redo();
    select();
    expect(editing.setRegionFillColor(undefined)).toBe(true);
    expect(store.project.regions[0]).not.toHaveProperty('fillColor');
    expect(store.project.regions[0]).toHaveProperty('borderColor', custom.borderColor);
    store.undo();
    select();
    expect(editing.setRegionBorderColor(undefined)).toBe(true);
    expect(store.project.regions[0]).not.toHaveProperty('borderColor');
    expect(store.project.regions[0]).toHaveProperty('fillColor', custom.fillColor);
    store.undo();
    expect(store.project.regions[0]).toHaveProperty('borderColor', custom.borderColor);
    store.redo();
    select();
    expect(editing.setRegionFillColor(undefined)).toBe(true);
    expect(store.project.regions[0]).not.toHaveProperty('fillColor');
    expect(store.project.regions[0].borderStyle).toBe('dash-dot');
    store.undo();
    store.undo();
    select();
    expect(store.project.regions[0]).toMatchObject({ borderColor: custom.borderColor, fillColor: custom.fillColor });

    for (const [setter, values, field, fallback] of [
      [editing.setRegionBorderWidth.bind(editing), [1, 32, 3.125], 'borderWidth', 2],
      [editing.setRegionFillOpacity.bind(editing), [0, 100, 12.5], 'fillOpacity', 20],
    ] as const) {
      for (const value of values) {
        select();
        const before = { ...store.project.regions[0] };
        expect(setter(value)).toBe(true);
        expect(store.project.regions[0]).toHaveProperty(field, value);
        store.undo();
        expect(store.project.regions[0]).toEqual(before);
        store.redo();
        select();
        expect(setter(value)).toBe(false);
      }
      const previous = { ...store.project.regions[0] };
      for (const invalid of ['', 'bad', String(fallback), null, undefined, NaN, Infinity, -Infinity, -0.1, field === 'borderWidth' ? 32.1 : 100.1]) {
        expect(setter(invalid)).toBe(false);
        expect(store.project.regions[0]).toEqual(previous);
      }
    }

    select();
    const beforeKind = { ...store.project.regions[0] };
    expect(store.setRegionKind('province')).toBe(true);
    expect(store.project.regions[0]).toEqual({ ...beforeKind, kind: 'province', borderStyle: 'dashed' });
    store.undo();
    expect(store.project.regions[0]).toEqual(beforeKind);
    store.redo();
    select();
    const beforeNoOps = serializeProject(store.project);
    const revision = store.documentRevision();
    expect(editing.setRegionBorderColor(custom.borderColor.toUpperCase())).toBe(false);
    expect(editing.setRegionFillColor(custom.fillColor.toUpperCase())).toBe(false);
    for (const invalid of [null, '', '#abc', '#12345678', 'red', 123]) {
      expect(editing.setRegionBorderColor(invalid)).toBe(false);
      expect(editing.setRegionFillColor(invalid)).toBe(false);
    }
    expect(serializeProject(store.project)).toBe(beforeNoOps);
    expect(store.documentRevision()).toBe(revision);
    store.undo();
    expect(store.project.regions[0]).toEqual(beforeKind);
    store.redo();

    for (const gate of ['locked', 'hidden']) {
      select();
      if (gate === 'locked') store.setLayerLocked('regions', true);
      else store.setLayerVisible('regions', false);
      const before = serializeProject(store.project), gatedRevision = store.documentRevision();
      expect(editing.setRegionBorderColor('#ff0000')).toBe(false);
      expect(editing.setRegionFillColor('#00ff00')).toBe(false);
      expect(editing.setRegionBorderWidth(8)).toBe(false);
      expect(editing.setRegionFillOpacity(50)).toBe(false);
      expect(store.setRegionBorderStyle('none')).toBe(false);
      expect(serializeProject(store.project)).toBe(before);
      expect(store.documentRevision()).toBe(gatedRevision);
      if (gate === 'locked') store.setLayerLocked('regions', false);
      else store.setLayerVisible('regions', true);
    }
    expect(store.project.regions[1]).toEqual(other);
    const rgb = JSON.stringify(store.project.regions);
    store.setTheme('monochrome');
    expect(JSON.stringify(store.project.regions)).toBe(rgb);
    store.setTheme('coloured');
    expect(JSON.stringify(store.project.regions)).toBe(rgb);
  });

  it('RG1 retains styles through geometry edits generation restoration Places and detail extraction', async () => {
    const ring = region({ ...custom, ringStarts: [0, 4], points: [
      ...region().points, { x: 40, y: 40 }, { x: 88, y: 40 }, { x: 88, y: 88 }, { x: 40, y: 88 },
    ] });
    store.project.regions.push(ring);
    select();
    store.selectRegionAt(ring.points[4]);
    store.dragRegionPoint({ x: 36, y: 36 });
    expect(store.regionDragPreview()).toMatchObject(custom);
    store.endRegionDrag();
    expect(store.project.regions[0]).toMatchObject({ ...custom, ringStarts: [0, 4] });
    expect(store.project.regions[0].points[4]).toEqual({ x: 36, y: 36 });
    store.undo();
    expect(store.project.regions[0]).toEqual(ring);
    store.redo();
    expect(store.project.regions[0]).toMatchObject(custom);

    for (const style of [
      { borderStyle: 'dashed', fillOpacity: 20 }, { borderStyle: 'solid', fillOpacity: 0 },
      { borderStyle: 'none', fillOpacity: 20 }, { borderStyle: 'none', fillOpacity: 0 },
    ]) {
      const top = region({ ...ring, ...style, name: 'Top realm' });
      store.loadProject(createMapProject({ width: 256, height: 256 }));
      store.project.regions.push(region({ ...ring, name: 'Bottom realm' }), top);
      store.project.symbols.push({ kind: 'castle', x: 24, y: 24, scale: 1, name: 'Keep' });
      expect(hitTestRegion(store.project.regions, { x: 24, y: 24 }, 1)).toBe(1);
      expect(hitTestRegion(store.project.regions, { x: 64, y: 64 }, 1)).toBe(-1);
      expect(hitTestRegion(store.project.regions, { x: 64, y: 12 }, 1)).toBe(1);
      store.selectTool('select-region');
      store.selectRegionAt({ x: 24, y: 24 });
      store.endRegionDrag();
      expect(store.selectedRegion()?.name).toBe('Top realm');
      expect(new PlaceContainment().regionAt(store.project.regions, { x: 24, y: 24 })).toBe(top);
      expect(new PlaceContainment().regionAt(store.project.regions, { x: 64, y: 64 })).toBeUndefined();
      const rows = new GazetteerIndex().rows(store.project);
      expect(rows.find((row) => row.name === 'Keep')?.containingRegionLabel).toBe('Top realm');
      const row = rows.find((entry) => entry.name === 'Top realm');
      expect(row).toBeDefined();
      expect(store.goToPlace(row!.target)).toBe('selected');
      expect(store.selectedRegion()).toBe(top);
    }

    store.loadProject(createMapProject({ width: 256, height: 256 }));
    store.project.regions.push(region(custom));
    const prior = JSON.stringify(store.project.regions);
    store.setGenerationClient({
      generate: async () => ({
        columns: store.project.columns, rows: store.project.rows,
        terrain: store.project.terrain.slice(), biome: store.project.biome.slice(), symbols: [],
      }),
      dispose: () => undefined,
    });
    expect(await store.generateMapFromDialog({ seed: 7, style: 'islands', landAmount: 0.4, decorate: false }, false)).toBe('applied');
    expect(store.project.regions).toEqual([]);
    store.undo();
    expect(JSON.stringify(store.project.regions)).toBe(prior);
    store.redo();
    expect(store.project.regions).toEqual([]);

    const source = createMapProject({ width: 256, height: 256 });
    source.regions.push(
      region({ ...custom, name: 'Contained', points: [{ x: 80, y: 80 }, { x: 160, y: 80 }, { x: 160, y: 160 }, { x: 80, y: 160 }] }),
      region({ ...custom, name: 'Clipped', points: [{ x: 16, y: 16 }, { x: 240, y: 16 }, { x: 240, y: 240 }, { x: 16, y: 240 }] }),
    );
    const options = { area: { x: 64, y: 64, width: 128, height: 128 }, scale: 2 as const, name: 'Detail', addCoastlineDetail: false };
    const detail = buildDetailProject(source, options);
    expect(detail.regions.map((r) => r.name)).toEqual(['Contained', 'Clipped']);
    for (const item of detail.regions) expect(item).toMatchObject(custom);
    expect(detail.regions[0].points).toEqual(source.regions[0].points.map((p) => ({ x: (p.x - options.area.x) * options.scale, y: (p.y - options.area.y) * options.scale })));
    expect(detail.regions[1].ringStarts).toBeDefined();
    expect(hitTestRegion([detail.regions[1]], { x: 128, y: 128 }, 4)).toBe(0);
    expect(source.regions[0].points[0]).toEqual({ x: 80, y: 80 });
  });
});
