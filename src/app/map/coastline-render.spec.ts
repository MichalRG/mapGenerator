import { buildCoastline, type CoastContour, type CoastFringeCell, type CoastlineGeometry } from './coastline';
import {
  COASTLINE_COLOR,
  COASTLINE_WIDTH,
  coastlineFillStyle,
  drawCoastline,
  type CoastlineContext,
} from './coastline-render';
import { BiomeCode, TerrainCode } from './catalog';
import { CELL_SIZE, createMapProject } from './map-project';
import { INK } from './symbol-art';

// ---- recording context ---------------------------------------------------------------------------
// A Proxy whose get trap returns a recording function for any key (unless the key is listed as
// missing) and whose set trap records the write. Reads are recorded too, so the spec can show that
// the draw step only reads members that it then calls.

type Event =
  | { kind: 'get'; key: string }
  | { kind: 'set'; key: string; value: unknown }
  | { kind: 'call'; key: string; args: unknown[] };

interface RecorderOptions {
  /** Methods that throw this value when called (the call is recorded first). */
  throws?: Record<string, unknown>;
  /** Members that read as undefined, as if the context lacked them. */
  missing?: readonly string[];
}

interface Recorder {
  ctx: CoastlineContext;
  events: Event[];
}

function recorder(options: RecorderOptions = {}): Recorder {
  const events: Event[] = [];
  const target: Record<string, unknown> = {};
  const proxy = new Proxy(target, {
    get(_target, key): unknown {
      const name = String(key);
      events.push({ kind: 'get', key: name });
      if (options.missing?.includes(name)) return undefined;
      return (...args: unknown[]): void => {
        events.push({ kind: 'call', key: name, args });
        if (options.throws && Object.prototype.hasOwnProperty.call(options.throws, name)) throw options.throws[name];
      };
    },
    set(_target, key, value): boolean {
      events.push({ kind: 'set', key: String(key), value });
      return true;
    },
  });
  return { ctx: proxy as unknown as CoastlineContext, events };
}

type PathOp = [string, ...number[]];

interface ClipRecord {
  seq: number;
  ops: PathOp[];
  args: unknown[];
}

interface FillRecord {
  seq: number;
  ops: PathOp[];
  fillStyle: unknown;
  active: ClipRecord[];
}

interface StrokeRecord {
  seq: number;
  ops: PathOp[];
  strokeStyle: unknown;
  lineWidth: unknown;
  lineJoin: unknown;
  active: ClipRecord[];
}

interface Analysis {
  events: Event[];
  calls: { seq: number; key: string; args: unknown[] }[];
  clips: ClipRecord[];
  fills: FillRecord[];
  strokes: StrokeRecord[];
  balanced: boolean;
}

/** Replays the event log like a canvas would: path, style and clip state with save/restore. */
function analyse(events: Event[]): Analysis {
  const calls: Analysis['calls'] = [];
  const clips: ClipRecord[] = [];
  const fills: FillRecord[] = [];
  const strokes: StrokeRecord[] = [];
  let balanced = true;
  let path: PathOp[] = [];
  let styles: Record<string, unknown> = {};
  let active: ClipRecord[] = [];
  const stack: { styles: Record<string, unknown>; active: ClipRecord[] }[] = [];
  events.forEach((event: Event, seq: number) => {
    if (event.kind === 'set') {
      styles = { ...styles, [event.key]: event.value };
      return;
    }
    if (event.kind !== 'call') return;
    calls.push({ seq, key: event.key, args: event.args });
    switch (event.key) {
      case 'save':
        stack.push({ styles, active });
        break;
      case 'restore': {
        const top = stack.pop();
        if (!top) balanced = false;
        else {
          styles = top.styles;
          active = top.active;
        }
        break;
      }
      case 'beginPath':
        path = [];
        break;
      case 'rect':
      case 'moveTo':
      case 'lineTo':
      case 'closePath':
        path.push([event.key, ...(event.args as number[])]);
        break;
      case 'clip': {
        const record: ClipRecord = { seq, ops: [...path], args: event.args };
        clips.push(record);
        active = [...active, record];
        break;
      }
      case 'fill':
        fills.push({ seq, ops: [...path], fillStyle: styles['fillStyle'], active });
        break;
      case 'stroke':
        strokes.push({
          seq,
          ops: [...path],
          strokeStyle: styles['strokeStyle'],
          lineWidth: styles['lineWidth'],
          lineJoin: styles['lineJoin'],
          active,
        });
        break;
      default:
        break;
    }
  });
  if (stack.length !== 0) balanced = false;
  return { events, calls, clips, fills, strokes, balanced };
}

