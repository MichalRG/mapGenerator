import { TestBed } from '@angular/core/testing';
import { BiomeCode, TerrainCode } from '../map/catalog';
import { buildCoastline } from '../map/coastline';
import { drawPaths, type PathContext } from '../map/path-render';
import type { PlacedPath } from '../map/paths';
import { createMapProject, type MapProject } from '../map/map-project';
import { buildPaperLook } from '../map/paper-look';
import type { MapTheme } from '../map/themes';
import { buildMapLayers, PngEncoder } from './png-export';

// P1 DEBT D3b, AC4 and AC5: above the cap every export draws the raster only. buildMapLayers is the
// one builder behind Export PNG, tiled export and SVG export. The 2052 x 2048 checkerboard (513 x 512
// cells, 262656 coastal cells) is just above the real cap; the cap itself is checked in coastline-cap.spec.ts.

const SLOW = 120000;
const THEMES: readonly MapTheme[] = ['coloured', 'parchment', 'monochrome'];

type LoggedCall = [string, ...unknown[]];

function checkerboard(width: number, height: number): MapProject {
  const p = createMapProject({ width, height });
  for (let row = 0; row < p.rows; row++) {
    for (let col = 0; col < p.columns; col++) {
      if ((col + row) % 2 === 0) {
        p.terrain[row * p.columns + col] = TerrainCode.Land;
        p.biome[row * p.columns + col] = BiomeCode.Grass;
      }
    }
  }
  return p;
}

function smallIsland(): MapProject {
  const p = createMapProject({ width: 64, height: 48 });
  for (let row = 2; row <= 8; row++) for (let col = 2; col <= 9; col++) p.terrain[row * p.columns + col] = TerrainCode.Land;
  return p;
}

function canon(value: unknown): string {
  return JSON.stringify(value, (_key: string, v: unknown) => (ArrayBuffer.isView(v) ? Array.from(v as unknown as number[]) : v));
}

describe('buildMapLayers above the cap', () => {
  for (const theme of THEMES) {
    it(`returns empty geometry of the map size and no look in ${theme}`, () => {
      const project = checkerboard(2052, 2048);
      const layers = buildMapLayers(project, theme);
      expect(layers.look).toBeNull();
      expect(layers.geometry.width).toBe(2052);
      expect(layers.geometry.height).toBe(2048);
      expect(layers.geometry.contours).toHaveLength(0);
      expect(layers.geometry.fillRings).toHaveLength(0);
      expect(layers.geometry.fringe).toHaveLength(0);
    }, SLOW);
  }
});

describe('buildMapLayers under the cap', () => {
  for (const theme of THEMES) {
    it(`returns what buildCoastline and buildPaperLook return in ${theme}`, () => {
      const project = smallIsland();
      const layers = buildMapLayers(project, theme);
      expect(layers.geometry.fringe.length).toBeGreaterThan(0);
      expect(canon(layers.geometry)).toBe(canon(buildCoastline(project, theme)));
      expect(canon(layers.look)).toBe(canon(buildPaperLook(project, theme)));
    });
  }
});

describe('PngEncoder above the cap', () => {
  const PATHS: PlacedPath[] = [{ kind: 'road', width: 3, points: [{ x: 50, y: 400 }, { x: 900, y: 500 }] }];
  let log: LoggedCall[];

  function install(): void {
    log = [];
    const context = new Proxy({} as Record<string, unknown>, {
      get(_t, key): unknown {
        const name = String(key);
        if (name === 'createImageData') {
          return (w: number, h: number): unknown => {
            log.push(['createImageData', w, h]);
            return { data: new Uint8ClampedArray(w * h * 4), width: w, height: h };
          };
        }
        return (...args: unknown[]): void => {
          log.push([name, ...args]);
        };
      },
      set(_t, key, value): boolean {
        log.push([`set:${String(key)}`, value]);
        return true;
      },
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      (() => context) as unknown as HTMLCanvasElement['getContext'],
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback) => {
      log.push(['toBlob']);
      callback(new Blob(['png'], { type: 'image/png' }));
    });
  }

  /** The calls after the raster was put and before the image was encoded. */
  function drawn(): LoggedCall[] {
    const put = log.findIndex((c: LoggedCall) => c[0] === 'putImageData');
    const blob = log.findIndex((c: LoggedCall) => c[0] === 'toBlob');
    expect(put).toBeGreaterThanOrEqual(0);
    expect(blob).toBeGreaterThan(put);
    return log.slice(put + 1, blob);
  }

  beforeEach(() => {
    install();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('draws nothing of the coastline after the raster in Coloured', async () => {
    await TestBed.inject(PngEncoder).encode(checkerboard(2052, 2048));
    expect(drawn()).toEqual([]);
  }, SLOW);

  it('draws no coastline, shading, ripple or grain after the raster in Parchment', async () => {
    const project = checkerboard(2052, 2048);
    project.settings.theme = 'parchment';
    await TestBed.inject(PngEncoder).encode(project);
    expect(drawn()).toEqual([]);
  }, SLOW);

  it('still draws the paths after the raster, and nothing else', async () => {
    const project = checkerboard(2052, 2048);
    project.paths.push(...PATHS);
    await TestBed.inject(PngEncoder).encode(project);
    const expected: LoggedCall[] = [];
    const recorder = new Proxy({} as Record<string, unknown>, {
      get: (_t, key): unknown => (...args: unknown[]): void => {
        expected.push([String(key), ...args]);
      },
      set(_t, key, value): boolean {
        expected.push([`set:${String(key)}`, value]);
        return true;
      },
    });
    drawPaths(recorder as unknown as PathContext, PATHS);
    expect(expected.length).toBeGreaterThan(0);
    expect(drawn()).toEqual(expected);
  }, SLOW);
});
