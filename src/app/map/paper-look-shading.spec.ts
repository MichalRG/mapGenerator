import { TerrainCode } from './catalog';
import { buildCoastline, type CoastContour, type CoastlineGeometry } from './coastline';
import { createMapProject, type MapProject } from './map-project';
import { buildPaperLook } from './paper-look';
import { drawInnerShading } from './paper-look-render';
import type { MapTheme } from './themes';

/**
 * P1 DEBT D4: the inner shading is smooth. The drawing is replayed with the same small model of the
 * canvas that the frozen paper-look-render spec uses (strokes with lineWidth, globalAlpha and clips),
 * and the inland boundary of every opacity level is measured by bisection on the replayed shade.
 */

const SLOW = 120000;
const THEMES: readonly MapTheme[] = ['parchment', 'monochrome'];
const SHADE_LAND = TerrainCode.Land;

type ShadeCall = [string, ...unknown[]];
type ShadePoint = [number, number];

interface ShadeSubpath {
  points: ShadePoint[];
  closed: boolean;
}

interface ShadeClip {
  subpaths: ShadeSubpath[];
}

interface ShadeEvent {
  lineWidth: number;
  alpha: number;
  subpaths: ShadeSubpath[];
  clips: ShadeClip[];
}

interface ShadeRecording {
  log: ShadeCall[];
  gets: string[];
  context: unknown;
}

function recording(throwOnStroke = false): ShadeRecording {
  const log: ShadeCall[] = [];
  const gets: string[] = [];
  const context = new Proxy({} as Record<string, unknown>, {
    get(_target, key): unknown {
      const name = String(key);
      gets.push(name);
      return (...args: unknown[]): void => {
        log.push([name, ...args]);
        if (throwOnStroke && name === 'stroke') throw new Error('stroke failed');
      };
    },
    set(_target, key, value): boolean {
      log.push([`set:${String(key)}`, value]);
      return true;
    },
  });
  return { log, gets, context };
}

function replay(log: ShadeCall[]): ShadeEvent[] {
  interface ShadeState {
    alpha: number;
    lineWidth: number;
    clips: ShadeClip[];
  }
  const out: ShadeEvent[] = [];
  const stack: ShadeState[] = [];
  let state: ShadeState = { alpha: 1, lineWidth: 1, clips: [] };
  let path: ShadeSubpath[] = [];
  for (const call of log) {
    const args = call.slice(1);
    switch (call[0]) {
      case 'save':
        stack.push({ ...state, clips: state.clips.slice() });
        break;
      case 'restore': {
        const previous = stack.pop();
        if (previous) state = previous;
        break;
      }
      case 'set:globalAlpha':
        state.alpha = Number(args[0]);
        break;
      case 'set:lineWidth':
        state.lineWidth = Number(args[0]);
        break;
      case 'beginPath':
        path = [];
        break;
      case 'moveTo':
        path.push({ points: [[Number(args[0]), Number(args[1])]], closed: false });
        break;
      case 'lineTo':
        if (path.length === 0) path.push({ points: [], closed: false });
        path[path.length - 1].points.push([Number(args[0]), Number(args[1])]);
        break;
      case 'closePath':
        if (path.length > 0) path[path.length - 1].closed = true;
        break;
      case 'clip':
        state.clips = [...state.clips, { subpaths: path.map((s: ShadeSubpath) => ({ points: s.points.slice(), closed: s.closed })) }];
        break;
      case 'stroke':
        out.push({
          lineWidth: state.lineWidth,
          alpha: state.alpha,
          subpaths: path.map((s: ShadeSubpath) => ({ points: s.points.slice(), closed: s.closed })),
          clips: state.clips.slice(),
        });
        break;
      default:
        break;
    }
  }
  return out;
}

function insideSubpaths(subpaths: ShadeSubpath[], x: number, y: number): boolean {
  let inside = false;
  for (const sp of subpaths) {
    const pts = sp.points;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i];
      const [xj, yj] = pts[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}

function distToSegment(px: number, py: number, a: ShadePoint, b: ShadePoint): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / len2));
  return Math.hypot(px - (a[0] + t * dx), py - (a[1] + t * dy));
}