function draw(geometry: CoastlineGeometry, options: RecorderOptions = {}): Analysis {
  const r = recorder(options);
  drawCoastline(r.ctx, geometry);
  return analyse(r.events);
}

function countOf(analysis: Analysis, key: string): number {
  return analysis.calls.filter((c: { key: string }) => c.key === key).length;
}

// ---- geometry fixtures ---------------------------------------------------------------------------

function ringOps(rings: readonly ArrayLike<number>[]): PathOp[] {
  const ops: PathOp[] = [];
  for (const ring of rings) {
    ops.push(['moveTo', ring[0], ring[1]]);
    for (let i = 2; i + 1 < ring.length; i += 2) ops.push(['lineTo', ring[i], ring[i + 1]]);
    ops.push(['closePath']);
  }
  return ops;
}

function contourOps(contours: readonly CoastContour[]): PathOp[] {
  const ops: PathOp[] = [];
  for (const contour of contours) {
    const p = contour.points;
    ops.push(['moveTo', p[0], p[1]]);
    for (let i = 2; i + 1 < p.length; i += 2) ops.push(['lineTo', p[i], p[i + 1]]);
    if (contour.closed) ops.push(['closePath']);
  }
  return ops;
}

const RING_A = new Float64Array([8, 8, 24, 8, 24, 20, 8, 20]);
const RING_B = new Float64Array([12, 11, 20, 11, 20, 16, 12, 16]);
const OPEN = new Float64Array([0, 5, 6, 9, 0, 12]);

function cell(
  col: number,
  row: number,
  side: 'outside' | 'inside',
  rgb: [number, number, number],
  cropped?: { width: number; height: number },
): CoastFringeCell {
  return { col, row, x: col * 4, y: row * 4, width: cropped?.width ?? 4, height: cropped?.height ?? 4, side, rgb };
}

const SEA_RGB: [number, number, number] = [31, 78, 121];
const WATER_RGB: [number, number, number] = [79, 143, 192];
const FOREST_RGB: [number, number, number] = [47, 107, 47];
const LAND_RGB: [number, number, number] = [200, 185, 138];

/** Inside and outside cells are interleaved on purpose; one cell is cropped by the map edge. */
const FRINGE: CoastFringeCell[] = [
  cell(2, 2, 'inside', FOREST_RGB),
  cell(1, 1, 'outside', SEA_RGB),
  cell(3, 2, 'inside', LAND_RGB),
  cell(2, 1, 'outside', WATER_RGB),
  cell(3, 1, 'outside', SEA_RGB),
  cell(4, 2, 'inside', FOREST_RGB),
  cell(7, 6, 'outside', WATER_RGB, { width: 2, height: 2 }),
];

const G1: CoastlineGeometry = {
  width: 30,
  height: 26,
  contours: [
    { closed: true, points: RING_A },
    { closed: false, points: OPEN },
    { closed: true, points: RING_B },
  ],
  fillRings: [RING_A, RING_B],
  fringe: FRINGE,
};

const EMPTY: CoastlineGeometry = { width: 32, height: 32, contours: [], fillRings: [], fringe: [] };

function rectKey(args: unknown[]): string {
  return args.join(',');
}

interface CellFill {
  cell: CoastFringeCell;
  fill: FillRecord;
}

/** Finds, for every fringe cell, the fill whose path contains exactly its rectangle. */
function cellFills(analysis: Analysis, geometry: CoastlineGeometry): CellFill[] {
  const byRect = new Map<string, FillRecord[]>();
  for (const fill of analysis.fills) {
    for (const op of fill.ops) {
      if (op[0] !== 'rect') continue;
      const key = rectKey(op.slice(1));
      byRect.set(key, [...(byRect.get(key) ?? []), fill]);
    }
  }
  return geometry.fringe.map((c: CoastFringeCell) => {
    const found = byRect.get(rectKey([c.x, c.y, c.width, c.height])) ?? [];
    expect(found, `fills of cell ${c.col},${c.row}`).toHaveLength(1);
    return { cell: c, fill: found[0] };
  });
}

// ---- tests -----------------------------------------------------------------------------------------

