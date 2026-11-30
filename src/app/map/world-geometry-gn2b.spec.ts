import { BIOME_TYPES, BiomeCode, TerrainCode } from './catalog';
import { validateGenerationOptions } from './generation-options';
import { generateLandmass, type GeneratedLandmass } from './landmass';
import { CELL_SIZE, createMapProject } from './map-project';
import { buildWorldRelief, WORLD_MOUNTAIN_MIN } from './world-relief';

interface TracePoint {
  x: number;
  y: number;
}
interface MeasuredRun {
  length: number;
  from: TracePoint;
  to: TracePoint;
}
const options = {
  seed: 42,
  generator: 'world',
  style: 'pangaea',
  landAmount: 0.7,
  decorate: false,
  mountains: 'normal',
  mountainPasses: 'none',
  climatePreset: 'temperate',
  coldNorth: false,
  rivers: 'none',
  settlements: 'none',
};
const ridgeOptions = { ...options, seed: 20261116, mountains: 'many' };
const fixtures = new Map<number, GeneratedLandmass>();
function square(side: number): GeneratedLandmass {
  let result = fixtures.get(side);
  if (!result) {
    result = generate(side, side);
    fixtures.set(side, result);
  }
  return result;
}
function generate(width: number, height: number): GeneratedLandmass {
  const checked = validateGenerationOptions(options);
  if (!checked.ok) throw new Error(checked.reason);
  return generateLandmass(checked.options, { width, height });
}

function mergeCollinear(points: TracePoint[]): TracePoint[] {
  const merged: TracePoint[] = [];
  for (const point of points) {
    while (merged.length > 1) {
      const a = merged[merged.length - 2],
        b = merged[merged.length - 1];
      const dx = b.x - a.x,
        dy = b.y - a.y;
      if (
        dx * (point.y - b.y) !== dy * (point.x - b.x) ||
        dx * (point.x - b.x) + dy * (point.y - b.y) <= 0
      )
        break;
      merged.pop();
    }
    merged.push(point);
  }
  return merged;
}

function straightRun(
  points: TracePoint[],
  shorter: number,
  widths?: number[],
): MeasuredRun {
  if (widths) return sampledBandRun(points, shorter, widths);
  const distances = [0];
  for (let i = 1; i < points.length; i++)
    distances.push(
      distances[i - 1] +
        Math.hypot(
          points[i].x - points[i - 1].x,
          points[i].y - points[i - 1].y,
        ),
    );
  let best: MeasuredRun = { length: 0, from: points[0], to: points[0] };
  if (distances[distances.length - 1] === 0) return best;

  // Remove only raster stair steps within half a cell diagonal, not a map-scaled tangent window.
  const kept = new Set([0, points.length - 1]);
  const pending = [[0, points.length - 1]];
  while (pending.length) {
    const [first, last] = pending.pop()!;
    const a = points[first],
      b = points[last];
    const dx = b.x - a.x,
      dy = b.y - a.y,
      squared = dx * dx + dy * dy;
    let furthest = -1,
      deviation = CELL_SIZE / Math.SQRT2 + 1e-9;
    for (let i = first + 1; i < last; i++) {
      const point = points[i];
      const fraction = squared
        ? Math.max(
            0,
            Math.min(
              1,
              ((point.x - a.x) * dx + (point.y - a.y) * dy) / squared,
            ),
          )
        : 0;
      const distance = Math.hypot(
        point.x - a.x - fraction * dx,
        point.y - a.y - fraction * dy,
      );
      if (distance > deviation) {
        deviation = distance;
        furthest = i;
      }
    }
    if (furthest >= 0) {
      kept.add(furthest);
      pending.push([first, furthest], [furthest, last]);
    }
  }
  const indices = [...kept].sort((a, b) => a - b);
  const segments = indices.length - 1;
  const closed =
    points[0].x === points[points.length - 1].x &&
    points[0].y === points[points.length - 1].y;
  const angles: number[] = [],
    minimum: number[] = [],
    maximum: number[] = [];
  let minHead = 0,
    maxHead = 0,
    start = 0,
    length = 0;
  const tolerance = (10 * Math.PI) / 180;
  for (let i = 0; i < segments * (closed ? 2 : 1); i++) {
    const k = i % segments,
      a = points[indices[k]],
      b = points[indices[k + 1]];
    let angle = Math.atan2(b.y - a.y, b.x - a.x);
    if (i > 0) {
      while (angle - angles[i - 1] > Math.PI) angle -= 2 * Math.PI;
      while (angle - angles[i - 1] < -Math.PI) angle += 2 * Math.PI;
    }
    angles.push(angle);
    while (
      minimum.length > minHead &&
      angles[minimum[minimum.length - 1]] >= angle
    )
      minimum.pop();
    while (
      maximum.length > maxHead &&
      angles[maximum[maximum.length - 1]] <= angle
    )
      maximum.pop();
    minimum.push(i);
    maximum.push(i);
    length += distances[indices[k + 1]] - distances[indices[k]];
    while (
      angles[maximum[maxHead]] - angles[minimum[minHead]] > tolerance + 1e-12 ||
      i - start >= segments
    ) {
      const removed = start % segments;
      length -= distances[indices[removed + 1]] - distances[indices[removed]];
      start++;
      while (minimum[minHead] < start) minHead++;
      while (maximum[maxHead] < start) maxHead++;
    }
    if (length > best.length)
      best = { length, from: points[indices[start % segments]], to: b };
  }
  return best;
}