function covers(event: ShadeEvent, x: number, y: number): boolean {
  const half = event.lineWidth / 2;
  for (const sp of event.subpaths) {
    const pts = sp.points;
    for (let i = 0; i + 1 < pts.length; i++) if (distToSegment(x, y, pts[i], pts[i + 1]) <= half) return true;
    if (sp.closed && pts.length > 2 && distToSegment(x, y, pts[pts.length - 1], pts[0]) <= half) return true;
  }
  return false;
}

function shadeAt(events: ShadeEvent[], x: number, y: number): number {
  let keep = 1;
  for (const event of events) {
    if (!event.clips.every((clip: ShadeClip) => insideSubpaths(clip.subpaths, x, y))) continue;
    if (covers(event, x, y)) keep *= 1 - event.alpha;
  }
  return 1 - keep;
}

// ---- fixtures -------------------------------------------------------------------------------------

function fill(project: MapProject, land: (col: number, row: number) => boolean): MapProject {
  for (let row = 0; row < project.rows; row++) {
    for (let col = 0; col < project.columns; col++) {
      if (land(col, row)) project.terrain[row * project.columns + col] = SHADE_LAND;
    }
  }
  return project;
}

const staircase = (a: number, b: number): MapProject =>
  fill(createMapProject({ width: 256, height: 256 }), (col: number, row: number) => col * b < row * a + 32 * (b - a));

const disc = (radius: number, lake: boolean): MapProject =>
  fill(createMapProject({ width: 256, height: 256 }), (col: number, row: number) => {
    const inside = Math.hypot(col * 4 + 2 - 128, row * 4 + 2 - 128) < radius;
    return lake ? !inside : inside;
  });

const westCoast = (): MapProject => fill(createMapProject({ width: 128, height: 96 }), (col: number) => col < 16);

const lakeIsland = (): MapProject =>
  fill(createMapProject({ width: 128, height: 96 }), (col: number, row: number) => {
    const island = col >= 6 && col <= 17 && row >= 5 && row <= 14;
    const lake = col >= 10 && col <= 13 && row >= 8 && row <= 11;
    return island && !lake;
  });

const pocketMap = (): MapProject =>
  fill(createMapProject({ width: 128, height: 96 }), (col: number, row: number) => !(col >= 13 && col <= 18 && row >= 9 && row <= 14));

interface ShadeRig {
  geometry: CoastlineGeometry;
  events: ShadeEvent[];
  steps: Array<{ reach: number; opacity: number }>;
}

function rig(project: MapProject, theme: MapTheme): ShadeRig {
  const geometry = buildCoastline(project, theme);
  const look = buildPaperLook(project, theme);
  if (!look) throw new Error('expected a paper look');
  const rec = recording();
  drawInnerShading(rec.context as never, geometry, look);
  return { geometry, events: replay(rec.log), steps: look.shading.map((s: { reach: number; opacity: number }) => ({ reach: s.reach, opacity: s.opacity })) };
}

/** The shade value that separates "at least k strokes cover" from "fewer", for k = 1..steps. */
function thresholds(steps: ShadeRig['steps']): number[] {
  const o = steps[0].opacity;
  const level = (k: number): number => 1 - Math.pow(1 - o, k);
  return steps.map((_s: unknown, i: number) => (level(i + 1) + level(i)) / 2);
}

/** The largest depth along a ray at which the shade is at least `thr`, found by a coarse scan and a bisection. */
function boundaryDepth(events: ShadeEvent[], at: (t: number) => ShadePoint, thr: number, bisections = 20): number {
  const far = 18;
  const shade = (t: number): number => {
    const [x, y] = at(t);
    return shadeAt(events, x, y);
  };
  for (let t = far; t >= 0; t -= 0.5) {
    if (shade(t) < thr) continue;
    let lo = t;
    let hi = t + 0.5;
    for (let i = 0; i < bisections; i++) {
      const mid = (lo + hi) / 2;
      if (shade(mid) >= thr) lo = mid;
      else hi = mid;
    }
    return lo;
  }
  return Number.NaN;
}

