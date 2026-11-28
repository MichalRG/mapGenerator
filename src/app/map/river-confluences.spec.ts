import { TerrainCode } from './catalog';
import { distanceToSegment, type Point } from './coordinates';
import { createMapProject } from './map-project';
import {
  drawPath,
  drawPaths,
  seaRouteDash,
  type PathContext,
} from './path-render';
import type { PlacedPath } from './paths';
import { greyscaleColor, mapThemePalette } from './themes';

class ConfluenceGradient implements CanvasGradient {
  readonly stops: [number, string][] = [];
  constructor(readonly axis: number[]) {}
  addColorStop(offset: number, color: string): void {
    this.stops.push([offset, color]);
  }
}

interface ConfluencePaint {
  kind: 'fill' | 'stroke';
  value: string | ConfluenceGradient;
  rings: Point[][];
  clips: Point[][][];
  width: number;
  dash: number[];
}

function recordConfluence() {
  const paints: ConfluencePaint[] = [];
  let rings: Point[][] = [];
  let state = {
    fillStyle: '#112233' as string | ConfluenceGradient,
    strokeStyle: '#445566' as string | ConfluenceGradient,
    globalAlpha: 0.7,
    lineWidth: 3,
    lineCap: 'butt',
    lineJoin: 'bevel',
    dash: [3, 5],
    clips: [] as Point[][][],
  };
  const initial = structuredClone(state);
  const stack: (typeof state)[] = [];
  const target: Record<string, unknown> = {
    save: () =>
      stack.push({ ...state, dash: [...state.dash], clips: [...state.clips] }),
    restore: () => {
      state = stack.pop()!;
    },
    beginPath: () => {
      rings = [];
    },
    moveTo: (x: number, y: number) => rings.push([{ x, y }]),
    lineTo: (x: number, y: number) => rings.at(-1)!.push({ x, y }),
    closePath: () => {},
    clip: () => state.clips.push(structuredClone(rings)),
    fill: () =>
      paints.push({
        kind: 'fill',
        value: state.fillStyle,
        rings: structuredClone(rings),
        clips: structuredClone(state.clips),
        width: state.lineWidth,
        dash: [...state.dash],
      }),
    stroke: () =>
      paints.push({
        kind: 'stroke',
        value: state.strokeStyle,
        rings: structuredClone(rings),
        clips: structuredClone(state.clips),
        width: state.lineWidth,
        dash: [...state.dash],
      }),
    setLineDash: (dash: number[]) => {
      state.dash = [...dash];
    },
    createLinearGradient: (...axis: number[]) => new ConfluenceGradient(axis),
  };
  const ctx = new Proxy(target, {
    get: (object, key) =>
      key in state ? Reflect.get(state, key) : object[String(key)],
    set: (_object, key, value) => Reflect.set(state, key, value),
  }) as unknown as CanvasRenderingContext2D;
  return {
    ctx,
    paints,
    target,
    initial,
    state: () => state,
    depth: () => stack.length,
  };
}

function inside(rings: Point[][], q: Point): boolean {
  let winding = 0;
  for (const ring of rings)
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i],
        b = ring[(i + 1) % ring.length];
      const cross = (b.x - a.x) * (q.y - a.y) - (q.x - a.x) * (b.y - a.y);
      if (a.y <= q.y && b.y > q.y && cross > 0) winding++;
      if (a.y > q.y && b.y <= q.y && cross < 0) winding--;
    }
  return winding !== 0;
}

function covers(paint: ConfluencePaint, q: Point): boolean {
  if (!paint.clips.every((clip) => inside(clip, q))) return false;
  return paint.kind === 'fill'
    ? inside(paint.rings, q)
    : paint.rings.some((ring) =>
        ring
          .slice(1)
          .some((b, i) => distanceToSegment(q, ring[i], b) < paint.width / 2),
      );
}

function at(paints: ConfluencePaint[], q: Point) {
  return paints.filter((paint) => covers(paint, q)).at(-1)?.value ?? null;
}