// Ridge cross-sections retain their existing tangent and interpolated-width measurement.
function sampledBandRun(
  points: TracePoint[],
  shorter: number,
  widths: number[],
): MeasuredRun {
  const distances = [0];
  for (let i = 1; i < points.length; i++)
    distances.push(
      distances[i - 1] +
        Math.hypot(
          points[i].x - points[i - 1].x,
          points[i].y - points[i - 1].y,
        ),
    );
  const total = distances[distances.length - 1];
  const closed =
    total > 0 &&
    points[0].x === points[points.length - 1].x &&
    points[0].y === points[points.length - 1].y;
  function at(distance: number): { point: TracePoint; width: number } {
    distance = closed
      ? ((distance % total) + total) % total
      : Math.max(0, Math.min(total, distance));
    let lo = 0,
      hi = distances.length - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >>> 1;
      if (distances[mid] <= distance) lo = mid;
      else hi = mid;
    }
    const fraction =
      (distance - distances[lo]) /
      Math.max(Number.EPSILON, distances[hi] - distances[lo]);
    return {
      point: {
        x: points[lo].x + fraction * (points[hi].x - points[lo].x),
        y: points[lo].y + fraction * (points[hi].y - points[lo].y),
      },
      width: widths ? widths[lo] + fraction * (widths[hi] - widths[lo]) : 0,
    };
  }
  let best: MeasuredRun = { length: 0, from: points[0], to: points[0] };
  if (total === 0) return best;
  const samples = Math.ceil(total / CELL_SIZE);
  const step = total / samples;
  const tangentSpan = Math.max(CELL_SIZE * 6, shorter * 0.015);
  const angles: number[] = [],
    values: number[] = [];
  const minAngles: number[] = [],
    maxAngles: number[] = [];
  const minWidths: number[] = [],
    maxWidths: number[] = [];
  let minA = 0,
    maxA = 0,
    minW = 0,
    maxW = 0,
    start = 0;
  const tolerance = (10 * Math.PI) / 180;
  for (let i = 0; i <= samples * (closed ? 2 : 1); i++) {
    const distance = i * step;
    const span = Math.min(total, tangentSpan);
    const tangentStart = closed
      ? distance - span / 2
      : Math.max(0, Math.min(total - span, distance - span / 2));
    const a = at(tangentStart).point;
    const b = at(tangentStart + span).point;
    let angle = Math.atan2(b.y - a.y, b.x - a.x);
    if (i > 0) {
      while (angle - angles[i - 1] > Math.PI) angle -= 2 * Math.PI;
      while (angle - angles[i - 1] < -Math.PI) angle += 2 * Math.PI;
    }
    angles.push(angle);
    values.push(at(distance).width);
    for (const [queue, data, minimum, head] of [
      [minAngles, angles, true, minA],
      [maxAngles, angles, false, maxA],
      [minWidths, values, true, minW],
      [maxWidths, values, false, maxW],
    ] as const) {
      while (
        queue.length > head &&
        (minimum
          ? data[queue[queue.length - 1]] >= data[i]
          : data[queue[queue.length - 1]] <= data[i])
      )
        queue.pop();
      queue.push(i);
    }
    // A heading range of 10 degrees has one common heading within 5 degrees of every sample.
    while (
      angles[maxAngles[maxA]] - angles[minAngles[minA]] > tolerance + 1e-12 ||
      (widths &&
        values[maxWidths[maxW]] - values[minWidths[minW]] > CELL_SIZE + 1e-9) ||
      (i - start) * step > total + 1e-9
    ) {
      start++;
      while (minAngles[minA] < start) minA++;
      while (maxAngles[maxA] < start) maxA++;
      while (minWidths[minW] < start) minW++;
      while (maxWidths[maxW] < start) maxW++;
    }
    const length = (i - start) * step;
    if (length > best.length)
      best = {
        length,
        from: at(start * step).point,
        to: at(distance).point,
      };
  }
  return best;
}