function maxTurnDeg(points: ShadePoint[]): number {
  let worst = 0;
  for (let i = 1; i + 1 < points.length; i++) {
    const a1 = Math.atan2(points[i][1] - points[i - 1][1], points[i][0] - points[i - 1][0]);
    const a2 = Math.atan2(points[i + 1][1] - points[i][1], points[i + 1][0] - points[i][0]);
    let turn = Math.abs(a2 - a1);
    if (turn > Math.PI) turn = 2 * Math.PI - turn;
    worst = Math.max(worst, (turn * 180) / Math.PI);
  }
  return worst;
}

function contourPoints(c: CoastContour): ShadePoint[] {
  const out: ShadePoint[] = [];
  for (let i = 0; i + 1 < c.points.length; i += 2) out.push([c.points[i], c.points[i + 1]]);
  return out;
}

function distToContours(geometry: CoastlineGeometry, x: number, y: number): number {
  let best = Infinity;
  for (const c of geometry.contours) {
    const pts = contourPoints(c);
    const n = c.closed ? pts.length : pts.length - 1;
    for (let i = 0; i < n; i++) best = Math.min(best, distToSegment(x, y, pts[i], pts[(i + 1) % pts.length]));
  }
  return best;
}

interface ShadeBoundary {
  reach: number;
  points: ShadePoint[];
}

/** The level boundaries along a straight staircase coast, sampled every 0.25 units, 24 units or more from the frame. */
function staircaseBoundaries(
  a: number, b: number, rigged: ShadeRig,
  options: { spacing?: number; extent?: number; bisections?: number } = {},
): ShadeBoundary[] {
  const { spacing = 0.25, extent = 24, bisections = 20 } = options;
  const m = Math.hypot(a, b);
  const open = rigged.geometry.contours.filter((c: CoastContour) => !c.closed).sort((x, y) => y.points.length - x.points.length)[0];
  let sum = 0;
  let n = 0;
  for (const [x, y] of contourPoints(open)) {
    if (x < 24 || x > 232 || y < 24 || y > 232) continue;
    sum += (x * b - y * a) / m;
    n++;
  }
  const line = sum / n;
  const here = (128 * b - 128 * a) / m;
  const origin: ShadePoint = [128 + ((line - here) * b) / m, 128 - ((line - here) * a) / m];
  const tangent: ShadePoint = [a / m, b / m];
  const inland: ShadePoint = [-b / m, a / m];
  const thr = thresholds(rigged.steps);
  return rigged.steps.map((step: { reach: number }, k: number) => {
    const points: ShadePoint[] = [];
    for (let s = -extent; s <= extent; s += spacing) {
      const p: ShadePoint = [origin[0] + s * tangent[0], origin[1] + s * tangent[1]];
      const d = boundaryDepth(rigged.events, (t: number) => [p[0] + t * inland[0], p[1] + t * inland[1]], thr[k], bisections);
      points.push([p[0] + d * inland[0], p[1] + d * inland[1]]);
    }
    return { reach: step.reach, points };
  });
}

/** The level boundaries along half of a round island coast (inland = towards the centre) or lake shore (away from it). */
function roundBoundaries(
  lake: boolean, rigged: ShadeRig,
  options: { spacing?: number; arc?: number; bisections?: number } = {},
): ShadeBoundary[] {
  const { spacing = 0.25, arc = Math.PI, bisections = 20 } = options;
  const contour = rigged.geometry.contours.filter((c: CoastContour) => c.closed).sort((x, y) => y.points.length - x.points.length)[0];
  const pts = contourPoints(contour);
  const radius = pts.reduce((sum: number, [x, y]: ShadePoint) => sum + Math.hypot(x - 128, y - 128), 0) / pts.length;
  const thr = thresholds(rigged.steps);
  const sign = lake ? 1 : -1;
  return rigged.steps.map((step: { reach: number }, k: number) => {
    const points: ShadePoint[] = [];
    for (let theta = 0; theta <= arc; theta += spacing / radius) {
      const dir: ShadePoint = [Math.cos(theta), Math.sin(theta)];
      const d = boundaryDepth(rigged.events, (t: number) => [128 + (radius + sign * t) * dir[0], 128 + (radius + sign * t) * dir[1]], thr[k], bisections);
      points.push([128 + (radius + sign * d) * dir[0], 128 + (radius + sign * d) * dir[1]]);
    }
    return { reach: step.reach, points };
  });
}

