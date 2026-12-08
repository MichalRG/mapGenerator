import { createMapProject, type MapProject } from './map-project';
import { TerrainCode, BiomeCode } from './catalog';
import { buildCoastline } from './coastline';
import { drawVisibleCoastline } from './coastline-render';
import { drawCracks } from './cracks-render';
import { MAP_THEMES, type MapTheme } from './themes';

function trace(p: MapProject, theme: MapTheme, land = true): string[] {
  const log: string[] = [], target: Record<string, unknown> = {};
  const ctx = new Proxy(target, {
    get(t, key: string) { return key in t ? t[key] : (...a: unknown[]) => { log.push(`${key}(${a})`); return { addColorStop() {}, setTransform() {} }; }; },
    set(t, key: string, v) { t[key] = v; log.push(`${key}=${v}`); return true; },
  }) as unknown as CanvasRenderingContext2D;
  drawVisibleCoastline(ctx, buildCoastline(p, theme), { land, water: true }, theme);
  return log;
}
it('cracks draw deterministically on all-Land maps in every theme and disappear with Land visibility', () => {
  const p = createMapProject({ width: 128, height: 128 });
  p.terrain.fill(TerrainCode.Land); p.biome.fill(BiomeCode.Grass);
  const painted = Object.assign({ ...p }, { cracks: new Uint8Array(p.terrain.length).fill(1) });
  for (const theme of MAP_THEMES) {
    const bare = trace(p, theme), first = trace(painted, theme);
    expect(first, `${theme}: visible fissures`).not.toEqual(bare);
    expect(first).toEqual(trace(painted, theme));
    expect(trace(painted, theme, false)).toEqual(trace(p, theme, false));
    const strokes = first.filter(v => v.startsWith('stroke('));
    expect(strokes.length).toBeGreaterThan(0);
  }
});

it('draws a single-cell dab and clips the larger fissures to painted Land', () => {
  const project = createMapProject({ width: 128, height: 128 });
  project.terrain.fill(TerrainCode.Land);
  project.cracks = new Uint8Array(project.terrain.length);
  const dab = 4 * project.columns + 3;
  project.cracks[dab] = 1;
  project.cracks[dab + 1] = 1;
  project.terrain[dab + 1] = TerrainCode.Water;

  const geometry = buildCoastline(project);
  const rectangles: number[][] = [];
  const stroke = vi.fn();
  const ctx = new Proxy({}, {
    get(_target, key) {
      if (key === 'rect') return (...rect: number[]) => rectangles.push(rect);
      if (key === 'stroke') return stroke;
      return () => {};
    },
  }) as CanvasRenderingContext2D;
  drawCracks(ctx, geometry, 'coloured');

  expect(rectangles.at(-1)).toEqual([12, 16, 4, 4]);
  expect(stroke).toHaveBeenCalled();
});