function inlandTraces(
  map: Pick<GeneratedLandmass, 'columns' | 'rows' | 'terrain' | 'biome'>,
) {
  const { columns, rows, terrain, biome } = map;
  const pairs = new Map<
    string,
    { edges: [number, number][]; vertices: Map<number, number[]> }
  >();
  function edge(i: number, j: number, a: number, b: number): void {
    if (
      terrain[i] !== TerrainCode.Land ||
      terrain[j] !== TerrainCode.Land ||
      biome[i] === biome[j] ||
      biome[i] === BiomeCode.None ||
      biome[j] === BiomeCode.None
    )
      return;
    const key = [biome[i], biome[j]].sort((x, y) => x - y).join('/');
    let pair = pairs.get(key);
    if (!pair) {
      pair = { edges: [], vertices: new Map() };
      pairs.set(key, pair);
    }
    const index = pair.edges.length;
    pair.edges.push([a, b]);
    for (const vertex of [a, b]) {
      const incident = pair.vertices.get(vertex) ?? [];
      incident.push(index);
      pair.vertices.set(vertex, incident);
    }
  }
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < columns; x++) {
      const i = y * columns + x;
      if (x + 1 < columns)
        edge(
          i,
          i + 1,
          y * (columns + 1) + x + 1,
          (y + 1) * (columns + 1) + x + 1,
        );
      if (y + 1 < rows)
        edge(
          i,
          i + columns,
          (y + 1) * (columns + 1) + x,
          (y + 1) * (columns + 1) + x + 1,
        );
    }
  const traces: { pair: string; points: TracePoint[] }[] = [];
  for (const [key, { edges, vertices }] of pairs) {
    const seen = new Uint8Array(edges.length);
    function walk(first: number, vertex: number): void {
      const points: TracePoint[] = [];
      let current = first;
      for (;;) {
        points.push({
          x: (vertex % (columns + 1)) * CELL_SIZE,
          y: Math.floor(vertex / (columns + 1)) * CELL_SIZE,
        });
        if (seen[current]) break;
        seen[current] = 1;
        const ends = edges[current];
        vertex = ends[0] === vertex ? ends[1] : ends[0];
        const incident = vertices.get(vertex)!;
        if (incident.length !== 2) {
          points.push({
            x: (vertex % (columns + 1)) * CELL_SIZE,
            y: Math.floor(vertex / (columns + 1)) * CELL_SIZE,
          });
          break;
        }
        current = incident[0] === current ? incident[1] : incident[0];
      }
      traces.push({ pair: key, points: mergeCollinear(points) });
    }
    for (const [vertex, incident] of vertices) {
      if (incident.length === 2) continue;
      for (const index of incident) if (!seen[index]) walk(index, vertex);
    }
    for (let i = 0; i < edges.length; i++) if (!seen[i]) walk(i, edges[i][0]);
  }
  return traces;
}

