import { BiomeCode } from './catalog';
import { validateGenerationOptions } from './generation-options';
import { generateLandmass, type GeneratedLandmass } from './landmass';
import { CELL_SIZE } from './map-project';
import { buildWorldRelief, WORLD_MOUNTAIN_MIN } from './world-relief';

interface BandSample {
  x: number;
  y: number;
  width: number;
}

function detrend(values: number[]): number[] {
  const middle = (values.length - 1) / 2;
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  let numerator = 0,
    denominator = 0;
  for (let i = 0; i < values.length; i++) {
    numerator += (i - middle) * (values[i] - mean);
    denominator += (i - middle) ** 2;
  }
  const slope = numerator / denominator;
  return values.map((value, i) => value - mean - slope * (i - middle));
}

function repeats(offsets: number[]): number[] {
  const values = detrend(offsets);
  function correlation(lag: number): number {
    let dot = 0,
      a = 0,
      b = 0;
    for (let i = lag; i < values.length; i++) {
      dot += values[i] * values[i - lag];
      a += values[i] ** 2;
      b += values[i - lag] ** 2;
    }
    return a && b ? dot / Math.sqrt(a * b) : 0;
  }
  const result: number[] = [];
  for (let lag = 3; lag * 3 <= values.length - 1; lag++) {
    const first = correlation(lag);
    if (
      first < 0.65 ||
      first < correlation(lag - 1) ||
      first < correlation(lag + 1)
    )
      continue;
    const second = Math.max(
      ...[lag * 2 - 1, lag * 2, lag * 2 + 1].map((candidate) => {
        const value = correlation(candidate);
        return value >= correlation(candidate - 1) &&
          value >= correlation(candidate + 1)
          ? value
          : 0;
      }),
    );
    const trough = Math.min(
      ...Array.from({ length: lag - 1 }, (_, i) => correlation(lag + i + 1)),
    );
    if (second >= 0.65 && Math.min(first, second) - trough >= 0.2)
      result.push(lag);
  }
  return result;
}

// Trace unambiguous cross-sections of connected final biome cells, not ridge stations.
function bands(
  map: GeneratedLandmass,
  relief: Uint16Array,
  code: BiomeCode,
): BandSample[][] {
  const seen = new Uint8Array(map.biome.length);
  const result: BandSample[][] = [];
  const eligible = (i: number) =>
    map.biome[i] === code && relief[i] >= WORLD_MOUNTAIN_MIN;
  for (let first = 0; first < seen.length; first++) {
    if (seen[first] || !eligible(first)) continue;
    const cells = [first];
    seen[first] = 1;
    let minX = map.columns,
      maxX = 0,
      minY = map.rows,
      maxY = 0;
    for (let head = 0; head < cells.length; head++) {
      const i = cells[head],
        x = i % map.columns,
        y = Math.floor(i / map.columns);
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          if (
            x + dx < 0 ||
            x + dx >= map.columns ||
            y + dy < 0 ||
            y + dy >= map.rows
          )
            continue;
          const j = i + dy * map.columns + dx;
          if (!seen[j] && eligible(j)) {
            seen[j] = 1;
            cells.push(j);
          }
        }
    }
    const vertical = maxY - minY > maxX - minX;
    const slices = new Map<number, number[]>();
    for (const i of cells) {
      const x = i % map.columns,
        y = Math.floor(i / map.columns);
      const along = vertical ? y : x,
        across = vertical ? x : y;
      const slice = slices.get(along) ?? [];
      slice.push(across);
      slices.set(along, slice);
    }
    interface Interval {
      low: number;
      high: number;
      trace: BandSample[];
    }
    let previous: Interval[] = [],
      last = -2;
    const touches = (
      a: Pick<Interval, 'low' | 'high'>,
      b: Pick<Interval, 'low' | 'high'>,
    ) => a.low <= b.high + 1 && b.low <= a.high + 1;
    for (const [along, slice] of [...slices].sort(([a], [b]) => a - b)) {
      slice.sort((a, b) => a - b);
      const intervals: Pick<Interval, 'low' | 'high'>[] = [];
      for (const across of slice) {
        const tail = intervals.at(-1);
        if (tail && across === tail.high + 1) tail.high = across;
        else intervals.push({ low: across, high: across });
      }
      previous = intervals.map((interval) => {
        const parents =
          along === last + 1
            ? previous.filter((p) => touches(p, interval))
            : [];
        const parent =
          parents.length === 1 &&
          intervals.filter((p) => touches(p, parents[0])).length === 1
            ? parents[0]
            : undefined;
        const trace = parent?.trace ?? [];
        if (!parent) result.push(trace);
        const across = (interval.low + interval.high + 1) / 2;
        trace.push({
          x: (vertical ? across : along + 0.5) * CELL_SIZE,
          y: (vertical ? along + 0.5 : across) * CELL_SIZE,
          width: (interval.high - interval.low + 1) * CELL_SIZE,
        });
        return { ...interval, trace };
      });
      last = along;
    }
  }
  return result.filter((trace) => trace.length > 1);
}