function river(points: Point[], width = 32, color?: string): PlacedPath {
  return {
    kind: 'river',
    geometry: 'linear',
    width,
    points,
    ...(color ? { color } : {}),
  };
}

const horizontal = () =>
  river([
    { x: 40, y: 80 },
    { x: 240, y: 80 },
  ]);
const crossing = () =>
  river([
    { x: 180, y: 20 },
    { x: 180, y: 120 },
  ]);

describe('W5 public river compositing', () => {
  it('W5 covers interior banks at T junctions crossings and overlaps in either saved order', () => {
    const palette = mapThemePalette('coloured');
    for (const second of [
      crossing(),
      river([
        { x: 180, y: 20 },
        { x: 180, y: 80 },
      ]),
      river(
        [
          { x: 80, y: 84 },
          { x: 240, y: 84 },
        ],
        16,
      ),
    ]) {
      const first = horizontal();
      const isolated = [first, second].map((path) => {
        const trace = recordConfluence();
        drawPath(trace.ctx, path);
        return trace.paints;
      });
      const probes = [
        { x: 193.5, y: 80 },
        { x: 195.5, y: 79.5 },
        { x: 220, y: 91.3 },
        { x: 150, y: 80 },
        { x: 180, y: 60 },
        { x: 220, y: 80 },
      ];
      const interior = probes.filter((q) =>
        isolated.some((paints) => at(paints, q) === palette.river),
      );
      expect(interior.length).toBeGreaterThan(0);
      expect(
        probes.some(
          (q) =>
            at(isolated[0], q) === palette.river &&
            at(isolated[1], q) === palette.ink,
        ),
        'fixture exposes a later bank inside earlier water',
      ).toBe(true);
      for (const paths of [
        [first, second],
        [second, first],
      ]) {
        const trace = recordConfluence();
        drawPaths(trace.ctx, paths);
        for (const q of interior)
          expect
            .soft(at(trace.paints, q), JSON.stringify(q))
            .toBe(palette.river);
        expect(
          at(trace.paints, { x: 220, y: 95.2 }),
          'exposed outside bank',
        ).toBe(palette.ink);
        expect(
          at(trace.paints, { x: 220, y: 98 }),
          'outside combined footprint',
        ).toBeNull();
      }
    }
  });

  it('W5 does not invent water when only bank footprints meet', () => {
    const first = river(
      [
        { x: 40, y: 80 },
        { x: 240, y: 80 },
      ],
      16,
    );
    const second = river(
      [
        { x: 40, y: 94 },
        { x: 240, y: 94 },
      ],
      16,
    );
    for (const paths of [
      [first, second],
      [second, first],
    ]) {
      const trace = recordConfluence();
      drawPaths(trace.ctx, paths);
      expect(at(trace.paints, { x: 220, y: 80 })).toBe(
        mapThemePalette('coloured').river,
      );
      expect(at(trace.paints, { x: 220, y: 94 })).toBe(
        mapThemePalette('coloured').river,
      );
      expect(at(trace.paints, { x: 220, y: 87 })).toBe(
        mapThemePalette('coloured').ink,
      );
    }
  });

  it('W5 anchors all banks at the first drawable river and preserves interleaved styled strokes', () => {
    const stroke = (
      kind: 'road' | 'sea-route',
      color: string,
      lineStyle: 'solid' | 'dashed' | 'dotted',
      width: number,
    ): PlacedPath => ({
      kind,
      color,
      lineStyle,
      width,
      geometry: 'linear',
      points: [
        { x: 40, y: 80 },
        { x: 240, y: 80 },
      ],
    });
    const paths = [
      river([
        { x: 80, y: 80 },
        { x: 80, y: 80 },
      ]),
      stroke('road', '#aa1100', 'solid', 2),
      horizontal(),
      stroke('sea-route', '#00aa11', 'dashed', 3),
      crossing(),
      stroke('road', '#1100aa', 'dotted', 4),
    ];
    const snapshot = structuredClone(paths);
    const trace = recordConfluence();
    drawPaths(trace.ctx, paths);
    const palette = mapThemePalette('coloured');
    expect(trace.paints.map((paint) => paint.value)).toEqual([
      '#aa1100',
      palette.ink,
      palette.ink,
      palette.river,
      '#00aa11',
      palette.river,
      '#1100aa',
    ]);
    expect(
      trace.paints
        .filter((paint) => paint.kind === 'stroke')
        .map((paint) => [paint.value, paint.width, paint.dash]),
    ).toEqual([
      ['#aa1100', 2, []],
      ['#00aa11', 3, seaRouteDash(3)],
      ['#1100aa', 4, [0, 8]],
    ]);
    expect(paths).toEqual(snapshot);
    expect(trace.depth()).toBe(0);
    expect(trace.state()).toEqual(trace.initial);
  });

  it('W5 empty and non drawable river batches leave non river painting unchanged', () => {
    const degenerate = [
      river([]),
      river([{ x: 80, y: 80 }]),
      river([
        { x: 80, y: 80 },
        { x: 80, y: 80 },
        { x: 80, y: 80 },
      ]),
    ];
    for (const paths of [[], degenerate]) {
      const trace = recordConfluence();
      drawPaths(trace.ctx, paths);
      expect(trace.paints).toEqual([]);
      expect(trace.depth()).toBe(0);
      expect(trace.state()).toEqual(trace.initial);
    }
    const roads: PlacedPath[] = [
      {
        kind: 'road',
        width: 4,
        geometry: 'linear',
        points: [
          { x: 20, y: 20 },
          { x: 200, y: 20 },
        ],
      },
      {
        kind: 'sea-route',
        width: 3,
        geometry: 'linear',
        points: [
          { x: 20, y: 40 },
          { x: 200, y: 40 },
        ],
      },
    ];
    const reference = recordConfluence(),
      trace = recordConfluence();
    drawPaths(reference.ctx, roads);
    drawPaths(trace.ctx, [...degenerate, roads[0], ...degenerate, roads[1]]);
    expect(trace.paints).toEqual(reference.paints);
  });

  it('W5 keeps each river colour and later water wins without obscuring exposed theme ink', () => {
    for (const theme of ['coloured', 'parchment', 'monochrome'] as const) {
      const palette = mapThemePalette(theme);
      const custom = { ...crossing(), color: '#d45a20' };
      const color =
        theme === 'monochrome' ? greyscaleColor(custom.color) : custom.color;
      for (const paths of [
        [horizontal(), custom],
        [custom, horizontal()],
      ]) {
        const trace = recordConfluence();
        drawPaths(trace.ctx, paths, theme);
        expect(at(trace.paints, { x: 180, y: 80 })).toBe(
          paths[1].color ? color : palette.river,
        );
        expect.soft(at(trace.paints, { x: 193.5, y: 80 })).toBe(palette.river);
        expect(at(trace.paints, { x: 220, y: 95.2 })).toBe(palette.ink);
        expect(at(trace.paints, { x: 180, y: 110 })).toBe(color);
      }
    }
  });

  it('W5 moves clipped wet banks below all water while retaining distinct Sea lake and short mouth fades', () => {
    const project = createMapProject({ width: 256, height: 128 });
    project.terrain.fill(TerrainCode.Land);
    const wet = { ...horizontal(), color: '#b04a20' };
    const lake = river(
      [
        { x: 100, y: 110 },
        { x: 110, y: 110 },
      ],
      16,
      '#205ab0',
    );
    for (let row = 0; row < project.rows; row++)
      for (let col = 0; col < project.columns; col++) {
        const x = col * project.cellSize, y = row * project.cellSize;
        if (x >= 200 && y >= 64 && y < 100)
          project.terrain[row * project.columns + col] = TerrainCode.Sea;
        if (x >= 104 && x < 120 && y >= 104 && y < 116)
          project.terrain[row * project.columns + col] = TerrainCode.Water;
      }
    const transverse = river([
      { x: 200, y: 20 },
      { x: 200, y: 120 },
    ]);
    const trace = recordConfluence();
    drawPaths(trace.ctx, [transverse, wet, lake], 'coloured', project);
    const banks = trace.paints.filter(
      (paint) =>
        paint.kind === 'stroke' && paint.value instanceof ConfluenceGradient,
    );
    const water = trace.paints.filter(
      (paint) =>
        paint.kind === 'fill' && paint.value instanceof ConfluenceGradient,
    );
    expect(banks).toHaveLength(0);
    expect(water).toHaveLength(2);
    const palette = mapThemePalette('coloured');
    for (const [index, path, code, crossingX] of [
      [0, wet, TerrainCode.Sea, 200],
      [1, lake, TerrainCode.Water, 104],
    ] as const) {
      const fill = water[index].value as ConfluenceGradient;
      const end = path.points.at(-1)!;
      const reach = Math.min(path.width, end.x - crossingX);
      fill.axis.forEach((value, i) =>
        expect(value).toBeCloseTo([crossingX, end.y, crossingX + reach, end.y][i], 8));
      expect(fill.stops).toEqual([
        [0, path.color],
        [1, palette.terrainColors[code]],
      ]);
      expect(water[index].clips).toEqual([]);
    }
    const isolated = recordConfluence();
    drawPaths(isolated.ctx, [wet], 'coloured', project);
    const coveredBank = Array.from({ length: Math.ceil(wet.width / 0.1) },
      (_, i) => ({ x: 196, y: 80 + i * 0.1 }))
      .find((q) => at(isolated.paints, q) === palette.ink);
    expect(coveredBank, 'fixture exposes an estuary bank inside transverse water').toBeDefined();
    expect
      .soft(
        at(trace.paints, coveredBank!),
        'crossing water covers the estuary bank',
      )
      .toBe(palette.river);
    expect(
      at(trace.paints, { x: 100, y: 88.8 }),
      'exposed land bank keeps its ink',
    ).toBe(palette.ink);
    expect(
      at(trace.paints, { x: 228, y: 80 }),
      'mouth water retains its own gradient',
    ).toBe(water[0].value);
    expect(at(isolated.paints, { x: 239.9, y: 80 }), 'no offshore tail').toBeNull();
    const reversed = recordConfluence();
    drawPaths(reversed.ctx, [wet, transverse, lake], 'coloured', project);
    expect(at(reversed.paints, coveredBank!), 'overlap remains water in the other saved order').toBe(palette.river);
    expect(at(reversed.paints, { x: 228, y: 80 })).toEqual(water[0].value);
    expect(reversed.depth()).toBe(0);
    expect(reversed.state()).toEqual(reversed.initial);
    expect(trace.depth()).toBe(0);
    expect(trace.state()).toEqual(trace.initial);
  });

  it('W5 preserves basic overloads standalone appearance and existing unsupported context errors', () => {
    const standalone = recordConfluence(),
      batch = recordConfluence();
    delete standalone.target['createLinearGradient'];
    delete standalone.target['clip'];
    delete batch.target['createLinearGradient'];
    delete batch.target['clip'];
    drawPath(standalone.ctx as PathContext, horizontal());
    drawPaths(batch.ctx as PathContext, [horizontal()]);
    expect(batch.paints).toEqual(standalone.paints);
    expect(batch.paints.map((paint) => paint.value)).toEqual([
      mapThemePalette('coloured').ink,
      mapThemePalette('coloured').river,
    ]);
    const wet = createMapProject({ width: 256, height: 128 });
    for (const method of ['createLinearGradient', 'clip']) {
      const trace = recordConfluence();
      delete trace.target[method];
      expect(() =>
        drawPaths(trace.ctx, [horizontal()], undefined, wet),
      ).toThrow('river mouths require linear gradients and clipping');
      expect(trace.depth()).toBe(0);
      expect(trace.state()).toEqual(trace.initial);
    }
    const trace = recordConfluence();
    const invalid = { ...horizontal(), kind: 'canal' } as unknown as PlacedPath;
    expect(() => drawPaths(trace.ctx, [horizontal(), invalid])).toThrow(
      'unknown path kind',
    );
    expect(trace.depth()).toBe(0);
    expect(trace.state()).toEqual(trace.initial);
  });
});