describe('coastline-render constants', () => {
  it('draws the outline 1.5 map units wide in the INK colour', () => {
    expect(COASTLINE_WIDTH).toBe(1.5);
    expect(COASTLINE_COLOR).toBe(INK);
    expect(COASTLINE_COLOR).toBe('#2b2118');
  });

  it('formats an RGB triple as a lowercase #rrggbb colour with two digits per channel', () => {
    expect(coastlineFillStyle([31, 78, 121])).toBe('#1f4e79');
    expect(coastlineFillStyle([200, 185, 138])).toBe('#c8b98a');
    expect(coastlineFillStyle([0, 0, 0])).toBe('#000000');
    expect(coastlineFillStyle([5, 10, 15])).toBe('#050a0f');
    expect(coastlineFillStyle([255, 0, 255])).toBe('#ff00ff');
  });
});

describe('drawCoastline with nothing to draw', () => {
  it('reads and writes no member of the context for geometry without contours, rings or fringe cells', () => {
    const traps: string[] = [];
    const ctx = new Proxy({} as Record<string, unknown>, {
      get(_t, key): unknown {
        traps.push(`get ${String(key)}`);
        return () => undefined;
      },
      set(_t, key): boolean {
        traps.push(`set ${String(key)}`);
        return true;
      },
      has(_t, key): boolean {
        traps.push(`has ${String(key)}`);
        return true;
      },
    });
    drawCoastline(ctx as unknown as CoastlineContext, EMPTY);
    expect(traps).toEqual([]);
  });

  it('draws nothing for the geometry of an all-Sea map', () => {
    const r = recorder();
    drawCoastline(r.ctx, buildCoastline(createMapProject({ width: 64, height: 64 })));
    expect(r.events).toEqual([]);
  });
});

describe('drawCoastline context discipline', () => {
  it('makes save the first call and restore the last, balanced', () => {
    const analysis = draw(G1);
    expect(analysis.calls[0].key).toBe('save');
    expect(analysis.calls[analysis.calls.length - 1].key).toBe('restore');
    expect(analysis.balanced).toBe(true);
    expect(countOf(analysis, 'save')).toBe(countOf(analysis, 'restore'));
    expect(countOf(analysis, 'save')).toBeGreaterThanOrEqual(1);
  });

  it('never transforms the context', () => {
    const analysis = draw(G1);
    for (const key of ['translate', 'scale', 'rotate', 'transform', 'setTransform', 'resetTransform']) {
      expect(countOf(analysis, key), key).toBe(0);
    }
  });

  it('only reads context members that it calls at once, and never reads a property value', () => {
    const analysis = draw(G1);
    const events = analysis.events;
    const methods = ['save', 'restore', 'beginPath', 'rect', 'moveTo', 'lineTo', 'closePath', 'clip', 'fill', 'stroke', 'setLineDash'];
    events.forEach((event: Event, i: number) => {
      if (event.kind !== 'get') return;
      expect(methods, `read of ${event.key}`).toContain(event.key);
      const next = events[i + 1];
      expect(next && next.kind === 'call' && next.key === event.key, `read of ${event.key} is not called`).toBe(true);
    });
    for (const key of ['fillStyle', 'strokeStyle', 'lineWidth', 'lineJoin', 'lineCap', 'canvas']) {
      expect(events.some((e: Event) => e.kind === 'get' && e.key === key), key).toBe(false);
    }
  });

  it('only writes the style properties fillStyle, strokeStyle, lineWidth, lineJoin and lineCap', () => {
    const analysis = draw(G1);
    const written = new Set(analysis.events.filter((e: Event) => e.kind === 'set').map((e: Event) => (e as { key: string }).key));
    for (const key of written) {
      expect(['fillStyle', 'strokeStyle', 'lineWidth', 'lineJoin', 'lineCap'], key).toContain(key);
    }
  });

  it('records identical call and write logs when the same geometry is drawn twice', () => {
    const a = recorder();
    const b = recorder();
    drawCoastline(a.ctx, G1);
    drawCoastline(b.ctx, G1);
    expect(b.events).toEqual(a.events);
    expect(a.events.length).toBeGreaterThan(10);
  });
});

