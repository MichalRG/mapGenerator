import type { Point, ViewTransform } from './coordinates';
import type { DetailArea, DetailScale } from './detail-provenance';
import { MAX_MAP_DIMENSION } from './map-project';
import { buildPlacedRegionOutline } from './region-geometry';
import type { PlacedRegion } from './regions';
import { isNoteName } from './place-notes';

export interface DetailOptions {
  area: DetailArea;
  scale: DetailScale;
  name: string;
  addCoastlineDetail: boolean;
  seed?: number;
}

export function visibleDetailArea(view: ViewTransform, viewport: { width: number; height: number },
  world: { width: number; height: number }): DetailArea | null {
  if (!Number.isFinite(view.scale) || view.scale <= 0) return null;
  return boundedArea(-view.x / view.scale, -view.y / view.scale,
    (viewport.width - view.x) / view.scale, (viewport.height - view.y) / view.scale, world);
}

export function fitDetailArea(region: PlacedRegion, world: { width: number; height: number }): DetailArea | null {
  const outline = buildPlacedRegionOutline(region);
  if (outline.rings) return boundedArea(outline.bounds.left, outline.bounds.top, outline.bounds.right, outline.bounds.bottom, world);
  const points: Point[] = [];
  for (const s of outline.segments) {
    points.push(s.from, s.to);
    for (const axis of ['x', 'y'] as const) {
      const a = -s.from[axis] + 3 * s.c1[axis] - 3 * s.c2[axis] + s.to[axis];
      const b = 2 * (s.from[axis] - 2 * s.c1[axis] + s.c2[axis]);
      const c = s.c1[axis] - s.from[axis];
      const d = b * b - 4 * a * c;
      const roots = Math.abs(a) < 1e-12 ? (Math.abs(b) < 1e-12 ? [] : [-c / b]) :
        d < 0 ? [] : [(-b + Math.sqrt(d)) / (2 * a), (-b - Math.sqrt(d)) / (2 * a)];
      for (const t of roots) if (t > 0 && t < 1) {
        const u = 1 - t;
        points.push({ x: u ** 3 * s.from.x + 3 * u * u * t * s.c1.x + 3 * u * t * t * s.c2.x + t ** 3 * s.to.x,
          y: u ** 3 * s.from.y + 3 * u * u * t * s.c1.y + 3 * u * t * t * s.c2.y + t ** 3 * s.to.y });
      }
    }
  }
  return boundedArea(Math.min(...points.map((p) => p.x)), Math.min(...points.map((p) => p.y)),
    Math.max(...points.map((p) => p.x)), Math.max(...points.map((p) => p.y)), world);
}

export function validateDetailOptions(input: unknown, world: { width: number; height: number }):
  { ok: true; options: DetailOptions } | { ok: false; reason: string } {
  const fail = (field: string, rule: string) => ({ ok: false as const, reason: `${field} must be ${rule}` });
  if (!input || typeof input !== 'object') return fail('area', 'a bounded rectangle');
  const value = input as Partial<DetailOptions>;
  const area = value.area;
  if (!area || typeof area !== 'object') return fail('area', 'a bounded rectangle');
  for (const field of ['x', 'y', 'width', 'height'] as const) {
    if (!Number.isInteger(area[field]) || area[field] < (field === 'x' || field === 'y' ? 0 : 64)) {
      return fail(field, field === 'x' || field === 'y' ? 'a nonnegative whole map unit' : 'at least 64 whole map units');
    }
  }
  if (area.x + area.width > world.width) return fail('x', 'inside the world with the selected width');
  if (area.y + area.height > world.height) return fail('y', 'inside the world with the selected height');
  if (value.scale !== 2 && value.scale !== 4) return fail('scale', '2 or 4');
  for (const field of ['width', 'height'] as const) {
    if (area[field] * value.scale > MAX_MAP_DIMENSION) return fail(field, `at most ${MAX_MAP_DIMENSION} map units after scaling`);
  }
  if (typeof value.name !== 'string' || !value.name.trim() || !isNoteName(value.name)) return fail('name', 'a nonblank single line of at most 200 characters');
  if (typeof value.addCoastlineDetail !== 'boolean') return fail('addCoastlineDetail', 'a boolean');
  if (value.addCoastlineDetail && (!Number.isInteger(value.seed) || value.seed! < 0 || value.seed! > 4294967295)) return fail('seed', 'an unsigned 32-bit integer');
  return { ok: true, options: { area: { ...area }, scale: value.scale, name: value.name,
    addCoastlineDetail: value.addCoastlineDetail, ...(value.addCoastlineDetail ? { seed: value.seed } : {}) } };
}

export function detailName(title: string): string {
  const suffix = ' – detail';
  const clean = title.replace(/[\u0000-\u001f\u007f]/g, ' ').trim() || 'Untitled map';
  return clean.slice(0, 200 - suffix.length) + suffix;
}

function boundedArea(left: number, top: number, right: number, bottom: number,
  world: { width: number; height: number }): DetailArea | null {
  left = Math.max(0, left); top = Math.max(0, top);
  right = Math.min(world.width, right); bottom = Math.min(world.height, bottom);
  if (![left, top, right, bottom].every(Number.isFinite) || right <= left || bottom <= top) return null;
  const x = Math.floor(left), y = Math.floor(top);
  return { x, y, width: Math.ceil(right) - x, height: Math.ceil(bottom) - y };
}
