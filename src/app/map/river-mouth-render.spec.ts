import { TerrainCode } from './catalog';
import { distanceToSegment, type Point } from './coordinates';
import { createMapProject, type MapProject } from './map-project';
import { samplePlacedPath } from './path-geometry';
import { drawPath } from './path-render';
import type { PlacedPath } from './paths';
import { greyscaleColor, mapThemePalette, type MapTheme } from './themes';

class MouthGradient implements CanvasGradient {
  readonly stops: [number, string][] = [];
  constructor(readonly axis: number[]) {}
  addColorStop(offset: number, color: string): void {
    this.stops.push([offset, color]);
  }
}

interface MouthPaint {
  kind: 'fill' | 'stroke';
  value: string | MouthGradient;
  rings: Point[][];
  clips: Point[][][];
  width: number;
  dash: number[];
}

function recordMouth() {
  const paints: MouthPaint[] = [];
  let rings: Point[][] = [];
  let commands = 0;
  let state = {
    fillStyle: '' as string | MouthGradient,
    strokeStyle: '' as string | MouthGradient,
    globalAlpha: 1, lineWidth: 1, dash: [] as number[], clips: [] as Point[][][],
  };
  const saved: typeof state[] = [];
  const paint = (kind: MouthPaint['kind']) => paints.push({
    kind, value: kind === 'fill' ? state.fillStyle : state.strokeStyle,
    rings: structuredClone(rings), clips: structuredClone(state.clips),
    width: state.lineWidth, dash: [...state.dash],
  });
  const target: Record<string, unknown> = {
    save: () => saved.push({ ...state, dash: [...state.dash], clips: [...state.clips] }),
    restore: () => { state = saved.pop()!; },
    beginPath: () => { rings = []; },
    moveTo: (x: number, y: number) => { rings.push([{ x, y }]); commands++; },
    lineTo: (x: number, y: number) => { rings.at(-1)!.push({ x, y }); commands++; },
    closePath: () => { commands++; },
    clip: () => state.clips.push(structuredClone(rings)),
    fill: () => paint('fill'),
    stroke: () => paint('stroke'),
    setLineDash: (dash: number[]) => { state.dash = [...dash]; },
    getLineDash: () => [...state.dash],
    createLinearGradient: (...axis: number[]) => new MouthGradient(axis),
  };
  const ctx = new Proxy(target, {
    get: (object, key) => key in state ? Reflect.get(state, key) : object[String(key)],
    set: (_object, key, value) => Reflect.set(state, key, value),
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, paints, commands: () => commands };
}

// The planned fourth argument is optional; the base function remains callable and fails on paint.
const paintRiver: (
  ctx: CanvasRenderingContext2D, path: PlacedPath, theme: MapTheme, terrain?: MapProject,
) => void = drawPath;

function river(points: Point[] = [{ x: 40, y: 80 }, { x: 240, y: 80 }]): PlacedPath {
  return { kind: 'river', width: 16, geometry: 'linear', points };
}

function gradientPaint(paints: MouthPaint[], kind: MouthPaint['kind']): MouthPaint & { value: MouthGradient } {
  const matches = paints.filter((paint) => paint.kind === kind && paint.value instanceof MouthGradient);
  expect(matches, `one terminal gradient ${kind}`).toHaveLength(1);
  const paint = matches[0];
  if (!(paint.value instanceof MouthGradient)) throw new Error('Expected native gradient paint');
  return { ...paint, value: paint.value };
}

function inside(rings: Point[][], q: Point): boolean {
  let winding = 0;
  for (const ring of rings) for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const cross = (b.x - a.x) * (q.y - a.y) - (q.x - a.x) * (b.y - a.y);
    if (a.y <= q.y && b.y > q.y && cross > 0) winding++;
    if (a.y > q.y && b.y <= q.y && cross < 0) winding--;
  }
  return winding !== 0;
}

function covers(paint: MouthPaint, q: Point): boolean {
  if (!paint.clips.every((clip) => inside(clip, q))) return false;
  return paint.kind === 'fill' ? inside(paint.rings, q) : paint.rings.some((ring) =>
    ring.slice(1).some((b, i) => distanceToSegment(q, ring[i], b) < paint.width / 2));
}

