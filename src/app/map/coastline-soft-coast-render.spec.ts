import { BiomeCode, TerrainCode } from './catalog';
import { buildCoastline } from './coastline';
import { COASTLINE_WIDTH, drawCoastline, drawVisibleCoastline } from './coastline-render';
import { distanceToSegment } from './coordinates';
import type { TerrainVisibility } from './layers';
import { createMapProject } from './map-project';
import { buildPaperLook } from './paper-look';
import { drawRipples, type PaperLookContext } from './paper-look-render';
import { MAP_THEMES, mapThemePalette, type MapTheme } from './themes';

type Ring = number[];
interface PaintStroke {
  path: Ring[];
  clips: Ring[][];
  width: number;
  color: string;
  alpha: number;
}

function contains(rings: Ring[], x: number, y: number): boolean {
  let hit = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
      if (ring[i + 1] > y !== ring[j + 1] > y &&
          x < (ring[j] - ring[i]) * (y - ring[i + 1]) / (ring[j + 1] - ring[i + 1]) + ring[i]) hit = !hit;
    }
  }
  return hit;
}

function recording() {
  const strokes: PaintStroke[] = [];
  const fills: string[] = [];
  let path: Ring[] = [], current: Ring | null = null;
  let state = { width: 1, color: '#000000', alpha: 1, clips: [] as Ring[][] };
  const stack: typeof state[] = [];
  const properties: Record<string, unknown> = {};
  const methods: Record<string, (...args: unknown[]) => void> = {
    save: () => { stack.push({ ...state, clips: state.clips.slice() }); },
    restore: () => { state = stack.pop()!; },
    beginPath: () => { path = []; current = null; },
    moveTo: (x, y) => { current = [Number(x), Number(y)]; path.push(current); },
    lineTo: (x, y) => { current!.push(Number(x), Number(y)); },
    closePath: () => { if (current) current.push(current[0], current[1]); current = null; },
    rect: (x, y, w, h) => {
      const a = Number(x), b = Number(y), c = a + Number(w), d = b + Number(h);
      path.push([a, b, c, b, c, d, a, d]);
      current = null;
    },
    clip: () => { state.clips = [...state.clips, path.map((p) => p.slice())]; },
    stroke: () => { strokes.push({ ...state, clips: state.clips.slice(), path: path.map((p) => p.slice()) }); },
    fillRect: () => { fills.push(String(properties['fillStyle'])); },
  };
  const context = new Proxy(properties, {
    get: (target, key) => key in target ? target[String(key)] : methods[String(key)] ?? (() => undefined),
    set: (target, key, value) => {
      target[String(key)] = value;
      if (key === 'lineWidth') state.width = Number(value);
      if (key === 'strokeStyle') state.color = String(value);
      if (key === 'globalAlpha') state.alpha = Number(value);
      return true;
    },
  }) as unknown as PaperLookContext;
  return { context, strokes, fills };
}

function fixture(theme: MapTheme) {
  const project = createMapProject({ width: 256, height: 192 });
  for (let row = 0; row < project.rows; row++) {
    for (let col = 0; col < project.columns / 2; col++) {
      const i = row * project.columns + col;
      project.terrain[i] = TerrainCode.Land;
      project.biome[i] = BiomeCode.Grass;
    }
  }
  Object.assign(project.settings, { softCoast: true });
  const geometry = buildCoastline(project, theme);
  return { project, geometry, look: buildPaperLook(project, theme, undefined, geometry) };
}

function rgba(color: string): number[] {
  if (/^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(color)) {
    let hex = color.slice(1);
    if (hex.length <= 4) hex = [...hex].map((c) => c + c).join('');
    return [
      parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16),
      hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1,
    ];
  }
  const values = color.match(/[\d.]+/g)?.map(Number);
  if (values && values.length >= 3 && /^rgba?\(/.test(color)) return [...values.slice(0, 3), values[3] ?? 1];
  throw new Error(`B2 recorder does not recognize paint ${color}`);
}

function luminance(color: readonly number[]): number {
  return color[0] * 0.299 + color[1] * 0.587 + color[2] * 0.114;
}

function distance(stroke: PaintStroke, x: number, y: number): number {
  let nearest = Infinity;
  for (const ring of stroke.path) {
    for (let i = 2; i < ring.length; i += 2) {
      nearest = Math.min(nearest, distanceToSegment({ x, y },
        { x: ring[i - 2], y: ring[i - 1] }, { x: ring[i], y: ring[i + 1] }));
    }
  }
  return nearest;
}

function covers(stroke: PaintStroke, x: number, y: number): boolean {
  return stroke.clips.every((clip) => contains(clip, x, y)) && distance(stroke, x, y) <= stroke.width / 2;
}

function sample(strokes: PaintStroke[], base: string, x: number, y: number): number {
  let pixel = rgba(base);
  for (const stroke of strokes) {
    if (!covers(stroke, x, y)) continue;
    const color = rgba(stroke.color), alpha = stroke.alpha * color[3];
    pixel = pixel.slice(0, 3).map((channel, i) => channel * (1 - alpha) + color[i] * alpha);
  }
  return luminance(pixel);
}

function edgeX(geometry: ReturnType<typeof buildCoastline>, y: number): number {
  for (const contour of geometry.contours) {
    const p = contour.points;
    for (let i = 2; i < p.length; i += 2) {
      if (p[i - 1] > y !== p[i + 1] > y) {
        return p[i - 2] + (p[i] - p[i - 2]) * (y - p[i - 1]) / (p[i + 1] - p[i - 1]);
      }
    }
  }
  throw new Error('B2 fixture must have a shore at the sample latitude');
}

const signature = ({ path, width, color, alpha }: PaintStroke) => ({ path, width, color, alpha });