function expectSmooth(boundaries: ShadeBoundary[], label: string): void {
  expect(boundaries.length, label).toBeGreaterThan(0);
  for (const boundary of boundaries) {
    for (const [x, y] of boundary.points) expect(Number.isFinite(x) && Number.isFinite(y), `${label} reach ${boundary.reach} found`).toBe(true);
    expect(maxTurnDeg(boundary.points), `${label} reach ${boundary.reach}`).toBeLessThanOrEqual(20);
  }
}

function expectNearNominal(boundaries: ShadeBoundary[], geometry: CoastlineGeometry, label: string, stride = 8): void {
  for (const boundary of boundaries) {
    for (let i = 0; i < boundary.points.length; i += stride) {
      const [x, y] = boundary.points[i];
      expect(Math.abs(distToContours(geometry, x, y) - boundary.reach), `${label} reach ${boundary.reach}`).toBeLessThanOrEqual(2);
    }
  }
}

const insideLand = (g: CoastlineGeometry, x: number, y: number): boolean =>
  insideSubpaths(
    g.fillRings.map((r: Float64Array) => ({ points: contourPoints({ closed: true, points: r }), closed: true })),
    x,
    y,
  );

/** (a), (d) and (e) of the follow-the-outline rules, sampled next to the outline. */
function expectNearCoast(project: MapProject, theme: MapTheme, label: string): void {
  const { geometry, events } = rig(project, theme);
  const rings = geometry.fillRings.map((r: Float64Array) => ({ points: contourPoints({ closed: true, points: r }), closed: true }));
  let landSamples = 0;
  for (const c of geometry.contours) {
    const pts = contourPoints(c);
    const stride = Math.max(1, Math.floor(pts.length / 150));
    for (let i = 1; i + 1 < pts.length; i += stride) {
      const [x, y] = pts[i];
      if (x < 4 || y < 4 || x > project.width - 4 || y > project.height - 4) continue;
      const tx = pts[i + 1][0] - pts[i - 1][0];
      const ty = pts[i + 1][1] - pts[i - 1][1];
      const len = Math.hypot(tx, ty);
      if (len === 0) continue;
      const nx = -ty / len;
      const ny = tx / len;
      const p1: ShadePoint = [x + 0.3 * nx, y + 0.3 * ny];
      const p2: ShadePoint = [x - 0.3 * nx, y - 0.3 * ny];
      const in1 = insideSubpaths(rings, p1[0], p1[1]);
      const in2 = insideSubpaths(rings, p2[0], p2[1]);
      if (in1 === in2) continue;
      const [land, sea] = in1 ? [p1, p2] : [p2, p1];
      const shade = shadeAt(events, land[0], land[1]);
      expect(shade, `${label} ${theme} land side at ${x.toFixed(1)},${y.toFixed(1)}`).toBeGreaterThanOrEqual(0.3);
      expect(shade, `${label} ${theme} land side at ${x.toFixed(1)},${y.toFixed(1)}`).toBeLessThanOrEqual(0.4);
      expect(shadeAt(events, sea[0], sea[1]), `${label} ${theme} sea side at ${x.toFixed(1)},${y.toFixed(1)}`).toBeLessThan(1e-9);
      landSamples++;
    }
  }
  expect(landSamples, `${label} ${theme} samples`).toBeGreaterThan(0);
}

/** (b), (d) and (e) of the follow-the-outline rules on a coarse grid over the whole map. */
function expectGrid(project: MapProject, theme: MapTheme, label: string): void {
  const { geometry, events } = rig(project, theme);
  for (let y = 1.3; y < project.height; y += 4) {
    for (let x = 1.3; x < project.width; x += 4) {
      const shade = shadeAt(events, x, y);
      expect(shade, `${label} ${theme} ${x},${y} at most 0.36`).toBeLessThanOrEqual(0.36);
      if (shade === 0) continue;
      expect(insideLand(geometry, x, y), `${label} ${theme} ${x},${y} shaded only on land`).toBe(true);
      expect(distToContours(geometry, x, y), `${label} ${theme} ${x},${y} shaded only within 14 units`).toBeLessThanOrEqual(14);
    }
  }
}