function axisSamples(
  trace: BandSample[],
): { offsets: number[]; widths: number[] }[] {
  const meanX = trace.reduce((sum, p) => sum + p.x, 0) / trace.length;
  const meanY = trace.reduce((sum, p) => sum + p.y, 0) / trace.length;
  let xx = 0,
    yy = 0,
    xy = 0;
  for (const p of trace) {
    xx += (p.x - meanX) ** 2;
    yy += (p.y - meanY) ** 2;
    xy += (p.x - meanX) * (p.y - meanY);
  }
  const angle = Math.atan2(2 * xy, xx - yy) / 2;
  let dx = Math.cos(angle),
    dy = Math.sin(angle);
  const first = trace[0],
    last = trace.at(-1)!;
  const vertical = Math.abs(last.y - first.y) > Math.abs(last.x - first.x);
  if ((last.x - first.x) * dx + (last.y - first.y) * dy < 0) {
    dx = -dx;
    dy = -dy;
  }
  const projected = trace.map((p, i) => {
    const a = trace[Math.max(0, i - 3)],
      b = trace[Math.min(trace.length - 1, i + 3)];
    const chord = Math.hypot(b.x - a.x, b.y - a.y);
    const normalFactor = chord
      ? Math.abs(vertical ? b.y - a.y : b.x - a.x) / chord
      : 1;
    return {
      along: (p.x - meanX) * dx + (p.y - meanY) * dy,
      across: -(p.x - meanX) * dy + (p.y - meanY) * dx,
      width: p.width * normalFactor,
    };
  });
  const runs: (typeof projected)[] = [];
  for (const p of projected) {
    let run = runs.at(-1);
    if (!run || p.along <= run.at(-1)!.along) {
      run = [];
      runs.push(run);
    }
    run.push(p);
  }
  return runs
    .filter((run) => run.length > 1)
    .map((run) => {
      const offsets: number[] = [],
        widths: number[] = [];
      let index = 0;
      for (
        let along = run[0].along;
        along <= run.at(-1)!.along;
        along += CELL_SIZE
      ) {
        while (index + 1 < run.length - 1 && run[index + 1].along < along)
          index++;
        const a = run[index],
          b = run[index + 1];
        const t = (along - a.along) / (b.along - a.along);
        offsets.push(a.across + t * (b.across - a.across));
        widths.push(a.width + t * (b.width - a.width));
      }
      return { offsets, widths };
    });
}

describe('FX1 ridge band periodicity', () => {
  it('FX1 autocorrelation distinguishes repeated sawtooth from nonperiodic winding', () => {
    const sawtooth = Array.from(
      { length: 240 },
      (_, i) => 10 * (1 - 2 * Math.abs((i % 20) / 10 - 1)),
    );
    const winding = Array.from(
      { length: 240 },
      (_, i) =>
        9 * Math.sin(i ** 1.35 * 0.11) + 5 * Math.sin(i ** 1.18 * 0.047),
    );
    expect(repeats(sawtooth)).toContain(20);
    expect(repeats(winding)).toEqual([]);
    expect(repeats(sawtooth.map((p, i) => p + i * 0.7))).toContain(20);
  });

  it('FX1 final Snow and Rocks bands wind with varying width without a dominant repeat', () => {
    const side = 2048;
    const options = validateGenerationOptions({
      seed: 20261116,
      generator: 'world',
      style: 'pangaea',
      landAmount: 0.7,
      decorate: false,
      mountains: 'many',
      mountainPasses: 'none',
      climatePreset: 'temperate',
      coldNorth: false,
      rivers: 'none',
      settlements: 'none',
    });
    if (!options.ok) throw new Error(options.reason);
    const map = generateLandmass(options.options, {
      width: side,
      height: side,
    });
    expect(
      generateLandmass(options.options, { width: side, height: side }),
    ).toEqual(map);
    const relief = buildWorldRelief(
      options.options.seed,
      map.terrain,
      map.columns,
      map.rows,
      { mountains: 'many', mountainPasses: 'none' },
    );
    const minimumSamples = Math.ceil((side * 0.1) / CELL_SIZE) + 1;
    const failures: { biome: string; samples: number; periods: number[] }[] =
      [];
    for (const [code, name] of [
      [BiomeCode.Snow, 'Snow'],
      [BiomeCode.Rocks, 'Rocks'],
    ] as const) {
      const traces = bands(map, relief, code)
        .flatMap(axisSamples)
        .filter((trace) => trace.offsets.length >= minimumSamples);
      expect(
        traces.length,
        `${name} must have a continuous high-ground trace with room for three periods`,
      ).toBeGreaterThan(0);
      expect(
        Math.max(
          ...traces.map((trace) => {
            const offsets = detrend(trace.offsets);
            return Math.max(...offsets) - Math.min(...offsets);
          }),
        ),
        `${name} bends exceed raster quantization`,
      ).toBeGreaterThan(CELL_SIZE);
      expect(
        Math.max(
          ...traces.map(
            (trace) => Math.max(...trace.widths) - Math.min(...trace.widths),
          ),
        ),
        `${name} widths vary beyond one cell`,
      ).toBeGreaterThan(CELL_SIZE);
      for (const trace of traces) {
        const periods = repeats(trace.offsets);
        if (periods.length)
          failures.push({
            biome: name,
            samples: trace.offsets.length,
            periods,
          });
      }
    }
    expect(
      failures,
      'final high-ground bands must not retain a repeating lateral bend',
    ).toEqual([]);
  }, 60000);
});
