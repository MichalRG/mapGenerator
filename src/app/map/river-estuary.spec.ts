import { TerrainCode } from './catalog';
import { COASTLINE_WIDTH } from './coastline-render';
import { distanceToSegment, type Point } from './coordinates';
import { createMapProject } from './map-project';
import { samplePlacedPath } from './path-geometry';
import { drawPath, drawPaths, type PathContext } from './path-render';
import { DEFAULT_PATH_WIDTH, MAX_PATH_POINTS, type PlacedPath } from './paths';
import type { RiverMouthTerrain } from './river-mouth';
import { greyscaleColor, mapThemePalette } from './themes';

class EstuaryGradient implements CanvasGradient {
  readonly stops: [number, string][] = [];
  constructor(readonly axis: number[]) {}
  addColorStop(offset: number, color: string): void {
    this.stops.push([offset, color]);
  }
}

interface EstuaryPaint {
  kind: 'fill' | 'stroke';
  value: string | EstuaryGradient;
  rings: Point[][];
  clips: Point[][][];
  width: number;
}

function recorder() {
  const paints: EstuaryPaint[] = [];
  let rings: Point[][] = [];
  let state = {
    fillStyle: '' as string | EstuaryGradient,
    strokeStyle: '' as string | EstuaryGradient,
    globalAlpha: 1,
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    clips: [] as Point[][][],
  };
  const initial = structuredClone(state);
  const stack: (typeof state)[] = [];
  const paint = (kind: EstuaryPaint['kind']) =>
    paints.push({
      kind,
      value: kind === 'fill' ? state.fillStyle : state.strokeStyle,
      rings: structuredClone(rings),
      clips: structuredClone(state.clips),
      width: state.lineWidth,
    });
  const target: Record<string, unknown> = {
    save: () => stack.push({ ...state, clips: [...state.clips] }),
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
    fill: () => paint('fill'),
    stroke: () => paint('stroke'),
    setLineDash: () => {},
    createLinearGradient: (...axis: number[]) => new EstuaryGradient(axis),
  };
  const ctx = new Proxy(target, {
    get: (object, key) =>
      key in state ? Reflect.get(state, key) : object[String(key)],
    set: (_object, key, value) => Reflect.set(state, key, value),
  }) as unknown as CanvasRenderingContext2D;
  return {
    ctx,
    paints,
    state: () => state,
    initial,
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

function covers(paint: EstuaryPaint, q: Point): boolean {
  if (!paint.clips.every((clip) => inside(clip, q))) return false;
  return paint.kind === 'fill'
    ? inside(paint.rings, q)
    : paint.rings.some((ring) =>
        ring
          .slice(1)
          .some((b, i) => distanceToSegment(q, ring[i], b) < paint.width / 2),
      );
}

function at(paints: EstuaryPaint[], q: Point) {
  return paints.filter((paint) => covers(paint, q)).at(-1)?.value ?? null;
}

function waterGradient(paints: EstuaryPaint[]): EstuaryGradient {
  const fills = paints.filter(
    (paint) => paint.kind === 'fill' && paint.value instanceof EstuaryGradient,
  );
  expect(fills, 'one native water transition').toHaveLength(1);
  return fills[0].value as EstuaryGradient;
}

function river(
  points: Point[] = [
    { x: 20, y: 64 },
    { x: 240, y: 64 },
  ],
  width = DEFAULT_PATH_WIDTH,
): PlacedPath {
  return { kind: 'river', geometry: 'linear', width, color: '#b04a20', points };
}

function shore(
  code: typeof TerrainCode.Sea | typeof TerrainCode.Water = TerrainCode.Sea,
) {
  const project = createMapProject({ width: 256, height: 160 });
  for (let row = 0; row < project.rows; row++)
    for (let col = 0; col < project.columns; col++)
      project.terrain[row * project.columns + col] =
        col * project.cellSize < 128 ? TerrainCode.Land : code;
  return project;
}

describe('W6 public estuary rendering', () => {
  it('W6 finds the final shoreline through sparse land strips for linear and smooth rivers', () => {
    for (const smooth of [false, true])
      for (const receiving of [TerrainCode.Sea, TerrainCode.Water] as const) {
        const project = shore(receiving);
        for (let row = 0; row < project.rows; row++)
          for (let col = 0; col < project.columns; col++) {
            const x = col * project.cellSize;
            project.terrain[row * project.columns + col] =
              x < 48 || (x >= 100 && x < 104)
                ? TerrainCode.Land
                : x >= 160
                  ? receiving === TerrainCode.Sea
                    ? TerrainCode.Water
                    : TerrainCode.Sea
                  : receiving;
          }
        const path = river();
        if (smooth) delete path.geometry;
        const trace = recorder();
        drawPath(trace.ctx, path, 'coloured', project);
        const gradient = waterGradient(trace.paints);
        expect(gradient.axis[0]).toBeCloseTo(104, 8);
        expect(gradient.axis[1]).toBeCloseTo(64, 8);
        expect(gradient.axis[2]).toBeCloseTo(104 + path.width, 8);
        expect(gradient.stops.at(-1)).toEqual([
          1,
          mapThemePalette('coloured').terrainColors[receiving],
        ]);
        expect(
          at(trace.paints, { x: 48.5, y: 64 }),
          'earlier crossing is still river water',
        ).toBe(path.color);
        expect(
          at(trace.paints, { x: 180, y: 64 }),
          'wet-code change does not create another mouth',
        ).toBeNull();
      }
  });

  it('W6 stops far offshore paint after one shoreline anchored colour transition', () => {
    for (const code of [TerrainCode.Sea, TerrainCode.Water] as const)
      for (const theme of ['coloured', 'parchment', 'monochrome'] as const)
        for (const custom of [false, true]) {
          const project = shore(code),
            path = river(),
            trace = recorder();
          if (!custom) delete path.color;
          const original = structuredClone(path);
          drawPaths(trace.ctx, [path], theme, project);
          const gradient = waterGradient(trace.paints),
            palette = mapThemePalette(theme);
          const color = path.color
            ? theme === 'monochrome'
              ? greyscaleColor(path.color)
              : path.color
            : palette.river;
          gradient.axis.forEach((value, i) =>
            expect(value).toBeCloseTo([128, 64, 128 + path.width, 64][i], 8),
          );
          expect(gradient.stops).toEqual([
            [0, color],
            [1, palette.terrainColors[code]],
          ]);
          expect(at(trace.paints, { x: 120, y: 64 })).toBe(color);
          expect(at(trace.paints, { x: 128 + path.width / 2, y: 64 })).toBe(
            gradient,
          );
          for (const x of [
            128 + path.width * 3,
            200,
            path.points.at(-1)!.x - 0.01,
          ])
            expect(
              at(trace.paints, { x, y: 64 }),
              'no river paint on the saved offshore tail',
            ).toBeNull();
          expect(path).toEqual(original);
          expect(trace.depth()).toBe(0);
          expect(trace.state()).toEqual(trace.initial);
        }
    const bent = river([
      { x: 20, y: 64 },
      { x: 130, y: 64 },
      { x: 130, y: 100 },
    ]);
    const trace = recorder();
    drawPath(trace.ctx, bent, 'coloured', shore());
    waterGradient(trace.paints).axis.forEach((value, i) =>
      expect(value).toBeCloseTo([128, 64, 130, 66][i], 8),
    );
    expect(at(trace.paints, { x: 130, y: 90 })).toBeNull();
  });

  it('W6 caps short and zero wet tails without invalid gradients or remote paint', () => {
    for (const length of [0, 0.5, DEFAULT_PATH_WIDTH - 1, DEFAULT_PATH_WIDTH]) {
      const path = river([
          { x: 20, y: 64 },
          { x: 128 + length, y: 64 },
        ]),
        trace = recorder();
      expect(() =>
        drawPath(trace.ctx, path, 'coloured', shore()),
      ).not.toThrow();
      expect(
        at(trace.paints, { x: 124, y: 64 }),
        'land body remains visible',
      ).toBe(path.color);
      const gradients = trace.paints
        .filter((paint) => paint.value instanceof EstuaryGradient)
        .map((paint) => paint.value as EstuaryGradient);
      for (const gradient of gradients) {
        expect(gradient.axis.every(Number.isFinite)).toBe(true);
        expect(
          Math.hypot(
            gradient.axis[2] - gradient.axis[0],
            gradient.axis[3] - gradient.axis[1],
          ),
        ).toBeGreaterThan(0);
      }
      if (length > 0) {
        const gradient = waterGradient(trace.paints);
        gradient.axis.forEach((value, i) =>
          expect(value).toBeCloseTo([128, 64, 128 + length, 64][i], 8),
        );
      }
      expect(
        at(trace.paints, {
          x: 128 + length + 2 * COASTLINE_WIDTH + path.width,
          y: 64,
        }),
      ).toBeNull();
      expect(trace.depth()).toBe(0);
    }
  });

  it('W6 flares both oblique banks to the grid shore without offshore bank ink', () => {
    for (const width of [2, DEFAULT_PATH_WIDTH]) {
      const path = river(
          [
            { x: 40, y: 32 },
            { x: 240, y: 132 },
          ],
          width,
        ),
        trace = recorder();
      drawPath(trace.ctx, path, 'coloured', shore());
      const ink = trace.paints.filter(
        (paint) => paint.value === mapThemePalette('coloured').ink,
      );
      expect(ink.length, 'land banks exist').toBeGreaterThan(0);
      const flat = recorder();
      drawPath(flat.ctx, path, 'coloured');
      const section: number[] = [];
      for (const paint of flat.paints.filter(
        (paint) => paint.value === mapThemePalette('coloured').ink,
      ))
        for (const ring of paint.rings)
          for (let i = 0; i < ring.length; i++) {
            const a = ring[i],
              b = ring[(i + 1) % ring.length];
            if ((a.x < 128 && b.x >= 128) || (b.x < 128 && a.x >= 128))
              section.push(a.y + ((b.y - a.y) * (128 - a.x)) / (b.x - a.x));
          }
      expect(
        section.length,
        'unflared river has a section at the shore',
      ).toBeGreaterThan(0);
      const low = Math.min(...section),
        high = Math.max(...section);
      const outward = (high - low) * 1e-4;
      for (const y of [low - outward, high + outward]) {
        expect(
          ink.some((paint) => covers(paint, { x: 128 - 1e-6, y })),
          'bank flares outward and reaches the shoreline',
        ).toBe(true);
        expect(
          ink.some((paint) => covers(paint, { x: 128 + 0.1, y })),
          'bank stops at shore even if its paint is clipped',
        ).toBe(false);
      }
      const opening = at(trace.paints, { x: 127.9, y: 76 });
      expect(opening, 'water exists between the joins').not.toBeNull();
      expect(opening, 'water opens between the joins').not.toBe(
        mapThemePalette('coloured').ink,
      );
      for (const q of [
        { x: 132, y: 78 },
        { x: 180, y: 102 },
      ])
        expect(ink.some((paint) => covers(paint, q))).toBe(false);
    }
  });

  it('W6 preserves wholly wet fades flat land endings and coincident paths', () => {
    const palette = mapThemePalette('coloured');
    for (const code of [TerrainCode.Sea, TerrainCode.Water] as const)
      for (const length of [3, 100]) {
        const project = shore(code);
        project.terrain.fill(code);
        const path = river([
            { x: 20, y: 64 },
            { x: 20 + length, y: 64 },
          ]),
          trace = recorder();
        drawPath(trace.ctx, path, 'coloured', project);
        const gradient = waterGradient(trace.paints);
        const reach = Math.min(length, 2 * path.width);
        gradient.axis.forEach((value, i) =>
          expect(value).toBeCloseTo(
            [20 + length - reach, 64, 20 + length, 64][i],
            8,
          ),
        );
        const bank = trace.paints.find(
          (paint) =>
            paint.kind === 'stroke' && paint.value instanceof EstuaryGradient,
        );
        expect(bank).toBeDefined();
        expect((bank!.value as EstuaryGradient).axis).toEqual(gradient.axis);
      }
    const returning = river([
      { x: 20, y: 64 },
      { x: 200, y: 64 },
      { x: 80, y: 100 },
    ]);
    const terrain = shore(),
      flat = recorder();
    drawPath(flat.ctx, returning, 'coloured');
    for (const grid of [
      terrain,
      { ...terrain, terrain: new Uint8Array() },
      { ...terrain, terrain: terrain.terrain.slice().fill(255) },
    ]) {
      const trace = recorder();
      drawPath(trace.ctx, returning, 'coloured', grid);
      expect(trace.paints).toEqual(flat.paints);
    }
    expect(flat.paints.map((paint) => paint.value)).toEqual([
      palette.ink,
      returning.color,
    ]);
    const coincident = recorder();
    drawPath(
      coincident.ctx,
      river([
        { x: 128, y: 64 },
        { x: 128, y: 64 },
      ]),
      'coloured',
      terrain,
    );
    expect(coincident.paints).toEqual([]);
    const corner = shore();
    corner.terrain.fill(TerrainCode.Sea);
    corner.terrain[25 * corner.columns + 25] = TerrainCode.Land;
    const touching = river([
        { x: 96, y: 104 },
        { x: 104, y: 96 },
      ]),
      touch = recorder();
    drawPath(touch.ctx, touching, 'coloured', corner);
    expect(waterGradient(touch.paints).axis.slice(2)).toEqual([104, 96]);
    expect(
      touch.paints.some(
        (paint) =>
          paint.kind === 'stroke' && paint.value instanceof EstuaryGradient,
      ),
    ).toBe(true);
  });

  it('W6 bounds terrain reads for sparse dense and cache exhausted river batches', () => {
    const project = createMapProject({ width: 8192, height: 4096 });
    project.terrain.fill(TerrainCode.Sea);
    for (let row = 0; row < project.rows; row++)
      project.terrain[row * project.columns + 16] = TerrainCode.Land;
    let reads = 0;
    const terrain: RiverMouthTerrain = {
      ...project,
      terrain: new Proxy(project.terrain, {
        get: (array, key) => {
          if (typeof key === 'string' && /^\d+$/.test(key)) reads++;
          const value: unknown = Reflect.get(array, key, array);
          return typeof value === 'function' ? value.bind(array) : value;
        },
      }),
    };
    const sparse = river([
      { x: 2, y: 64 },
      { x: project.width - 2, y: 64 },
    ]);
    const dense = river(
      Array.from({ length: MAX_PATH_POINTS }, (_, i) => ({
        x: 2 + ((project.width - 4) * i) / (MAX_PATH_POINTS - 1),
        y: 64 + (i % 2) * 8,
      })),
    );
    delete dense.geometry;
    const bound = (path: PlacedPath) => {
      const points = samplePlacedPath(path);
      const cells = points
        .slice(1)
        .reduce(
          (count, b, i) =>
            count +
            2 +
            Math.abs(
              Math.floor(b.x / project.cellSize) -
                Math.floor(points[i].x / project.cellSize),
            ) +
            Math.abs(
              Math.floor(b.y / project.cellSize) -
                Math.floor(points[i].y / project.cellSize),
            ),
          0,
        );
      // Two reads per visited interval plus a fixed, local shoreline-fit allowance.
      return 4 * (points.length + cells) + 4096;
    };
    for (const path of [sparse, dense]) {
      reads = 0;
      const trace = recorder();
      drawPaths(trace.ctx, [path], 'coloured', terrain);
      expect(reads).toBeLessThanOrEqual(bound(path));
      expect(waterGradient(trace.paints).axis[0]).toBeCloseTo(
        17 * project.cellSize,
        6,
      );
    }
    const crossingX = project.width - 64;
    const cacheCells = project.terrain.slice();
    for (let row = 0; row < project.rows; row++)
      for (let col = 0; col < project.columns; col++)
        cacheCells[row * project.columns + col] =
          col * project.cellSize < crossingX
            ? TerrainCode.Land
            : TerrainCode.Sea;
    const cacheTerrain: RiverMouthTerrain = {
      ...project,
      terrain: new Proxy(cacheCells, {
        get: (array, key) => {
          if (typeof key === 'string' && /^\d+$/.test(key)) reads++;
          const value: unknown = Reflect.get(array, key, array);
          return typeof value === 'function' ? value.bind(array) : value;
        },
      }),
    };
    reads = 0;
    const single = recorder();
    drawPaths(single.ctx, [dense], 'coloured', cacheTerrain);
    const singleReads = reads;
    const waterVertices = single.paints
      .filter((paint) => paint.kind === 'fill' && paint.value === dense.color)
      .reduce(
        (count, paint) =>
          count + paint.rings.reduce((sum, ring) => sum + ring.length, 0),
        0,
      );
    expect(
      waterVertices,
      'dense land body makes the water cache exceed its budget',
    ).toBeGreaterThan(0);
    const count = Math.ceil(65_536 / waterVertices) + 3;
    const paths = Array.from({ length: count }, () => structuredClone(dense));
    reads = 0;
    const batch = recorder();
    drawPaths(batch.ctx, paths, 'coloured', cacheTerrain);
    expect(reads).toBeLessThanOrEqual(2 * count * bound(dense));
    expect(
      reads,
      'uncached water actually requires another preparation',
    ).toBeGreaterThan(count * singleReads);
    const gradients = batch.paints
      .filter(
        (paint) =>
          paint.kind === 'fill' && paint.value instanceof EstuaryGradient,
      )
      .map((paint) => paint.value as EstuaryGradient);
    expect(gradients).toHaveLength(count);
    expect(gradients[0].axis[0]).toBeCloseTo(crossingX, 6);
    for (const gradient of gradients) expect(gradient).toEqual(gradients[0]);
  });

  it('W6 preserves existing terrain aware and terrain free drawing contracts', () => {
    const path = river();
    const standalone = recorder(),
      batch = recorder();
    drawPath(standalone.ctx, path, 'coloured', shore());
    drawPaths(batch.ctx, [path], 'coloured', shore());
    expect(batch.paints).toEqual(standalone.paints);
    const basic = recorder(),
      basicBatch = recorder();
    drawPath(basic.ctx as PathContext, path);
    drawPaths(basicBatch.ctx as PathContext, [path]);
    expect(basicBatch.paints).toEqual(basic.paints);
    expect(basic.paints.map((paint) => paint.value)).toEqual([
      mapThemePalette('coloured').ink,
      path.color,
    ]);
  });
});

describe('estuary into custom water colours', () => {
  it('blends the mouth into the custom Sea or Water colour in every theme, else the theme colour', () => {
    for (const receiving of [TerrainCode.Sea, TerrainCode.Water] as const) {
      const project = shore(receiving);
      const key = receiving === TerrainCode.Sea ? 'sea' : 'water';
      for (const theme of ['coloured', 'monochrome'] as const) {
        project.settings.waterColors = { [key]: '#1e6fa8' };
        let trace = recorder();
        drawPath(trace.ctx, river(), theme, project);
        expect(waterGradient(trace.paints).stops.at(-1)).toEqual([1, '#1e6fa8']);
        delete project.settings.waterColors;
        trace = recorder();
        drawPath(trace.ctx, river(), theme, project);
        expect(waterGradient(trace.paints).stops.at(-1)).toEqual([1, mapThemePalette(theme).terrainColors[receiving]]);
      }
      // The other area's custom colour leaves this mouth on the theme colour.
      project.settings.waterColors = { [key === 'sea' ? 'water' : 'sea']: '#1e6fa8' };
      const trace = recorder();
      drawPath(trace.ctx, river(), 'coloured', project);
      expect(waterGradient(trace.paints).stops.at(-1)).toEqual([1, mapThemePalette('coloured').terrainColors[receiving]]);
    }
  });
});
