import type { Signal } from '@angular/core';
import { DEFAULT_BRUSH_RADIUS, rasterizeSegment } from '../map/brush';
import { BiomeCode, TerrainCode } from '../map/catalog';
import { buildCoastlineLayers, countCoastalCells } from '../map/coastline-cap';
import type { Point } from '../map/coordinates';
import {
  CELL_SIZE,
  createMapProject,
  type MapProject,
} from '../map/map-project';
import { parseProjectFile, serializeProject } from '../map/project-file';
import { renderCells } from '../map/raster-renderer';
import {
  createCoastlineSchedule,
  defersStrokeCoastline,
  LIVE_COASTLINE_MAX_CELLS,
} from './coastline-schedule';
import { EditorStore } from './editor-store';
import type { FrameScheduler } from './frame-throttle';
import { buildMapLayers } from './png-export';
import { ALL_TOOLS } from './tools';

type Shape = 'hard' | 'soft' | 'rough';
interface ShapePreferences {
  readonly brushShape: Signal<Shape>;
  readonly effectiveBrushFootprint: Signal<
    Readonly<{ radius: number; shape: Shape }>
  >;
  setBrushShape(input: unknown): void;
}
const raster: (
  grid: MapProject,
  from: Point,
  to: Point,
  radius: number,
  shape?: Shape,
) => number[] = rasterizeSegment;
const SHAPES: readonly Shape[] = ['hard', 'soft', 'rough'];
const FROM = { x: 70, y: 82 };
const TO = { x: 190, y: 126 };
const RADIUS = 48;

function preferences(store: EditorStore): ShapePreferences {
  const result = store as unknown as ShapePreferences;
  expect(
    typeof result.setBrushShape,
    'B1 exposes a validated shape preference setter',
  ).toBe('function');
  expect(typeof result.brushShape, 'B1 exposes a read-only shape signal').toBe(
    'function',
  );
  expect(
    typeof result.effectiveBrushFootprint,
    'B1 exposes the captured preview footprint',
  ).toBe('function');
  return result;
}

function setup(
  shape: Shape,
  project = createMapProject({ width: 256, height: 192 }),
): EditorStore {
  const store = new EditorStore();
  store.loadProject(project);
  preferences(store).setBrushShape(shape);
  store.setBrushRadius(RADIUS);
  store.selectTool('land');
  return store;
}

function stroke(
  store: EditorStore,
  points: readonly Point[] = [FROM, TO],
): void {
  store.beginStroke(points[0]);
  for (const point of points.slice(1)) store.extendStroke(point);
  store.endStroke();
}

function cells(project: MapProject) {
  return {
    terrain: Array.from(project.terrain),
    biome: Array.from(project.biome),
  };
}

function mixedProject(): MapProject {
  const project = createMapProject({ width: 256, height: 192 });
  for (let i = 0; i < project.terrain.length; i++) {
    project.terrain[i] = [TerrainCode.Land, TerrainCode.Water, TerrainCode.Sea][
      i % 3
    ];
    project.biome[i] = i % 3 === 0 ? BiomeCode.Forest : BiomeCode.None;
  }
  return project;
}

function footprint(
  project: MapProject,
  shape: Shape,
  radius = RADIUS,
): Set<number> {
  return new Set(raster(project, FROM, TO, radius, shape));
}

function pixels(project: MapProject): Uint8ClampedArray {
  const buffer = {
    width: project.columns,
    height: project.rows,
    data: new Uint8ClampedArray(project.columns * project.rows * 4),
  };
  renderCells(project, buffer);
  return buffer.data;
}

function frames() {
  const waiting = new Map<number, () => void>();
  let next = 1;
  const scheduler: FrameScheduler = {
    request(callback) {
      const id = next++;
      waiting.set(id, callback);
      return id;
    },
    cancel(id) {
      waiting.delete(id);
    },
  };
  return {
    scheduler,
    count: () => waiting.size,
    fire() {
      const callbacks = [...waiting.values()];
      waiting.clear();
      callbacks.forEach((callback) => callback());
    },
  };
}

