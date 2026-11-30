import { TestBed } from '@angular/core/testing';
import { BiomeCode, TerrainCode } from '../map/catalog';
import type { Point } from '../map/coordinates';
import { validateGenerationOptions } from '../map/generation-options';
import { isLandSegment } from '../map/land-segment';
import {
  CELL_SIZE,
  createMapProject,
  type MapProject,
} from '../map/map-project';
import {
  MAX_PATHS,
  MAX_PATH_POINTS,
  type GeneratedRoad,
  type PlacedPath,
} from '../map/paths';
import { parseProjectFile, serializeProject } from '../map/project-file';
import { MAX_SYMBOLS } from '../map/symbols';
import type { GeneratedRoadLink } from '../map/world-road-network';
import { EditorStore } from './editor-store';
import type { GenerationResult } from './generation-protocol';
import {
  admitGenerationItems,
  checkGenerationResult,
} from './generation-result';

const tolerance = 0.000001;
const size = { width: 512, height: 512 };
const a = { x: 50, y: 50 },
  b = { x: 250, y: 50 },
  c = { x: 350, y: 150 };
const key = (p: Point) => `${p.x},${p.y}`;

function project(dimensions = size): MapProject {
  const p = createMapProject(dimensions);
  p.terrain.fill(TerrainCode.Land);
  p.biome.fill(BiomeCode.Grass);
  p.terrain.fill(TerrainCode.Sea, (p.rows - 1) * p.columns);
  p.biome.fill(BiomeCode.None, (p.rows - 1) * p.columns);
  return p;
}

function road(points: Point[], dashed = false): GeneratedRoad {
  return {
    kind: 'road',
    geometry: 'linear',
    width: dashed ? 2 : 3,
    points: points.map((p) => ({ ...p })),
    ...(dashed ? { lineStyle: 'dashed' as const } : {}),
  };
}

interface Delivery extends GenerationResult {
  paths: GeneratedRoad[];
}
type Encoding = 'modern' | 'explicit' | 'implicit';

function delivery(
  paths = [road([a, b]), road([a, { x: 150, y: 50 }, b, c], true)],
  encoding: Encoding = 'modern',
  dimensions = size,
): Delivery {
  const p = project(dimensions);
  const anchors: Point[] = [];
  const index = (point: Point) => {
    const found = anchors.findIndex((p) => key(p) === key(point));
    if (found >= 0) return found;
    anchors.push({ ...point });
    return anchors.length - 1;
  };
  const links: GeneratedRoadLink[] = paths.map((path, pathIndex) => ({
    fromSettlement: index(path.points[0]),
    toSettlement: index(path.points.at(-1)!),
    mode: path.lineStyle === 'dashed' ? 'track' : 'main',
    legs: [{ pathIndex, startVertex: 0, endVertex: path.points.length - 1 }],
  }));
  return {
    columns: p.columns,
    rows: p.rows,
    terrain: p.terrain,
    biome: p.biome,
    symbols: anchors.map((p, i) => ({
      ...p,
      kind: i === 0 ? 'star-circle' : 'big-dot',
      scale: 1,
    })),
    settlementCount: anchors.length,
    paths,
    ...(encoding === 'modern'
      ? { roadLinks: links }
      : encoding === 'explicit'
        ? { roadSpanCounts: paths.map(() => 1) }
        : {}),
  };
}

function checked(value: Delivery) {
  const result = checkGenerationResult(
    value,
    project({
      width: value.columns * CELL_SIZE,
      height: value.rows * CELL_SIZE,
    }),
  );
  expect(
    result,
    'valid overlapping generated links must be normalized, not rejected',
  ).not.toBeNull();
  if (!result) throw new Error('Valid generated road delivery rejected');
  return result;
}

function segments(paths: readonly PlacedPath[]) {
  return paths.flatMap((path) =>
    path.points.slice(1).map((b, i) => ({ a: path.points[i], b, path })),
  );
}

function overlapLength(a: Point, b: Point, c: Point, d: Point): number {
  const dx = b.x - a.x,
    dy = b.y - a.y,
    length = Math.hypot(dx, dy);
  if (!length) return 0;
  const distance = (p: Point) =>
    Math.abs((p.x - a.x) * dy - (p.y - a.y) * dx) / length;
  if (distance(c) > tolerance || distance(d) > tolerance) return 0;
  const project = (p: Point) => ((p.x - a.x) * dx + (p.y - a.y) * dy) / length;
  const low = Math.min(project(c), project(d)),
    high = Math.max(project(c), project(d));
  return Math.max(0, Math.min(length, high) - Math.max(0, low));
}