describe('drawCoastline map clip', () => {
  it('clips to the map rectangle before the first fill or stroke', () => {
    const analysis = draw(G1);
    const first = analysis.clips[0];
    expect(first).toBeDefined();
    expect(first.ops).toEqual([['rect', 0, 0, 30, 26]]);
    const firstPaint = Math.min(analysis.fills[0].seq, analysis.strokes[0].seq);
    expect(first.seq).toBeLessThan(firstPaint);
  });

  it('keeps the map clip active for every fill and every stroke', () => {
    const analysis = draw(G1);
    for (const fill of analysis.fills) expect(fill.active[0]).toBe(analysis.clips[0]);
    for (const stroke of analysis.strokes) expect(stroke.active[0]).toBe(analysis.clips[0]);
  });

  it('clips an outline-only geometry to the map rectangle too', () => {
    const geometry: CoastlineGeometry = { width: 30, height: 26, contours: [{ closed: false, points: OPEN }], fillRings: [], fringe: [] };
    const analysis = draw(geometry);
    expect(analysis.clips[0].ops).toEqual([['rect', 0, 0, 30, 26]]);
    expect(analysis.clips[0].seq).toBeLessThan(analysis.strokes[0].seq);
  });
});

describe('drawCoastline fills', () => {
  it('fills each fringe cell rectangle once, in the colour of its cell', () => {
    const analysis = draw(G1);
    const pairs = cellFills(analysis, G1);
    expect(pairs).toHaveLength(FRINGE.length);
    for (const { cell: c, fill } of pairs) {
      expect(fill.fillStyle, `cell ${c.col},${c.row}`).toBe(coastlineFillStyle(c.rgb));
    }
  });

  it('uses only rectangles of fringe cells in its fill paths', () => {
    const analysis = draw(G1);
    const known = new Set(FRINGE.map((c: CoastFringeCell) => rectKey([c.x, c.y, c.width, c.height])));
    for (const fill of analysis.fills) {
      expect(fill.ops.length).toBeGreaterThan(0);
      for (const op of fill.ops) {
        expect(op[0]).toBe('rect');
        expect(known.has(rectKey(op.slice(1)))).toBe(true);
      }
    }
  });

  it('passes the cropped rectangle of an edge cell through unchanged', () => {
    const analysis = draw(G1);
    const rects = analysis.fills.flatMap((f: FillRecord) => f.ops.map((op: PathOp) => rectKey(op.slice(1))));
    expect(rects).toContain('28,24,2,2');
  });

  it('fills every outside cell before any inside cell', () => {
    const analysis = draw(G1);
    const pairs = cellFills(analysis, G1);
    const outside = pairs.filter((p: CellFill) => p.cell.side === 'outside').map((p: CellFill) => p.fill.seq);
    const inside = pairs.filter((p: CellFill) => p.cell.side === 'inside').map((p: CellFill) => p.fill.seq);
    expect(outside.length).toBe(4);
    expect(inside.length).toBe(3);
    expect(Math.max(...outside)).toBeLessThan(Math.min(...inside));
  });

  it('fills outside cells inside a clip of the map rectangle plus the fill rings, using the even-odd rule', () => {
    const analysis = draw(G1);
    const expected: PathOp[] = [['rect', 0, 0, 30, 26], ...ringOps(G1.fillRings)];
    for (const { cell: c, fill } of cellFills(analysis, G1)) {
      if (c.side !== 'outside') continue;
      expect(fill.active, `cell ${c.col},${c.row}`).toHaveLength(2);
      expect(fill.active[1].ops).toEqual(expected);
      expect(fill.active[1].args).toEqual(['evenodd']);
    }
  });

  it('fills inside cells inside a clip of the fill rings alone, using the even-odd rule', () => {
    const analysis = draw(G1);
    const expected = ringOps(G1.fillRings);
    for (const { cell: c, fill } of cellFills(analysis, G1)) {
      if (c.side !== 'inside') continue;
      expect(fill.active, `cell ${c.col},${c.row}`).toHaveLength(2);
      expect(fill.active[1].ops).toEqual(expected);
      expect(fill.active[1].args).toEqual(['evenodd']);
    }
  });

  it('builds each ring in the clip as moveTo to its first point, lineTo the rest, then closePath', () => {
    const analysis = draw(G1);
    const insideClip = analysis.clips.find((c: ClipRecord) => c.ops.length === 10);
    expect(insideClip).toBeDefined();
    expect(insideClip!.ops).toEqual([
      ['moveTo', 8, 8],
      ['lineTo', 24, 8],
      ['lineTo', 24, 20],
      ['lineTo', 8, 20],
      ['closePath'],
      ['moveTo', 12, 11],
      ['lineTo', 20, 11],
      ['lineTo', 20, 16],
      ['lineTo', 12, 16],
      ['closePath'],
    ]);
  });

  it('draws only the outside group when there are no inside cells', () => {
    const outsideOnly: CoastlineGeometry = { ...G1, fringe: FRINGE.filter((c: CoastFringeCell) => c.side === 'outside') };
    const analysis = draw(outsideOnly);
    const pairs = cellFills(analysis, outsideOnly);
    expect(pairs).toHaveLength(4);
    expect(analysis.balanced).toBe(true);
    for (const { fill } of pairs) expect(fill.active[1].ops[0]).toEqual(['rect', 0, 0, 30, 26]);
  });

  it('draws only the inside group when there are no outside cells', () => {
    const insideOnly: CoastlineGeometry = { ...G1, fringe: FRINGE.filter((c: CoastFringeCell) => c.side === 'inside') };
    const analysis = draw(insideOnly);
    const pairs = cellFills(analysis, insideOnly);
    expect(pairs).toHaveLength(3);
    expect(analysis.balanced).toBe(true);
    for (const { fill } of pairs) expect(fill.active[1].ops).toEqual(ringOps(G1.fillRings));
  });

  it('does not fill anything for geometry without fringe cells', () => {
    const analysis = draw({ ...G1, fringe: [] });
    expect(analysis.fills).toHaveLength(0);
  });
});