function assertBoundaries(
  map: GeneratedLandmass,
  width: number,
  height: number,
): void {
  const shorter = Math.min(width, height);
  const traces = inlandTraces(map);
  expect(
    traces.length,
    'Fixture must contain inland interfaces',
  ).toBeGreaterThan(0);
  const failures = traces
    .map(({ pair, points }) => ({
      pair: pair
        .split('/')
        .map((code) => BIOME_TYPES.find((b) => b.code === Number(code))!.label)
        .join('/'),
      ...straightRun(points, shorter),
    }))
    .filter((run) => run.length > shorter * 0.06 + CELL_SIZE);
  expect(
    failures,
    `seed=${options.seed} ${width}x${height}; limit=${shorter * 0.06 + CELL_SIZE}; traced map units`,
  ).toEqual([]);
}

interface Band {
  points: TracePoint[];
  widths: number[];
  vertical: boolean;
}
function ridgeBands(
  map: Pick<GeneratedLandmass, 'columns' | 'rows' | 'biome'>,
  relief: Uint16Array,
  code: number,
): Band[] {
  const { columns, rows, biome } = map;
  const seen = new Uint8Array(biome.length);
  const bands: Band[] = [];
  for (let first = 0; first < biome.length; first++) {
    if (
      seen[first] ||
      biome[first] !== code ||
      relief[first] < WORLD_MOUNTAIN_MIN
    )
      continue;
    const cells = [first];
    seen[first] = 1;
    let minX = columns,
      maxX = 0,
      minY = rows,
      maxY = 0;
    for (let head = 0; head < cells.length; head++) {
      const i = cells[head],
        x = i % columns,
        y = Math.floor(i / columns);
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const j = i + dy * columns + dx;
          if (
            x + dx < 0 ||
            x + dx >= columns ||
            y + dy < 0 ||
            y + dy >= rows ||
            seen[j] ||
            biome[j] !== code ||
            relief[j] < WORLD_MOUNTAIN_MIN
          )
            continue;
          seen[j] = 1;
          cells.push(j);
        }
    }
    const vertical = maxY - minY > maxX - minX;
    const slices = new Map<number, number[]>();
    for (const i of cells) {
      const x = i % columns,
        y = Math.floor(i / columns);
      const along = vertical ? y : x,
        across = vertical ? x : y;
      const slice = slices.get(along) ?? [];
      slice.push(across);
      slices.set(along, slice);
    }
    let previous: { low: number; high: number; band: Band }[] = [];
    let last = -2;
    for (const [along, slice] of [...slices].sort(([a], [b]) => a - b)) {
      slice.sort((a, b) => a - b);
      const intervals: { low: number; high: number }[] = [];
      for (const across of slice) {
        const interval = intervals[intervals.length - 1];
        if (interval && across === interval.high + 1) interval.high = across;
        else intervals.push({ low: across, high: across });
      }
      const overlaps = (
        a: { low: number; high: number },
        b: { low: number; high: number },
      ) => a.low <= b.high + 1 && b.low <= a.high + 1;
      const current = intervals.map((interval) => {
        const parents =
          along === last + 1
            ? previous.filter((p) => overlaps(p, interval))
            : [];
        const parent =
          parents.length === 1 &&
          intervals.filter((other) => overlaps(parents[0], other)).length === 1
            ? parents[0]
            : undefined;
        const band = parent?.band ?? { points: [], widths: [], vertical };
        if (!parent) bands.push(band);
        const across = (interval.low + interval.high + 1) / 2;
        band.points.push(
          vertical
            ? { x: across * CELL_SIZE, y: (along + 0.5) * CELL_SIZE }
            : { x: (along + 0.5) * CELL_SIZE, y: across * CELL_SIZE },
        );
        band.widths.push((interval.high - interval.low + 1) * CELL_SIZE);
        return { ...interval, band };
      });
      previous = current;
      last = along;
    }
  }
  // Cardinal cross-sections are projected onto the local normal to obtain cross-ridge widths.
  for (const band of bands)
    for (let i = 0; i < band.points.length; i++) {
      const a = band.points[Math.max(0, i - 3)],
        b = band.points[Math.min(band.points.length - 1, i + 3)];
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      if (length > 0)
        band.widths[i] *=
          Math.abs(band.vertical ? b.y - a.y : b.x - a.x) / length;
    }
  return bands.filter((band) => band.points.length > 1);
}