function unique(paths: readonly PlacedPath[]): void {
  const edges = segments(paths);
  for (const [i, edge] of edges.entries())
    for (const other of edges.slice(0, i))
      expect(
        overlapLength(edge.a, edge.b, other.a, other.b),
        'shared collinear segment interiors have one drawable copy',
      ).toBeLessThanOrEqual(tolerance);
}

function connected(
  paths: readonly PlacedPath[],
  from: Point,
  to: Point,
): boolean {
  const vertices = new Map<string, Point>();
  for (const edge of segments(paths)) {
    vertices.set(key(edge.a), edge.a);
    vertices.set(key(edge.b), edge.b);
  }
  if (!vertices.has(key(from)) || !vertices.has(key(to))) return false;
  const graph = new Map<string, Set<string>>();
  for (const edge of segments(paths)) {
    const dx = edge.b.x - edge.a.x,
      dy = edge.b.y - edge.a.y,
      squared = dx * dx + dy * dy;
    const along = (p: Point) =>
      ((p.x - edge.a.x) * dx + (p.y - edge.a.y) * dy) / squared;
    const on = [...vertices.values()]
      .filter((p) => {
        const t = along(p);
        return (
          t >= 0 &&
          t <= 1 &&
          Math.hypot(p.x - edge.a.x - t * dx, p.y - edge.a.y - t * dy) <= 1e-9
        );
      })
      .sort((a, b) => along(a) - along(b));
    for (let i = 1; i < on.length; i++) {
      for (const [p, q] of [
        [on[i - 1], on[i]],
        [on[i], on[i - 1]],
      ]) {
        const neighbors = graph.get(key(p)) ?? new Set<string>();
        neighbors.add(key(q));
        graph.set(key(p), neighbors);
      }
    }
  }
  const pending = [key(from)],
    visited = new Set(pending);
  for (let i = 0; i < pending.length; i++)
    for (const next of graph.get(pending[i]) ?? []) {
      if (!visited.has(next)) {
        visited.add(next);
        pending.push(next);
      }
    }
  return visited.has(key(to));
}

function preserveLinks(paths: readonly PlacedPath[], original: Delivery): void {
  const endpoints = original.roadLinks
    ? original.roadLinks.map((link) => ({
        from: original.symbols[link.fromSettlement],
        to: original.symbols[link.toSettlement],
      }))
    : original.paths.map((source) => ({
        from: source.points[0],
        to: source.points.at(-1)!,
      }));
  for (const { from, to } of endpoints)
    expect(
      connected(paths, from, to),
      'each original settlement endpoint remains exactly connected',
    ).toBe(true);
  for (const source of original.paths) {
    // Check branch interiors too, not only terminal connectivity through some other route.
    for (const edge of segments([source])) {
      const midpoint = {
        x: (edge.a.x + edge.b.x) / 2,
        y: (edge.a.y + edge.b.y) / 2,
      };
      const covered = segments(paths).some(({ a, b }) => {
        const dx = b.x - a.x,
          dy = b.y - a.y,
          squared = dx * dx + dy * dy;
        const t = ((midpoint.x - a.x) * dx + (midpoint.y - a.y) * dy) / squared;
        return (
          t >= 0 &&
          t <= 1 &&
          Math.hypot(midpoint.x - a.x - t * dx, midpoint.y - a.y - t * dy) <=
            tolerance
        );
      });
      expect(covered, 'continuous nonshared branches are not discarded').toBe(
        true,
      );
    }
  }
}

function retained(pathRoom: number, symbolRoom = MAX_SYMBOLS): MapProject {
  const p = project();
  p.paths = Array.from({ length: MAX_PATHS - pathRoom }, () =>
    road([
      { x: 10, y: 10 },
      { x: 30, y: 10 },
    ]),
  );
  p.symbols = Array.from({ length: MAX_SYMBOLS - symbolRoom }, () => ({
    kind: 'conifer',
    x: 10,
    y: 10,
    scale: 1,
  }));
  return p;
}

function options() {
  const result = validateGenerationOptions({
    seed: 42,
    generator: 'world',
    style: 'pangaea',
    landAmount: 0.7,
    decorate: false,
    rivers: 'none',
    roads: 'all',
    settlements: 'some',
    settlementStyle: 'markers',
  });
  if (!result.ok) throw new Error(result.reason);
  return result.options;
}