describe('drawCoastline outline', () => {
  it('writes strokeStyle #2b2118, lineWidth 1.5 and lineJoin round before the first stroke', () => {
    const analysis = draw(G1);
    expect(analysis.strokes.length).toBeGreaterThan(0);
    for (const stroke of analysis.strokes) {
      expect(stroke.strokeStyle).toBe('#2b2118');
      expect(stroke.strokeStyle).toBe(COASTLINE_COLOR);
      expect(stroke.lineWidth).toBe(1.5);
      expect(stroke.lineWidth).toBe(COASTLINE_WIDTH);
      expect(stroke.lineJoin).toBe('round');
    }
  });

  it('strokes each contour as moveTo to its first point then lineTo through the rest, in order', () => {
    const analysis = draw(G1);
    const stroked = analysis.strokes.flatMap((s: StrokeRecord) => s.ops);
    expect(stroked).toEqual(contourOps(G1.contours));
    expect(stroked.filter((op: PathOp) => op[0] === 'moveTo')).toHaveLength(3);
  });

  it('closes the closed contours with closePath and leaves the open contour open', () => {
    const analysis = draw(G1);
    const stroked = analysis.strokes.flatMap((s: StrokeRecord) => s.ops);
    expect(stroked.filter((op: PathOp) => op[0] === 'closePath')).toHaveLength(2);
    const openStart = stroked.findIndex((op: PathOp) => op[0] === 'moveTo' && op[1] === 0 && op[2] === 5);
    expect(openStart).toBeGreaterThan(0);
    expect(stroked[openStart + 1]).toEqual(['lineTo', 6, 9]);
    expect(stroked[openStart + 2]).toEqual(['lineTo', 0, 12]);
    expect(stroked[openStart + 3][0]).toBe('moveTo');
  });

  it('strokes only after the last fill', () => {
    const analysis = draw(G1);
    const lastFill = Math.max(...analysis.fills.map((f: FillRecord) => f.seq));
    for (const stroke of analysis.strokes) expect(stroke.seq).toBeGreaterThan(lastFill);
  });

  it('strokes outside any group clip, so only the map clip applies to the outline', () => {
    const analysis = draw(G1);
    for (const stroke of analysis.strokes) expect(stroke.active).toHaveLength(1);
  });

  it('draws the outline when there are no fringe cells', () => {
    const analysis = draw({ ...G1, fringe: [] });
    expect(analysis.strokes.flatMap((s: StrokeRecord) => s.ops)).toEqual(contourOps(G1.contours));
    expect(analysis.balanced).toBe(true);
  });
});