describe('GN2b final World raster geometry', () => {
  afterAll(() => fixtures.clear());

  it('GN2b measurement detects cardinal and staircase runs bends width changes and inland edges reaching water', () => {
    const line = [
      { x: 0, y: 0 },
      { x: 128, y: 0 },
    ];
    expect(straightRun(line, 1024).length).toBeCloseTo(128, 6);
    const staircase: TracePoint[] = [{ x: 0, y: 0 }];
    for (let i = 0; i < 32; i++)
      staircase.push(
        { x: (i + 1) * CELL_SIZE, y: i * CELL_SIZE },
        { x: (i + 1) * CELL_SIZE, y: (i + 1) * CELL_SIZE },
      );
    expect(straightRun(mergeCollinear(staircase), 1024).length).toBeCloseTo(
      (staircase.length - 1) * CELL_SIZE,
      6,
    );
    expect(
      straightRun(
        [
          { x: 0, y: 0 },
          { x: 64, y: 0 },
          { x: 64, y: 64 },
        ],
        1024,
      ).length,
    ).toBeLessThan(80);
    const straightLength = CELL_SIZE * 20;
    expect(
      straightRun(
        [
          { x: 0, y: 0 },
          { x: 0, y: CELL_SIZE * 10 },
          { x: straightLength, y: CELL_SIZE * 10 },
          { x: straightLength, y: 0 },
        ],
        1024,
      ).length,
    ).toBeCloseTo(straightLength, 6);
    const rectangle = createMapProject({ width: 1024, height: 1024 });
    rectangle.terrain.fill(TerrainCode.Land);
    rectangle.biome.fill(BiomeCode.Grass);
    for (let y = 10; y < 20; y++)
      for (let x = 10; x < 30; x++)
        rectangle.biome[y * rectangle.columns + x] = BiomeCode.Sand;
    const rectangleTraces = inlandTraces(rectangle);
    expect(rectangleTraces).toHaveLength(1);
    const rectangleRun = straightRun(
      rectangleTraces[0].points,
      rectangle.width,
    );
    expect(rectangleRun.length).toBeCloseTo(straightLength, 6);
    expect(rectangleRun.length).toBeGreaterThan(
      rectangle.width * 0.06 + CELL_SIZE,
    );
    expect(
      straightRun(line, 1024, [CELL_SIZE, CELL_SIZE * 5]).length,
    ).toBeLessThan(40);
    const gradual: TracePoint[] = [{ x: 0, y: 0 }];
    for (let i = 0; i < 10; i++) {
      const previous = gradual[gradual.length - 1];
      const angle = (i * 3 * Math.PI) / 180;
      gradual.push({
        x: previous.x + CELL_SIZE * 8 * Math.cos(angle),
        y: previous.y + CELL_SIZE * 8 * Math.sin(angle),
      });
    }
    expect(straightRun(gradual, 1024).length).toBeLessThan(
      (gradual.length - 1) * CELL_SIZE * 8 * 0.75,
    );
    const map = createMapProject({ width: 64, height: 64 });
    for (let y = 1; y < map.rows - 1; y++)
      for (let x = 0; x < map.columns; x++) {
        const i = y * map.columns + x;
        map.terrain[i] = TerrainCode.Land;
        map.biome[i] = x < map.columns / 2 ? BiomeCode.Forest : BiomeCode.Grass;
      }
    const traces = inlandTraces(map);
    expect(traces).toHaveLength(1);
    expect(straightRun(traces[0].points, 64).length).toBeCloseTo(
      (map.rows - 2) * CELL_SIZE,
      6,
    );
    const ridge = createMapProject({ width: 128, height: 128 });
    ridge.terrain.fill(TerrainCode.Land);
    ridge.biome.fill(BiomeCode.Grass);
    const relief = new Uint16Array(ridge.terrain.length);
    for (let y = 1; y < ridge.rows - 1; y++) {
      for (const x of [4, 5, 20, 21]) {
        const i = y * ridge.columns + x;
        ridge.biome[i] = BiomeCode.Snow;
        relief[i] =
          x < ridge.columns / 2 ? WORLD_MOUNTAIN_MIN : WORLD_MOUNTAIN_MIN - 1;
      }
    }
    const bands = ridgeBands(ridge, relief, BiomeCode.Snow);
    expect(bands).toHaveLength(1);
    expect(
      straightRun(bands[0].points, ridge.width, bands[0].widths).length,
    ).toBeCloseTo((ridge.rows - 3) * CELL_SIZE, 6);
  });

  it('GN2b 1024 World inland interfaces stay below the six percent traced-length limit', () => {
    assertBoundaries(square(1024), 1024, 1024);
  }, 120000);
  it('GN2b 2048 World inland interfaces stay below the six percent traced-length limit', () => {
    assertBoundaries(square(2048), 2048, 2048);
  }, 120000);
  it('GN2b 4096 World inland interfaces stay below the six percent traced-length limit', () => {
    assertBoundaries(square(4096), 4096, 4096);
  }, 120000);
  it('GN2b 8192 World inland interfaces stay below the six percent traced-length limit', () => {
    assertBoundaries(square(8192), 8192, 8192);
  }, 120000);
  it('GN2b rectangular World inland interfaces use the shorter-side six percent limit', () => {
    assertBoundaries(generate(4096, 2048), 4096, 2048);
  }, 120000);

  it('GN2b Snow and Rocks ridge bands at every square size vary laterally and in width within four percent', () => {
    const failures: object[] = [];
    const checked = validateGenerationOptions(ridgeOptions);
    if (!checked.ok) throw new Error(checked.reason);
    for (const side of [1024, 2048, 4096, 8192]) {
      const map = generateLandmass(checked.options, {
        width: side,
        height: side,
      });
      const relief = buildWorldRelief(
        ridgeOptions.seed,
        map.terrain,
        map.columns,
        map.rows,
        { mountains: 'many', mountainPasses: 'none' },
      );
      for (const code of [BiomeCode.Snow, BiomeCode.Rocks]) {
        const name = BIOME_TYPES.find((b) => b.code === code)!.label;
        const bands = ridgeBands(map, relief, code);
        const measurable = bands.filter((band) => {
          const a = band.points[0],
            b = band.points[band.points.length - 1];
          return Math.hypot(b.x - a.x, b.y - a.y) > side * 0.04 + CELL_SIZE;
        });
        expect(
          measurable.length,
          `seed=${ridgeOptions.seed} ${side} ${name} must contain an elongated high-ground band`,
        ).toBeGreaterThan(0);
        let lateral = 0,
          widthVariation = 0;
        for (const band of measurable) {
          const a = band.points[0],
            b = band.points[band.points.length - 1];
          const chord = Math.hypot(b.x - a.x, b.y - a.y);
          let low = Infinity,
            high = -Infinity;
          for (let i = 0; i < band.points.length; i++) {
            const point = band.points[i];
            lateral = Math.max(
              lateral,
              Math.abs(
                (point.x - a.x) * (b.y - a.y) - (point.y - a.y) * (b.x - a.x),
              ) / chord,
            );
            low = Math.min(low, band.widths[i]);
            high = Math.max(high, band.widths[i]);
          }
          widthVariation = Math.max(widthVariation, high - low);
        }
        if (lateral <= CELL_SIZE || widthVariation <= CELL_SIZE)
          failures.push({
            side,
            biome: name,
            lateral,
            widthVariation,
            reason:
              'Measurable high-ground bands must show lateral and width variation beyond raster quantization',
          });
        for (const band of bands) {
          const run = straightRun(band.points, side, band.widths);
          if (run.length > side * 0.04 + CELL_SIZE)
            failures.push({ side, biome: name, ...run });
        }
      }
    }
    expect(
      failures,
      `seed=${ridgeOptions.seed}; simultaneous straightness and one-cell width tolerance; limit=4% + ${CELL_SIZE}`,
    ).toEqual([]);
  }, 120000);
});