// ---- smoothness (AC1, AC2) ------------------------------------------------------------------------

describe('inner shading smoothness', () => {
  it('has smooth level boundaries on a 1:2 staircase coast', () => {
    for (const theme of THEMES) {
      expectSmooth(staircaseBoundaries(1, 2, rig(staircase(1, 2), theme), { extent: 12, bisections: 12 }), `1:2 ${theme}`);
    }
  }, SLOW);

  it('has smooth level boundaries on a 1:3 staircase coast', () => {
    for (const theme of THEMES) expectSmooth(staircaseBoundaries(1, 3, rig(staircase(1, 3), theme)), `1:3 ${theme}`);
  }, SLOW);

  it('has smooth level boundaries on a 2:3 staircase coast', () => {
    for (const theme of THEMES) expectSmooth(staircaseBoundaries(2, 3, rig(staircase(2, 3), theme)), `2:3 ${theme}`);
  }, SLOW);

  it('has smooth level boundaries on a 1:5 staircase coast', () => {
    for (const theme of THEMES) expectSmooth(staircaseBoundaries(1, 5, rig(staircase(1, 5), theme)), `1:5 ${theme}`);
  }, SLOW);

  it('has smooth level boundaries around a round island', () => {
    for (const theme of THEMES) expectSmooth(roundBoundaries(false, rig(disc(40, false), theme)), `island ${theme}`);
  }, SLOW);

  it('has smooth level boundaries around a round lake', () => {
    for (const theme of THEMES) {
      expectSmooth(roundBoundaries(true, rig(disc(32, true), theme), { arc: Math.PI / 2, bisections: 12 }), `lake ${theme}`);
    }
  }, SLOW);
});

// ---- regression guards: the band still follows the outline ----------------------------------------

describe('inner shading follows the outline', () => {
  it('keeps each level boundary near its nominal reach from the outline on gentle and round coasts', () => {
    const sampling = { spacing: 2, bisections: 12 };
    for (const theme of THEMES) {
      const s12 = rig(staircase(1, 2), theme);
      expectNearNominal(staircaseBoundaries(1, 2, s12, sampling), s12.geometry, `1:2 ${theme}`, 1);
      const s15 = rig(staircase(1, 5), theme);
      expectNearNominal(staircaseBoundaries(1, 5, s15, sampling), s15.geometry, `1:5 ${theme}`, 1);
      const island = rig(disc(40, false), theme);
      expectNearNominal(roundBoundaries(false, island, sampling), island.geometry, `island ${theme}`, 1);
      const lake = rig(disc(32, true), theme);
      expectNearNominal(roundBoundaries(true, lake, sampling), lake.geometry, `lake ${theme}`, 1);
    }
  }, SLOW);

  it('shades 0.30 to 0.40 next to the outline and nothing on the sea side, on every fixture', () => {
    const fixtures: Array<[string, MapProject]> = [
      ['west coast', westCoast()],
      ['lake island', lakeIsland()],
      ['pocket', pocketMap()],
      ['staircase 1:2', staircase(1, 2)],
      ['staircase 2:3', staircase(2, 3)],
      ['round island', disc(40, false)],
      ['round lake', disc(32, true)],
    ];
    for (const [label, project] of fixtures) for (const theme of THEMES) expectNearCoast(project, theme, label);
  }, SLOW);

  it('shades at most 0.36, only on land, and only within 14 units of an outline contour', () => {
    const fixtures: Array<[string, MapProject]> = [
      ['west coast', westCoast()],
      ['lake island', lakeIsland()],
      ['pocket', pocketMap()],
      ['staircase 1:3', staircase(1, 3)],
      ['round island', disc(40, false)],
      ['round lake', disc(32, true)],
    ];
    for (const [label, project] of fixtures) for (const theme of THEMES) expectGrid(project, theme, label);
  }, SLOW);

  it('draws no band along the frame where a staircase coast ends on it', () => {
    for (const [a, b] of [[1, 2], [1, 3]]) {
      for (const theme of THEMES) {
        const { geometry, events } = rig(staircase(a, b), theme);
        for (let v = 1; v <= 255; v += 2) {
          for (const [x, y] of [[1, v], [255, v], [v, 1], [v, 255]]) {
            if (!insideLand(geometry, x, y) || distToContours(geometry, x, y) <= 14) continue;
            expect(shadeAt(events, x, y), `${a}:${b} ${theme} frame point ${x},${y}`).toBeLessThan(1e-9);
          }
        }
      }
    }
  }, SLOW);
});