describe('B2 Soft coast shared drawing', () => {
  it('B2 draws local dark inland and light offshore falloffs that strengthen toward the edge in every theme', () => {
    for (const theme of MAP_THEMES) {
      const { project, geometry, look } = fixture(theme);
      const rec = recording();
      drawCoastline(rec.context, geometry, theme, look, () => undefined);
      const bands = rec.strokes.filter((s) => s.width > COASTLINE_WIDTH);
      const y = project.height / 2 + 0.33, x = edgeX(geometry, y);
      const landBands = bands.filter((s) => s.clips.every((c) => contains(c, x - 0.01, y)));
      const waterBands = bands.filter((s) => s.clips.every((c) => contains(c, x + 0.01, y)));
      expect(landBands.length, `${theme}: land shadow`).toBeGreaterThan(0);
      expect(waterBands.length, `${theme}: water glow`).toBeGreaterThan(0);
      const palette = mapThemePalette(theme);
      const ink = rec.strokes.find((s) => s.width === COASTLINE_WIDTH && s.color === palette.ink);
      expect(ink, `${theme}: continuous thin ink`).toBeDefined();
      expect(luminance(rgba(palette.ink))).toBeLessThan(luminance(rgba(palette.biomeColors[BiomeCode.Grass])));
      for (const [side, group, base] of [
        [-1, landBands, palette.biomeColors[BiomeCode.Grass]],
        [1, waterBands, palette.terrainColors[TerrainCode.Water]],
      ] as const) {
        const reach = Math.max(...group.map((s) => s.width / 2));
        expect(reach, 'bands stay local rather than tinting the whole map').toBeLessThan(project.width / 4);
        const near = sample(group, base, x + side * reach * 0.15, y);
        const mid = sample(group, base, x + side * reach * 0.65, y);
        const far = sample(group, base, x + side * reach * 1.25, y);
        expect(far).toBeCloseTo(luminance(rgba(base)), 8);
        if (side < 0) { expect(near).toBeLessThan(mid); expect(mid).toBeLessThan(far); }
        else { expect(near).toBeGreaterThan(mid); expect(mid).toBeGreaterThan(far); }
        expect(group.every((s) => !covers(s, x - side * 0.1, y)), 'bands never cross their area clip').toBe(true);
        expect(group.every((s) => !covers(s, x + side * 0.1, -0.1)), 'bands never escape the map').toBe(true);
      }
    }
  });

  it('B2 replaces paper inland shading while retaining ripples grain and imported area textures', () => {
    for (const theme of ['parchment', 'monochrome'] as const) {
      const { project, geometry, look } = fixture(theme);
      expect(look?.shading.length).toBeGreaterThan(0);
      expect(look?.ripples.some((r) => r.lines.length > 0)).toBe(true);
      if (!look) throw new Error('B2 paper fixture needs a paper look');
      const normal = recording(), noOldShadow = recording();
      drawCoastline(normal.context, geometry, theme, look, () => undefined);
      drawCoastline(noOldShadow.context, geometry, theme, { ...look, shading: [], shadingLines: [] }, () => undefined);
      expect(normal.strokes.length).toBeGreaterThan(0);
      const ripple = recording();
      drawRipples(ripple.context, look);
      expect(ripple.strokes.length).toBeGreaterThan(0);
      const actual = normal.strokes.map(signature);
      for (const stroke of ripple.strokes) expect(actual).toContainEqual(signature(stroke));
      const grain = recording();
      drawCoastline(grain.context, geometry, theme, look);
      expect(grain.fills.length).toBeGreaterThan(0);
      const land = vi.fn(), sea = vi.fn(), grainFill = vi.fn();
      drawCoastline(recording().context, geometry, theme, look, grainFill, { land, sea });
      expect(land).toHaveBeenCalled();
      expect(sea).toHaveBeenCalled();
      const partialGrain = vi.fn();
      drawCoastline(recording().context, geometry, theme, look, partialGrain, { land });
      expect(partialGrain).toHaveBeenCalled();
      Reflect.deleteProperty(project.settings, 'softCoast');
      const off = buildCoastline(project, theme);
      const legacy = recording(), legacyWithoutShadow = recording();
      drawCoastline(legacy.context, off, theme, look, () => undefined);
      drawCoastline(legacyWithoutShadow.context, off, theme, { ...look, shading: [], shadingLines: [] }, () => undefined);
      expect(legacy.strokes).not.toEqual(legacyWithoutShadow.strokes);
      expect(normal.strokes).toEqual(noOldShadow.strokes);
    }
  });

  it('B2 terrain visibility owns the shadow outline and glow independently in all themes', () => {
    for (const theme of MAP_THEMES) {
      const { project, geometry, look } = fixture(theme);
      const y = project.height / 2 + 0.33, x = edgeX(geometry, y);
      for (const visibility of [
        { land: true, water: true }, { land: false, water: true },
        { land: true, water: false }, { land: false, water: false },
      ] satisfies TerrainVisibility[]) {
        const rec = recording();
        drawVisibleCoastline(rec.context, geometry, visibility, theme, look, () => undefined);
        const bands = rec.strokes.filter((s) => s.width > COASTLINE_WIDTH);
        expect(bands.some((s) => covers(s, x - 0.1, y)), `${theme} inland`).toBe(visibility.land);
        expect(bands.some((s) => covers(s, x + 0.1, y)), `${theme} offshore`).toBe(visibility.water);
        expect(rec.strokes.some((s) => s.width === COASTLINE_WIDTH && s.color === mapThemePalette(theme).ink)).toBe(visibility.land);
        if (!visibility.land && !visibility.water) expect(rec.strokes).toEqual([]);
      }
    }
  });
});