describe('drawCoastline errors', () => {
  const METHODS = ['beginPath', 'rect', 'moveTo', 'lineTo', 'closePath', 'clip', 'fill', 'stroke'];

  function attempt(options: RecorderOptions): { error: unknown; analysis: Analysis } {
    const r = recorder(options);
    let error: unknown = undefined;
    let thrown = false;
    try {
      drawCoastline(r.ctx, G1);
    } catch (e) {
      thrown = true;
      error = e;
    }
    expect(thrown, 'drawCoastline did not throw').toBe(true);
    return { error, analysis: analyse(r.events) };
  }

  it('propagates an Error thrown by stroke and restores as often as it saved', () => {
    const failure = new Error('canvas exploded');
    const { error, analysis } = attempt({ throws: { stroke: failure } });
    expect(error).toBe(failure);
    expect(countOf(analysis, 'restore')).toBe(countOf(analysis, 'save'));
    expect(countOf(analysis, 'save')).toBeGreaterThanOrEqual(1);
  });

  it('propagates a non-Error thrown by clip and restores as often as it saved', () => {
    const { error, analysis } = attempt({ throws: { clip: 'not an error object' } });
    expect(error).toBe('not an error object');
    expect(countOf(analysis, 'restore')).toBe(countOf(analysis, 'save'));
  });

  it('propagates an Error thrown by fill from inside a group and restores every save', () => {
    const failure = new Error('fill failed');
    const { error, analysis } = attempt({ throws: { fill: failure } });
    expect(error).toBe(failure);
    expect(countOf(analysis, 'restore')).toBe(countOf(analysis, 'save'));
    expect(analysis.balanced).toBe(true);
  });

  it('propagates the error and restores as often as it saved whichever drawing method throws', () => {
    for (const method of METHODS) {
      const failure = new Error(`${method} failed`);
      const { error, analysis } = attempt({ throws: { [method]: failure } });
      expect(error, method).toBe(failure);
      expect(countOf(analysis, 'restore'), method).toBe(countOf(analysis, 'save'));
    }
  });

  it('throws when a required drawing method is missing', () => {
    for (const method of ['save', 'restore', ...METHODS]) {
      const r = recorder({ missing: [method] });
      expect(() => drawCoastline(r.ctx, G1), method).toThrow();
    }
  });

  it('still restores as often as it saved when a method in the middle of the drawing is missing', () => {
    for (const method of METHODS) {
      const r = recorder({ missing: [method] });
      expect(() => drawCoastline(r.ctx, G1), method).toThrow();
      const analysis = analyse(r.events);
      expect(countOf(analysis, 'restore'), method).toBe(countOf(analysis, 'save'));
    }
  });
});

describe('drawCoastline on built geometry', () => {
  function island() {
    const project = createMapProject({ width: 64, height: 64 });
    for (let row = 5; row <= 9; row++) {
      for (let col = 4; col <= 9; col++) {
        project.terrain[row * project.columns + col] = TerrainCode.Land;
        project.biome[row * project.columns + col] = BiomeCode.Forest;
      }
    }
    project.terrain[7 * project.columns + 6] = TerrainCode.Water;
    project.terrain[0] = TerrainCode.Land;
    return project;
  }

  it('draws every fringe cell once and strokes every contour of a built island', () => {
    const geometry = buildCoastline(island());
    expect(geometry.fringe.length).toBeGreaterThan(10);
    const analysis = draw(geometry);
    const pairs = cellFills(analysis, geometry);
    expect(pairs).toHaveLength(geometry.fringe.length);
    for (const { cell: c, fill } of pairs) expect(fill.fillStyle).toBe(coastlineFillStyle(c.rgb));
    expect(analysis.strokes.flatMap((s: StrokeRecord) => s.ops)).toEqual(contourOps(geometry.contours));
    expect(analysis.balanced).toBe(true);
    expect(analysis.calls[0].key).toBe('save');
    expect(analysis.calls[analysis.calls.length - 1].key).toBe('restore');
  });

  it('clips the groups to the fill rings of a built island', () => {
    const geometry = buildCoastline(island());
    const analysis = draw(geometry);
    const mapRect: PathOp = ['rect', 0, 0, geometry.width, geometry.height];
    expect(analysis.clips[0].ops).toEqual([mapRect]);
    for (const { cell: c, fill } of cellFills(analysis, geometry)) {
      const expected = c.side === 'outside' ? [mapRect, ...ringOps(geometry.fillRings)] : ringOps(geometry.fillRings);
      expect(fill.active[1].ops).toEqual(expected);
    }
  });

  it('uses the cell size as the rectangle size of every built fringe cell', () => {
    const geometry = buildCoastline(island());
    const analysis = draw(geometry);
    for (const fill of analysis.fills) {
      for (const op of fill.ops) {
        expect(op[3]).toBe(CELL_SIZE);
        expect(op[4]).toBe(CELL_SIZE);
      }
    }
  });
});