function waterAt(paints: MouthPaint[], q: Point): string | MouthGradient | null {
  return paints.filter((paint) => covers(paint, q)).at(-1)?.value ?? null;
}

describe('W4 public river paint', () => {
  it('W4 blends Sea and Water in every theme from the resolved river colour including repeated controls', () => {
    for (const theme of ['coloured', 'parchment', 'monochrome'] as const) {
      for (const terrain of [TerrainCode.Sea, TerrainCode.Water]) {
        for (const color of [undefined, '#d45a20']) {
          const project = createMapProject({ width: 256, height: 128 });
          project.terrain.fill(terrain);
          const path = { ...river(), ...(color ? { color } : {}) };
          path.points.splice(1, 0, { ...path.points[0] });
          path.points.push({ ...path.points.at(-1)! });
          const trace = recordMouth();
          paintRiver(trace.ctx, path, theme, project);
          const water = gradientPaint(trace.paints, 'fill').value;
          const banks = gradientPaint(trace.paints, 'stroke').value;
          const palette = mapThemePalette(theme);
          const start = color ? theme === 'monochrome' ? greyscaleColor(color) : color : palette.river;
          expect(water.stops[0]).toEqual([0, start]);
          expect(water.stops.at(-1)).toEqual([1, palette.terrainColors[terrain]]);
          expect(banks.axis).toEqual(water.axis);
          expect(banks.stops[0]).toEqual([0, palette.ink]);
          expect(banks.stops.at(-1)?.[0]).toBe(1);
          expect(banks.stops.at(-1)?.[1]).toMatch(
            new RegExp(`^(?:${palette.terrainColors[terrain]}|transparent|rgba\\([^)]*,\\s*0\\))$`, 'i'),
          );
          expect(trace.paints.every((paint) => paint.kind !== 'stroke' || paint.dash.length === 0)).toBe(true);
          expect(waterAt(trace.paints, { x: 100, y: 80 })).toBe(start);
          expect(waterAt(trace.paints, { x: 239.99, y: 80 })).toBe(water);
        }
      }
    }
  });

  it('W4 blends the terminal band into the custom Sea or Water colour of the project', () => {
    for (const theme of ['coloured', 'monochrome'] as const) {
      for (const [terrain, key] of [[TerrainCode.Sea, 'sea'], [TerrainCode.Water, 'water']] as const) {
        const project = createMapProject({ width: 256, height: 128 });
        project.terrain.fill(terrain);
        project.settings.waterColors = { [key]: '#1e6fa8' };
        const trace = recordMouth();
        paintRiver(trace.ctx, river(), theme, project);
        expect(gradientPaint(trace.paints, 'fill').value.stops.at(-1)).toEqual([1, '#1e6fa8']);
      }
    }
  });

  it('W4 uses a two-width arc-length reach and constant terminal paints with linearly bounded geometry', () => {
    const project = createMapProject({ width: 256, height: 128 });
    for (const path of [
      river(),
      river([{ x: 230, y: 80 }, { x: 240, y: 80 }]),
      river([{ x: 40, y: 80 }, { x: 240, y: 80 }, { x: 240, y: 100 }]),
      ...[32, 256].flatMap((count) => {
        const linear = river(Array.from({ length: count }, (_, i) =>
          ({ x: 40 + 160 * i / (count - 1), y: 60 + (i % 2) * 20 })));
        const smooth = structuredClone(linear);
        delete smooth.geometry;
        return [linear, smooth];
      }),
    ]) {
      const trace = recordMouth(), flat = recordMouth();
      paintRiver(flat.ctx, path, 'coloured');
      paintRiver(trace.ctx, path, 'coloured', project);
      const water = gradientPaint(trace.paints, 'fill').value;
      const banks = gradientPaint(trace.paints, 'stroke').value;
      const end = path.points.at(-1)!;
      expect(water.axis.slice(2)).toEqual([end.x, end.y]);
      expect(water.axis.every(Number.isFinite)).toBe(true);
      expect(banks.axis).toEqual(water.axis);
      expect(trace.commands()).toBeLessThanOrEqual(flat.commands() * 6);
      const samples = samplePlacedPath(path);
      let remaining = 2 * path.width;
      let split = samples[0];
      for (let i = samples.length - 1; i > 0; i--) {
        const a = samples[i - 1], b = samples[i], length = Math.hypot(b.x - a.x, b.y - a.y);
        if (length === 0) continue;
        if (remaining <= length) {
          split = { x: b.x - (b.x - a.x) * remaining / length, y: b.y - (b.y - a.y) * remaining / length };
          break;
        }
        remaining -= length;
      }
      expect(water.axis[0]).toBeCloseTo(split.x, 8);
      expect(water.axis[1]).toBeCloseTo(split.y, 8);
    }
  });

  it('W4 confines returning-mouth gradients to the terminal footprint and keeps a finite closed-reach axis', () => {
    const project = createMapProject({ width: 256, height: 128 });
    const path = river([{ x: 20, y: 80 }, { x: 220, y: 80 }, { x: 220, y: 64 }, { x: 204, y: 64 }]);
    const trace = recordMouth();
    paintRiver(trace.ctx, path, 'coloured', project);
    const water = gradientPaint(trace.paints, 'fill');
    const banks = gradientPaint(trace.paints, 'stroke');
    expect(water.value.axis).toEqual([220, 80, 204, 64]);
    expect(waterAt(trace.paints, { x: 100, y: 80 })).toBe(mapThemePalette('coloured').river);
    for (const x of [100, 150]) {
      expect(covers(water, { x, y: 80 })).toBe(false);
      expect(covers(banks, { x, y: 80 })).toBe(false);
    }
    for (const point of [{ x: 219.9, y: 79.9 }, { x: 219.9, y: 64.1 }, { x: 210, y: 64 }]) {
      expect(waterAt(trace.paints, point), 'continuous water through terminal bends').toBe(water.value);
    }
    const side = path.width / 2 - 0.1;
    for (const x of [204.0001, 204.001]) for (const y of [64 - side, 64, 64 + side]) {
      expect(waterAt(trace.paints, { x, y }), 'the full wet cap is water, not ink').toBe(water.value);
    }
    const loop = river([{ x: 20, y: 80 }, { x: 200, y: 80 }, { x: 208, y: 80 },
      { x: 208, y: 88 }, { x: 200, y: 88 }, { x: 200, y: 80 }]);
    const loopTrace = recordMouth();
    paintRiver(loopTrace.ctx, loop, 'coloured', project);
    const axis = gradientPaint(loopTrace.paints, 'fill').value.axis;
    expect(axis.every(Number.isFinite)).toBe(true);
    expect(axis.slice(2)).toEqual([200, 80]);
    expect(Math.hypot(axis[2] - axis[0], axis[3] - axis[1])).toBeCloseTo(2 * loop.width, 8);
    expect(axis[0]).toBeCloseTo(200, 8);
    expect(axis[1]).toBeGreaterThan(80);
  });

  it('W4 preserves flat land invalid and terrain-free mouths and paints nothing for coincident rivers', () => {
    const project = createMapProject({ width: 256, height: 128 });
    const path = river();
    const reference = recordMouth();
    paintRiver(reference.ctx, path, 'parchment');
    expect(reference.paints.map((paint) => paint.value)).toEqual([
      mapThemePalette('parchment').ink, mapThemePalette('parchment').river,
    ]);
    project.terrain[Math.floor(80 / project.cellSize) * project.columns + Math.floor(240 / project.cellSize)] = TerrainCode.Land;
    const unknown = { ...project, terrain: project.terrain.slice().fill(255) };
    const missing = { ...project, terrain: new Uint8Array() };
    for (const terrain of [project, unknown, missing, undefined]) {
      const trace = recordMouth();
      paintRiver(trace.ctx, path, 'parchment', terrain);
      expect(trace.paints).toEqual(reference.paints);
    }
    for (const point of [{ x: 257, y: 80 }, { x: -1, y: 80 }, { x: 200, y: 129 }]) {
      const invalid = river([{ x: 40, y: 80 }, point]);
      const flat = recordMouth(), actual = recordMouth();
      paintRiver(flat.ctx, invalid, 'coloured');
      paintRiver(actual.ctx, invalid, 'coloured', project);
      expect(actual.paints).toEqual(flat.paints);
    }
    const empty = recordMouth();
    paintRiver(empty.ctx, river([{ x: 100, y: 80 }, { x: 100, y: 80 }, { x: 100, y: 80 }]), 'coloured', project);
    expect(empty.paints).toEqual([]);
  });
});