// ---- purity and edge inputs (AC13, AC14) ----------------------------------------------------------

describe('inner shading robustness', () => {
  const canon = (value: unknown): string =>
    JSON.stringify(value, (_key: string, v: unknown) => (ArrayBuffer.isView(v) ? Array.from(v as unknown as number[]) : v));

  it('builds the same look twice and leaves the project unchanged', () => {
    for (const theme of THEMES) {
      const project = lakeIsland();
      const before = canon(project);
      expect(canon(buildPaperLook(project, theme))).toBe(canon(buildPaperLook(project, theme)));
      expect(canon(project)).toBe(before);
    }
  });

  it('matches every save with a restore, also when a stroke throws', () => {
    for (const theme of THEMES) {
      const project = lakeIsland();
      const rec = recording(true);
      expect(() => drawInnerShading(rec.context as never, buildCoastline(project, theme), buildPaperLook(project, theme))).toThrow();
      const saves = rec.log.filter((c: ShadeCall) => c[0] === 'save').length;
      const restores = rec.log.filter((c: ShadeCall) => c[0] === 'restore').length;
      expect(saves).toBeGreaterThan(0);
      expect(restores).toBe(saves);
    }
  });

  it('touches no context member without a look, without contours, or on all-Sea and all-Land maps', () => {
    const land = fill(createMapProject({ width: 64, height: 64 }), () => true);
    const sea = createMapProject({ width: 64, height: 64 });
    const rec = recording();
    drawInnerShading(rec.context as never, buildCoastline(lakeIsland(), 'parchment'), null);
    drawInnerShading(rec.context as never, buildCoastline(land, 'parchment'), buildPaperLook(land, 'parchment'));
    drawInnerShading(rec.context as never, buildCoastline(sea, 'parchment'), buildPaperLook(sea, 'parchment'));
    expect(rec.gets).toEqual([]);
  });

  it('does not throw for invalid terrain or a zero-size map and draws no stroke', () => {
    const bad = { ...createMapProject({ width: 64, height: 64 }), terrain: new Uint8Array(5) } as MapProject;
    const fractional = { ...createMapProject({ width: 64, height: 64 }), columns: 2.5 } as MapProject;
    const empty = { ...createMapProject({ width: 64, height: 64 }), width: 0, height: 0, columns: 0, rows: 0, terrain: new Uint8Array(0), biome: new Uint8Array(0) } as MapProject;
    for (const project of [bad, fractional, empty]) {
      const rec = recording();
      expect(() => drawInnerShading(rec.context as never, buildCoastline(project, 'parchment'), buildPaperLook(project, 'parchment'))).not.toThrow();
      expect(rec.log.filter((c: ShadeCall) => c[0] === 'stroke').length).toBe(0);
    }
  });

  it('shades one-cell islands and lakes, a one-cell diagonal strip and a map that is not a multiple of 4', () => {
    const islandOne = fill(createMapProject({ width: 96, height: 96 }), (col: number, row: number) => col === 12 && row === 12);
    const lakeOne = fill(createMapProject({ width: 96, height: 96 }), (col: number, row: number) => !(col === 12 && row === 12));
    const strip = fill(createMapProject({ width: 128, height: 128 }), (col: number, row: number) => col === row && col > 4 && col < 27);
    const odd = fill(createMapProject({ width: 130, height: 98 }), (col: number) => col < 16);
    for (const theme of THEMES) {
      expectNearCoast(islandOne, theme, 'one-cell island');
      expectNearCoast(lakeOne, theme, 'one-cell lake');
      expectNearCoast(strip, theme, 'diagonal strip');
      expectNearCoast(odd, theme, 'odd-size map');
    }
  }, SLOW);
});