describe('FX1 generated road interior contracts', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('FX1 shared interiors merge subdivisions partial overlap reverse traversal and distance tolerance', () => {
    const fixtures = [
      [road([a, b]), road([a, { x: 150, y: 50 }, b, c])],
      [road([a, b]), road([a, b, c])],
      [
        road([a, b]),
        road([
          { x: 350, y: 150 },
          { x: 220, y: 50 },
          { x: 100, y: 50 },
          { x: 50, y: 150 },
        ]),
      ],
      [
        road([a, b]),
        road([
          a,
          { x: 100, y: 50 + tolerance / 2 },
          { x: 220, y: 50 + tolerance / 2 },
          c,
        ]),
      ],
    ];
    for (const paths of fixtures) {
      const source = delivery(paths),
        result = checked(source);
      unique(result.paths);
      preserveLinks(result.paths, source);
      expect(checked(source).paths).toEqual(result.paths);
    }
  });

  it('FX1 touching crossing and distinct parallel roads keep independent geometry', () => {
    for (const paths of [
      [road([a, b]), road([b, c])],
      [
        road([a, b]),
        road([
          { x: 150, y: 10 },
          { x: 150, y: 150 },
        ]),
      ],
      [
        road([a, b]),
        road([
          { x: 50, y: 50 + tolerance * 2 },
          { x: 250, y: 50 + tolerance * 2 },
        ]),
      ],
    ]) {
      const source = delivery(paths),
        result = checked(source);
      expect(result.paths).toEqual(paths);
      preserveLinks(result.paths, source);
    }
  });

  it('FX1 shared main trunk stays solid and capacity admits whole links without false omissions', () => {
    const source = delivery();
    source.paths.splice(
      1,
      1,
      road([a, { x: 150, y: 50 }], true),
      road([{ x: 150, y: 50 }, b, c], true),
    );
    source.roadLinks![1].legs = [
      { pathIndex: 1, startVertex: 0, endVertex: 1 },
      { pathIndex: 2, startVertex: 0, endVertex: 2 },
    ];
    const normalized = checked(source);
    unique(normalized.paths);
    const withSpace = admitGenerationItems(normalized, project());
    preserveLinks(withSpace.paths, source);
    const trunk = segments(withSpace.paths).filter(
      (edge) => overlapLength(edge.a, edge.b, a, b) > tolerance,
    );
    expect(trunk.length).toBeGreaterThan(0);
    for (const edge of trunk) {
      expect(edge.path.lineStyle ?? 'solid').toBe('solid');
      expect(edge.path.width).toBeCloseTo(3);
    }
    const branch = segments(withSpace.paths).filter(
      (edge) => overlapLength(edge.a, edge.b, b, c) > tolerance,
    );
    expect(branch.length).toBeGreaterThan(0);
    expect(branch.every((edge) => edge.path.lineStyle === 'dashed')).toBe(true);
    const exactRoom = withSpace.paths.length;
    expect(
      exactRoom,
      'shared trunk no longer consumes a separate track span',
    ).toBeLessThan(source.paths.length);
    const admitted = admitGenerationItems(normalized, retained(exactRoom));
    preserveLinks(admitted.paths, source);
    unique(admitted.paths);
    expect(
      admitted.message,
      'normalization itself is not a capacity omission',
    ).toBe('');
    const shortage = admitGenerationItems(normalized, retained(1));
    expect(connected(shortage.paths, a, b)).toBe(true);
    expect(connected(shortage.paths, a, c)).toBe(false);
    expect(
      segments(shortage.paths).some(
        (edge) => overlapLength(edge.a, edge.b, b, c) > tolerance,
      ),
    ).toBe(false);
    expect(shortage.message.length).toBeGreaterThan(0);
    const missingEndpoint = admitGenerationItems(
      normalized,
      retained(MAX_PATHS, 2),
    );
    expect(connected(missingEndpoint.paths, a, b)).toBe(true);
    expect(connected(missingEndpoint.paths, a, c)).toBe(false);
    expect(
      segments(missingEndpoint.paths).some(
        (edge) => overlapLength(edge.a, edge.b, b, c) > tolerance,
      ),
    ).toBe(false);
    expect(missingEndpoint.message.length).toBeGreaterThan(0);
    for (const paths of [
      admitted.paths,
      shortage.paths,
      missingEndpoint.paths,
    ]) {
      expect(paths.length).toBeLessThanOrEqual(MAX_PATHS);
      const g = { ...project(), cellSize: CELL_SIZE };
      for (const path of paths)
        expect(path.points.length).toBeLessThanOrEqual(MAX_PATH_POINTS);
      for (const edge of segments(paths))
        expect(isLandSegment(g, edge.a, edge.b)).toBe(true);
    }
  });

  it('FX1 modern explicit and implicit legacy deliveries share geometry without narrowing legacy styles', () => {
    let expected: PlacedPath[] | undefined;
    for (const encoding of ['modern', 'explicit', 'implicit'] as const) {
      const source = delivery(undefined, encoding),
        result = checked(source);
      unique(result.paths);
      preserveLinks(result.paths, source);
      const admitted = admitGenerationItems(result, project());
      expect(admitted.message).toBe('');
      if (expected) expect(result.paths).toEqual(expected);
      else expected = result.paths;
    }
    const main = road([a, b]);
    main.width = 7;
    main.color = '#876543';
    const track = road([b, c], true);
    track.width = 5;
    track.color = '#765432';
    for (const encoding of ['explicit', 'implicit'] as const)
      expect(checked(delivery([main, track], encoding)).paths).toEqual([
        main,
        track,
      ]);
    const explicit = delivery(
      [
        road([a, { x: 150, y: 50 }]),
        road([{ x: 150, y: 50 }, b]),
        road([a, { x: 100, y: 50 }, b, c]),
      ],
      'explicit',
    );
    explicit.symbols = delivery().symbols;
    explicit.settlementCount = explicit.symbols.length;
    explicit.roadSpanCounts = [2, 1];
    const spans = checked(explicit);
    unique(spans.paths);
    expect(connected(spans.paths, a, b)).toBe(true);
    expect(connected(spans.paths, a, c)).toBe(true);
  });

  it('FX1 malformed overlapping deliveries fail atomically with undo and redo preserved at both sizes', async () => {
    const store = TestBed.runInInjectionContext(() => new EditorStore());
    try {
      for (const dimensions of [size, { width: 768, height: 512 }]) {
        const malformed: Delivery[] = [];
        const change = (
          edit: (value: Delivery) => void,
          encoding: Encoding = 'modern',
        ) => {
          const value = delivery(undefined, encoding, dimensions);
          edit(value);
          malformed.push(value);
        };
        change((p) => {
          p.roadSpanCounts = [0, 2];
        }, 'explicit');
        change((p) => {
          p.roadSpanCounts = [1];
        }, 'explicit');
        change((p) => {
          p.roadLinks![0].legs[0].pathIndex = p.paths.length;
        });
        change((p) => {
          p.roadLinks![1].legs[0].startVertex = 1;
        });
        change((p) => {
          p.paths[1].points[2].x = NaN;
        });
        change((p) => {
          p.paths[0].points = Array.from(
            { length: MAX_PATH_POINTS + 1 },
            (_, i) => ({
              x: a.x + ((b.x - a.x) * i) / MAX_PATH_POINTS,
              y: a.y,
            }),
          );
          p.roadLinks![0].legs[0].endVertex = MAX_PATH_POINTS;
        });
        change((p) => {
          const i =
            Math.floor(b.y / CELL_SIZE) * p.columns +
            Math.floor(b.x / CELL_SIZE);
          p.terrain[i] = TerrainCode.Water;
          p.biome[i] = BiomeCode.None;
        });
        change((p) => {
          p.paths.push(
            road([
              { x: 30, y: 200 },
              { x: 100, y: 200 },
            ]),
          );
        });
        for (const value of malformed) {
          expect(checkGenerationResult(value, project(dimensions))).toBeNull();
          store.loadProject(project());
          const original = serializeProject(store.project);
          store.setMapTitle('First edit');
          const first = serializeProject(store.project);
          store.setMapTitle('Second edit');
          const second = serializeProject(store.project);
          store.undo();
          expect(serializeProject(store.project)).toBe(first);
          expect(store.canUndo()).toBe(true);
          expect(store.canRedo()).toBe(true);
          store.setGenerationClient({
            generate: async () => value,
            dispose: () => undefined,
          });
          expect(
            await store.generateMapFromDialog(options(), false, dimensions),
          ).toBe('failed');
          expect(serializeProject(store.project)).toBe(first);
          expect(store.canUndo()).toBe(true);
          expect(store.canRedo()).toBe(true);
          store.redo();
          expect(serializeProject(store.project)).toBe(second);
          store.undo();
          store.undo();
          expect(serializeProject(store.project)).toBe(original);
        }
      }
    } finally {
      store.setGenerationClient(null);
    }
  }, 60000);

  it('FX1 Open and Keep preserve existing overlapping saved roads', async () => {
    const source = delivery();
    const saved = project();
    saved.paths = source.paths;
    const parsed = parseProjectFile(serializeProject(saved));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.project.paths).toEqual(saved.paths);
    const store = TestBed.runInInjectionContext(() => new EditorStore());
    try {
      store.loadProject(parsed.project);
      const before = structuredClone(store.project.paths);
      const output = delivery([
        road([
          { x: 50, y: 250 },
          { x: 250, y: 250 },
        ]),
      ]);
      store.setGenerationClient({
        generate: async () => output,
        dispose: () => undefined,
      });
      expect(await store.generateMapFromDialog(options(), true)).toBe(
        'applied',
      );
      expect(store.project.paths.slice(0, before.length)).toEqual(before);
      expect(store.project.paths.length).toBeGreaterThan(before.length);
      store.undo();
      expect(store.project.paths).toEqual(before);
      store.redo();
      expect(store.project.paths.slice(0, before.length)).toEqual(before);
    } finally {
      store.setGenerationClient(null);
    }
  }, 60000);
});