describe('B1 editor brush shape contracts', () => {
  it('B1 strokes are invariant to prior edits repeated points and horizontal or oblique subdivisions', () => {
    for (const shape of ['soft', 'rough'] as const) {
      for (const to of [TO, { x: TO.x, y: FROM.y }]) {
        const direct = setup(shape);
        stroke(direct, [FROM, to]);
        const sampled = setup(shape);
        stroke(sampled, [{ x: 8, y: 8 }]);
        sampled.undo();
        const midpoint = { x: (FROM.x + to.x) / 2, y: (FROM.y + to.y) / 2 };
        stroke(sampled, [FROM, FROM, midpoint, midpoint, to, to]);
        expect(cells(sampled.project)).toEqual(cells(direct.project));
        stroke(sampled, [FROM, midpoint, to]);
        expect(cells(sampled.project)).toEqual(cells(direct.project));
        const reversed = setup(shape);
        stroke(reversed, [to, midpoint, FROM]);
        expect(cells(reversed.project)).toEqual(cells(direct.project));
      }
    }
  });

  it('B1 active stroke and preview retain captured shape and radius until the next stroke', () => {
    const store = setup('soft');
    const prefs = preferences(store);
    expect(prefs.effectiveBrushFootprint()).toEqual({
      radius: RADIUS,
      shape: 'soft',
    });
    store.beginStroke(FROM);
    prefs.setBrushShape('rough');
    store.setBrushRadius(RADIUS * 2);
    expect(prefs.brushShape()).toBe('rough');
    expect(prefs.effectiveBrushFootprint()).toEqual({
      radius: RADIUS,
      shape: 'soft',
    });
    store.extendStroke(TO);
    store.endStroke();
    const reference = setup('soft');
    stroke(reference);
    expect(cells(store.project)).toEqual(cells(reference.project));
    expect(prefs.effectiveBrushFootprint()).toEqual({
      radius: RADIUS * 2,
      shape: 'rough',
    });
    store.loadProject(createMapProject({ width: 256, height: 192 }));
    stroke(store);
    const nextReference = setup('rough');
    nextReference.setBrushRadius(RADIUS * 2);
    stroke(nextReference);
    expect(cells(store.project)).toEqual(cells(nextReference.project));
  });

  it('B1 every shape retains terrain and all seven biome rules only inside its footprint', () => {
    for (const shape of SHAPES) {
      for (const tool of ALL_TOOLS.filter((tool) => tool.brush)) {
        const source = mixedProject();
        const before = cells(source);
        const covered = footprint(source, shape);
        expect(covered.size).toBeGreaterThan(0);
        expect(covered.size).toBeLessThan(source.terrain.length);
        const store = setup(shape, source);
        store.selectTool(tool.id);
        stroke(store);
        const brush = tool.brush!;
        const expected = before.terrain.map((terrain, i) => {
          const biome = before.biome[i];
          if (!covered.has(i)) return [terrain, biome];
          // Wilds paint an overlay and never change terrain or biome.
          if (brush.kind === 'wilds') return [terrain, biome];
          if (brush.kind === 'biome') {
            return [
              terrain,
              terrain === TerrainCode.Land ? brush.biome : biome,
            ];
          }
          if (brush.terrain === TerrainCode.Land) {
            return [
              TerrainCode.Land,
              terrain === TerrainCode.Land ? biome : BiomeCode.Grass,
            ];
          }
          return [brush.terrain, BiomeCode.None];
        });
        expect(cells(store.project)).toEqual({
          terrain: expected.map(([terrain]) => terrain),
          biome: expected.map(([, biome]) => biome),
        });
      }
    }
  });

  it('B1 every shape respects current and destination Land and Water locks while painting eligible cells', () => {
    const area = (terrain: number) =>
      terrain === TerrainCode.Land ? 'land' : 'water';
    for (const shape of SHAPES) {
      for (const locked of ['land', 'water'] as const) {
        for (const tool of ALL_TOOLS.filter((tool) => tool.brush)) {
          const source = mixedProject();
          const before = cells(source);
          const covered = footprint(source, shape);
          const store = setup(shape, source);
          store.setLayerLocked(locked, true);
          store.selectTool(tool.id);
          stroke(store);
          const brush = tool.brush!;
          const expected = before.terrain.map((terrain, i) => {
            const biome = before.biome[i];
            let nextTerrain = terrain;
            let nextBiome = biome;
            if (brush.kind === 'biome' && terrain === TerrainCode.Land)
              nextBiome = brush.biome;
            if (brush.kind === 'terrain') {
              nextTerrain = brush.terrain;
              nextBiome =
                nextTerrain === TerrainCode.Land
                  ? terrain === TerrainCode.Land
                    ? biome
                    : BiomeCode.Grass
                  : BiomeCode.None;
            }
            return !covered.has(i) ||
              area(terrain) === locked ||
              area(nextTerrain) === locked
              ? [terrain, biome]
              : [nextTerrain, nextBiome];
          });
          expect(cells(store.project)).toEqual({
            terrain: expected.map(([terrain]) => terrain),
            biome: expected.map(([, biome]) => biome),
          });
        }
      }
    }
  });

  it('B1 changed dabs and drags have exactly one reversible step and no-op strokes stay clean', () => {
    for (const shape of SHAPES) {
      for (const points of [[FROM], [FROM, TO, { x: 210, y: 70 }]]) {
        const store = setup(shape, mixedProject());
        const before = cells(store.project);
        stroke(store, points);
        const after = cells(store.project);
        expect(after).not.toEqual(before);
        expect(store.canUndo()).toBe(true);
        store.undo();
        expect(cells(store.project)).toEqual(before);
        expect(store.canUndo()).toBe(false);
        store.redo();
        expect(cells(store.project)).toEqual(after);
        expect(store.canRedo()).toBe(false);
      }
      for (const blocked of [false, true]) {
        const store = setup(shape);
        if (blocked) store.setLayerLocked('land', true);
        else store.selectTool('sea');
        const saved = serializeProject(store.project);
        const dirty = store.documentDirty();
        const changed = vi.fn();
        const subscription = store.regionChanged.subscribe(changed);
        stroke(store);
        expect(serializeProject(store.project)).toBe(saved);
        expect(store.canUndo()).toBe(false);
        expect(store.documentDirty()).toBe(dirty);
        expect(changed).not.toHaveBeenCalled();
        subscription.unsubscribe();
      }
    }
  });

  it('B1 preference validates input stays out of document state and survives New Open and resized Generate', async () => {
    const store = new EditorStore();
    const prefs = preferences(store);
    expect(prefs.brushShape()).toBe('hard');
    expect(prefs.effectiveBrushFootprint()).toEqual({
      radius: DEFAULT_BRUSH_RADIUS,
      shape: 'hard',
    });
    const saved = serializeProject(store.project);
    const dirty = store.documentDirty();
    const revision = store.documentRevision();
    prefs.setBrushShape('rough');
    for (const invalid of [
      '',
      'Soft',
      'square',
      null,
      undefined,
      {},
      1,
      '__proto__',
    ]) {
      prefs.setBrushShape(invalid);
      expect(prefs.brushShape()).toBe('rough');
    }
    expect(serializeProject(store.project)).toBe(saved);
    expect(store.documentDirty()).toBe(dirty);
    expect(store.documentRevision()).toBe(revision);
    expect(store.canUndo()).toBe(false);
    for (const tool of ALL_TOOLS) {
      store.selectTool(tool.id);
      expect(prefs.brushShape()).toBe('rough');
    }
    store.newProject({ width: 128, height: 96 });
    expect(prefs.brushShape()).toBe('rough');
    const parsed = parseProjectFile(saved);
    if (!parsed.ok) throw new Error(parsed.error);
    store.loadProject(parsed.project);
    expect(prefs.brushShape()).toBe('rough');
    const target = { width: 101, height: 67 };
    store.setGenerationClient({
      generate: async (request) => {
        expect({ width: request.width, height: request.height }).toEqual(
          target,
        );
        const result = createMapProject(target);
        return {
          columns: result.columns,
          rows: result.rows,
          terrain: result.terrain,
          biome: result.biome,
          symbols: [],
        };
      },
      dispose() {},
    });
    expect(
      await store.generateMapFromDialog(
        { seed: 17, style: 'islands', landAmount: 0.6, decorate: false },
        false,
        target,
      ),
    ).toBe('applied');
    expect({
      width: store.project.width,
      height: store.project.height,
    }).toEqual(target);
    expect(prefs.brushShape()).toBe('rough');
    store.setGenerationClient(null);
  });

  it('B1 old files and shaped terrain and biome round trips do not store a brush preference or seed', () => {
    const legacy = serializeProject(mixedProject());
    const parsedLegacy = parseProjectFile(legacy);
    expect(parsedLegacy.ok).toBe(true);
    for (const shape of ['soft', 'rough'] as const) {
      const store = setup(shape);
      stroke(store);
      store.selectTool('snow');
      stroke(store, [FROM, { x: 130, y: 104 }]);
      const before = cells(store.project);
      const saved = serializeProject(store.project);
      const parsed = parseProjectFile(saved);
      if (!parsed.ok) throw new Error(parsed.error);
      const reopened = setup('hard', parsed.project);
      expect(cells(reopened.project)).toEqual(before);
      expect(serializeProject(reopened.project)).toBe(saved);
      const schemaKeys = (value: unknown): string[] => {
        if (!value || typeof value !== 'object') return [];
        return Object.entries(value).flatMap(([key, child]) => [
          key,
          ...schemaKeys(child),
        ]);
      };
      const keys = schemaKeys(JSON.parse(saved));
      expect(
        keys.filter((key) => /brushShape|strokeSeed|brushSeed/i.test(key)),
      ).toEqual([]);
      expect(Object.keys(JSON.parse(saved))).toEqual(
        Object.keys(JSON.parse(legacy)),
      );
      expect(Object.keys(JSON.parse(saved).settings)).toEqual(
        Object.keys(JSON.parse(legacy).settings),
      );
    }
  });

  it('B1 hover and preference changes leave committed cells history raster events and coast unchanged', () => {
    const store = setup('soft');
    stroke(store);
    const saved = serializeProject(store.project);
    const before = pixels(store.project);
    const coast = buildMapLayers(store.project, 'coloured');
    const revision = store.documentRevision();
    const changed = vi.fn();
    const subscription = store.regionChanged.subscribe(changed);
    for (const shape of SHAPES) {
      preferences(store).setBrushShape(shape);
      store.setBrushRadius(RADIUS + 4);
      store.setPointer({ x: 100, y: 90 });
      store.setPointer(null);
      expect(serializeProject(store.project)).toBe(saved);
      expect(pixels(store.project)).toEqual(before);
      expect(buildMapLayers(store.project, 'coloured')).toEqual(coast);
    }
    expect(store.documentRevision()).toBe(revision);
    expect(changed).not.toHaveBeenCalled();
    store.undo();
    expect(store.canUndo()).toBe(false);
    subscription.unsubscribe();
  });

  it('B1 shaped projects retain the strict coastal cap independently of brush preference', () => {
    for (const shape of SHAPES) {
      const store = setup(shape);
      stroke(store);
      const count = countCoastalCells(store.project);
      expect(count).toBeGreaterThan(0);
      const retained = buildCoastlineLayers(
        store.project,
        'parchment',
        undefined,
        count,
      );
      expect(retained.capped).toBe(false);
      expect(retained.geometry.fringe.length).toBeGreaterThan(0);
      const capped = buildCoastlineLayers(
        store.project,
        'parchment',
        undefined,
        count - 1,
      );
      expect(capped.capped).toBe(true);
      expect(capped.geometry.fringe.length).toBe(0);
      expect(capped.look).toBeNull();
    }
  });

  it('B1 each shape streams raster changes and preserves frame coalescing deferral and no-op scheduling', () => {
    const side = Math.sqrt(LIVE_COASTLINE_MAX_CELLS);
    expect(Number.isInteger(side)).toBe(true);
    for (const shape of SHAPES) {
      for (const columns of [side, side + 1]) {
        const store = setup(
          shape,
          createMapProject({
            width: columns * CELL_SIZE,
            height: side * CELL_SIZE,
          }),
        );
        const frame = frames();
        const builds: Array<{ terrain: Uint8Array; biome: Uint8Array }> = [];
        const schedule = createCoastlineSchedule(
          () =>
            builds.push({
              terrain: store.project.terrain.slice(),
              biome: store.project.biome.slice(),
            }),
          frame.scheduler,
          {
            strokeActive: () => store.strokeActive(),
            deferStrokes: () =>
              defersStrokeCoastline(store.project.columns, store.project.rows),
          },
        );
        const initial = pixels(store.project);
        let changed = 0;
        const subscriptions = [
          store.regionChanged.subscribe(() => {
            changed++;
            expect(store.strokeActive()).toBe(true);
            schedule.regionChanged();
          }),
          store.strokeEnded.subscribe(() => schedule.strokeEnded()),
        ];
        try {
          const deferred = columns * side > LIVE_COASTLINE_MAX_CELLS;
          store.beginStroke(FROM);
          store.extendStroke({ x: 110, y: 94 });
          expect(changed).toBeGreaterThan(0);
          expect(
            pixels(store.project).some((byte, i) => byte !== initial[i]),
          ).toBe(true);
          expect(builds).toHaveLength(0);
          expect(frame.count()).toBe(deferred ? 0 : 1);
          frame.fire();
          expect(builds).toHaveLength(deferred ? 0 : 1);
          store.extendStroke(TO);
          store.extendStroke({ x: 210, y: 126 });
          frame.fire();
          expect(builds).toHaveLength(deferred ? 0 : 2);
          store.endStroke();
          expect(frame.count()).toBe(deferred ? 1 : 0);
          frame.fire();
          expect(builds).toHaveLength(deferred ? 1 : 2);
          const final = builds.at(-1)!;
          expect(
            final.terrain.every((byte, i) => byte === store.project.terrain[i]),
          ).toBe(true);
          expect(
            final.biome.every((byte, i) => byte === store.project.biome[i]),
          ).toBe(true);
          frame.fire();
          expect(builds).toHaveLength(deferred ? 1 : 2);
          const total = builds.length;
          const events = changed;
          stroke(store, [FROM, { x: 110, y: 94 }, TO, { x: 210, y: 126 }]);
          frame.fire();
          expect(changed).toBe(events);
          expect(builds).toHaveLength(total);
          expect(frame.count()).toBe(0);
        } finally {
          subscriptions.forEach((subscription) => subscription.unsubscribe());
          schedule.cancel();
        }
      }
    }
  });
});
