import { TestBed } from '@angular/core/testing';
import { BiomeTextureCanvas } from '../editor/biome-texture-canvas';
import { loadBiomeLooks } from '../editor/biome-texture-drawing';
import { EditorStore } from '../editor/editor-store';
import type { TextureSource } from '../editor/texture-images';
import { buildRandomisedBiomeTile } from './biome-texture-randomisation';
import { BiomeTextureCoverage } from './biome-texture-render';
import type { BiomeTextureTile } from './biome-textures';
import { BIOME_TYPES, BiomeCode, TerrainCode } from './catalog';
import { buildCoastline } from './coastline';
import { drawVisibleCoastline } from './coastline-render';
import { mapToScreen, type Point, type ViewTransform } from './coordinates';
import { createMapProject } from './map-project';
import { parseProjectFile, serializeProject } from './project-file';
import { MAX_TEXTURE_DIMENSION } from './textures';
import { MAP_THEMES } from './themes';

function pixels(
  width: number,
  height: number,
  sample: (x: number, y: number) => readonly number[],
): BiomeTextureTile {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) data.set(sample(x, y), (y * width + x) * 4);
  return { width, height, data };
}

function rgba(tile: BiomeTextureTile, x: number, y: number): number[] {
  const wrap = (n: number, size: number) => ((n % size) + size) % size;
  const i = (wrap(y, tile.height) * tile.width + wrap(x, tile.width)) * 4;
  return Array.from(tile.data.slice(i, i + 4));
}

function differences(
  tile: BiomeTextureTile,
  horizontal: boolean,
  channel: number,
): number[] {
  const length = horizontal ? tile.width : tile.height;
  const cross = horizontal ? tile.height : tile.width;
  return Array.from({ length }, (_, k) => {
    let sum = 0;
    for (let t = 0; t < cross; t++) {
      const a = rgba(tile, horizontal ? k : t, horizontal ? t : k)[channel];
      const b = rgba(tile, horizontal ? k + 1 : t, horizontal ? t : k + 1)[
        channel
      ];
      sum += Math.abs(a - b);
    }
    return sum / cross;
  });
}

function periodicSources(): BiomeTextureTile[] {
  const phase = (p: number, size: number) => (2 * Math.PI * p) / size;
  return [
    pixels(96, 96, (x) => [
      Math.round(128 + 90 * Math.cos(phase(x, 96))),
      80,
      90,
      255,
    ]),
    pixels(96, 96, (_x, y) => [
      Math.round(128 + 90 * Math.cos(phase(y, 96))),
      80,
      90,
      255,
    ]),
    pixels(96, 72, (x, y) => [
      Math.round(128 + 70 * Math.cos(phase(x, 96))),
      Math.round(128 + 45 * Math.sin(phase(y, 72))),
      Math.round(128 + 40 * Math.sin(phase(x, 96) + phase(y, 72))),
      255,
    ]),
  ];
}

function expectJoins(outer: boolean) {
  for (const [fixture, source] of periodicSources().entries()) {
    const tile = buildRandomisedBiomeTile(source, 1);
    for (const horizontal of [true, false]) {
      for (let channel = 0; channel < 3; channel++) {
        const values = Array.from(
          { length: source.width * source.height },
          (_, i) => source.data[i * 4 + channel],
        );
        const range = Math.max(...values) - Math.min(...values);
        const nativeStep = Math.max(
          ...differences(source, horizontal, channel),
        );
        // A phase change may occupy a narrow ramp, not one abrupt full-copy jump.
        const bound = nativeStep + range / 4 + 1;
        const jumps = differences(tile, horizontal, channel);
        const observed = outer
          ? jumps.at(-1)!
          : Math.max(...jumps.slice(0, -1));
        expect(
          observed,
          `fixture ${fixture}, ${horizontal ? 'x' : 'y'}, channel ${channel}, ${outer ? 'wrap' : 'internal'}`,
        ).toBeLessThanOrEqual(bound);
      }
    }
  }
}

function neighborhood(tile: BiomeTextureTile, x: number, y: number): string {
  return [-1, 0, 1]
    .flatMap((dy) => [-1, 0, 1].flatMap((dx) => rgba(tile, x + dx, y + dy)))
    .join(',');
}

describe('CL2 randomised imported pixel joins', () => {
  it('CL2 seamless periodic PNGs have bounded internal transitions independently in both axes', () => {
    expectJoins(false);
  });

  it('CL2 seamless periodic PNGs have bounded outer repeat transitions independently in both axes', () => {
    expectJoins(true);
  });

  it('CL2 native rectangular skinny and maximum textures preserve oriented detail and alpha at joins', () => {
    const fine = (x: number, y: number) => [
      x % 5 < 2 ? 31 : 211,
      y % 7 < 3 ? 47 : 193,
      91,
      255,
    ];
    for (const [width, height] of [
      [73, 59],
      [1, 173],
      [173, 1],
      [1, 1],
      [MAX_TEXTURE_DIMENSION, MAX_TEXTURE_DIMENSION],
    ]) {
      const source = pixels(width, height, fine);
      const before = source.data.slice();
      const tile = buildRandomisedBiomeTile(source, 1858);
      expect(tile.data.length).toBe(tile.width * tile.height * 4);
      const native = new Set<string>();
      // The fixture is periodic; include the source edges as well as a complete interior period.
      for (const y of new Set([
        0,
        height - 1,
        ...Array.from({ length: Math.min(height, 16) }, (_, i) => i),
      ]))
        for (const x of new Set([
          0,
          width - 1,
          ...Array.from({ length: Math.min(width, 12) }, (_, i) => i),
        ]))
          native.add(neighborhood(source, x, y));
      for (let row = 0; row < 3; row++) {
        for (let col = 0; col < 3; col++) {
          let matches = 0,
            samples = 0;
          const dx = Math.max(1, Math.floor(tile.width / 39));
          const dy = Math.max(1, Math.floor(tile.height / 39));
          for (
            let y = Math.floor((row * tile.height) / 3);
            y < ((row + 1) * tile.height) / 3;
            y += dy
          )
            for (
              let x = Math.floor((col * tile.width) / 3);
              x < ((col + 1) * tile.width) / 3;
              x += dx
            ) {
              matches += Number(native.has(neighborhood(tile, x, y)));
              samples++;
            }
          expect(samples).toBeGreaterThan(0);
          expect(
            matches / samples,
            `${width}x${height} native detail in region ${col},${row}`,
          ).toBeGreaterThan(0.55);
        }
      }
      expect(source.data).toEqual(before);
    }
    const source = pixels(89, 61, (x, y) =>
      x < 30 && y < 25 ? [255, 0, 255, 0] : [43, 121, 67, 173],
    );
    const tile = buildRandomisedBiomeTile(source, 1858);
    let transparent = 0,
      fractional = 0,
      contaminated = 0;
    for (let i = 0; i < tile.data.length; i += 4) {
      const alpha = tile.data[i + 3];
      transparent += Number(alpha === 0);
      fractional += Number(alpha > 0 && alpha < 173);
      if (
        alpha > 0 &&
        rgba(tile, (i / 4) % tile.width, Math.floor(i / 4 / tile.width))
          .slice(0, 3)
          .join(',') !== '43,121,67'
      )
        contaminated++;
    }
    expect(transparent).toBeGreaterThan(0);
    expect(
      fractional,
      'the fixture actually exercises blended transparency',
    ).toBeGreaterThan(0);
    expect(
      contaminated,
      'hidden magenta must not tint any visible seam pixel',
    ).toBe(0);
  });
});

class RecordedImageData implements ImageData {
  readonly colorSpace = 'srgb' as const;
  readonly height: number;
  constructor(
    readonly data: Uint8ClampedArray<ArrayBuffer>,
    readonly width: number,
    height?: number,
  ) {
    this.height = height ?? data.length / (width * 4);
  }
}

const png = {
  name: 'Periodic PNG',
  data: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==',
};

function texturedProject() {
  const project = createMapProject({ width: 1024, height: 1024 });
  project.terrain.fill(TerrainCode.Land);
  project.biome.fill(BiomeCode.Grass);
  project.settings.biomeTextures = true;
  project.settings.biomeLooks = {
    ...Object.fromEntries(
      BIOME_TYPES.filter(({ code }) => code !== BiomeCode.None).map(
        ({ code }) => [code, { mode: 'manual' as const, color: '#789456' }],
      ),
    ),
    [BiomeCode.Grass]: { mode: 'png', png, randomiseTexture: true },
  };
  return project;
}

function contains(ring: readonly Point[], q: Point): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i],
      b = ring[j];
    if (
      a.y > q.y !== b.y > q.y &&
      q.x < ((b.x - a.x) * (q.y - a.y)) / (b.y - a.y) + a.x
    )
      inside = !inside;
  }
  return inside;
}

// Probe actual coverage fills at one screen pixel, without simulating browser filtering.
function paintedPatternAt(
  project: ReturnType<typeof texturedProject>,
  tiles: ReadonlyMap<BiomeCode, HTMLCanvasElement>,
  buffers: ReadonlyMap<HTMLCanvasElement, BiomeTextureTile>,
  view: ViewTransform,
  point: Point,
): number[] | null {
  const screen = mapToScreen(view, point);
  type PixelPattern = { tile: BiomeTextureTile; scale: number };
  let pattern: PixelPattern | null = null;
  let rings: Point[][] = [];
  let sample: number[] | null = null;
  const saved: (PixelPattern | null)[] = [];
  const context = {
    createPattern(image: HTMLCanvasElement) {
      const tile = buffers.get(image);
      if (!tile) throw new Error('CL2 pattern source has no recorded pixels');
      const value = {
        tile,
        scale: 1,
        setTransform(matrix: { a: number }) {
          this.scale = matrix.a;
        },
      };
      return value;
    },
    save: () => saved.push(pattern),
    restore: () => {
      pattern = saved.pop() ?? null;
    },
    beginPath: () => {
      rings = [];
    },
    moveTo: (x: number, y: number) => rings.push([{ x, y }]),
    lineTo: (x: number, y: number) => rings.at(-1)!.push({ x, y }),
    closePath() {},
    rect: (x: number, y: number, w: number, h: number) =>
      rings.push([
        { x, y },
        { x: x + w, y },
        { x: x + w, y: y + h },
        { x, y: y + h },
      ]),
    clip() {},
    set fillStyle(value: typeof pattern) {
      pattern = value;
    },
    fill() {
      const local = {
        x: (screen.x - view.x) / view.scale,
        y: (screen.y - view.y) / view.scale,
      };
      if (pattern && rings.some((ring) => contains(ring, local)))
        sample = rgba(
          pattern.tile,
          Math.floor(local.x / pattern.scale),
          Math.floor(local.y / pattern.scale),
        );
    },
  };
  const ctx = context as unknown as CanvasRenderingContext2D;
  new BiomeTextureCoverage(project)
    .paint(ctx, tiles, buildCoastline(project))
    .draw(ctx);
  return sample;
}

describe('CL2 prepared PNG persistence and failures', () => {
  let buffers: Map<HTMLCanvasElement, BiomeTextureTile>;
  let source: TextureSource;
  beforeEach(() => {
    buffers = new Map();
    vi.stubGlobal('ImageData', RecordedImageData);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      function (this: HTMLCanvasElement) {
        const canvas = this;
        const context = {
          canvas,
          globalAlpha: 1,
          createImageData: (width: number, height: number) =>
            new RecordedImageData(
              new Uint8ClampedArray(width * height * 4),
              width,
              height,
            ),
          drawImage(image: HTMLCanvasElement) {
            const tile = buffers.get(image);
            if (!tile) throw new Error('CL2 decoded image was not registered');
            buffers.set(canvas, { ...tile, data: tile.data.slice() });
          },
          putImageData(image: ImageData, x: number, y: number) {
            const old = buffers.get(canvas);
            const target =
              old?.width === canvas.width && old?.height === canvas.height
                ? old.data.slice()
                : new Uint8ClampedArray(canvas.width * canvas.height * 4);
            for (let row = 0; row < image.height; row++)
              for (let col = 0; col < image.width; col++) {
                if (
                  x + col < 0 ||
                  y + row < 0 ||
                  x + col >= canvas.width ||
                  y + row >= canvas.height
                )
                  continue;
                target.set(
                  image.data.slice(
                    (row * image.width + col) * 4,
                    (row * image.width + col + 1) * 4,
                  ),
                  ((y + row) * canvas.width + x + col) * 4,
                );
              }
            buffers.set(canvas, {
              width: canvas.width,
              height: canvas.height,
              data: target,
            });
          },
          getImageData(x: number, y: number, width: number, height: number) {
            const tile = buffers.get(canvas);
            if (!tile) throw new Error('CL2 canvas pixels were not written');
            return new RecordedImageData(
              pixels(width, height, (col, row) =>
                rgba(tile, col + x, row + y),
              ).data.slice(),
              width,
              height,
            );
          },
        };
        return context as unknown as CanvasRenderingContext2D;
      },
    );
    const tile = periodicSources()[0];
    const image = document.createElement('canvas');
    image.width = tile.width;
    image.height = tile.height;
    buffers.set(image, tile);
    source = {
      load: async () => ({ image, width: image.width, height: image.height }),
    };
  });
  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('CL2 reopened PNG looks prepare identical native pixels across redraw and view changes with randomisation off unchanged', async () => {
    const project = texturedProject();
    const saved = serializeProject(project);
    const parsed = parseProjectFile(saved);
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.project.settings.biomeLooks).toEqual(
      project.settings.biomeLooks,
    );
    const store = TestBed.runInInjectionContext(() => new EditorStore());
    store.loadProject(parsed.project);
    store.setViewportSize(512, 512);
    store.resetView();
    for (const theme of MAP_THEMES) {
      const first = (await loadBiomeLooks(project, theme, source)).tiles.get(
        BiomeCode.Grass,
      )!;
      const expected = buffers.get(first)!;
      expect(expected.data.length).toBe(expected.width * expected.height * 4);
      for (const changeView of [
        () => {},
        () => store.panBy(37, -19),
        () => store.zoomAt({ x: 200, y: 200 }, 2),
      ]) {
        changeView();
        const again = (
          await loadBiomeLooks(store.project, theme, source)
        ).tiles.get(BiomeCode.Grass)!;
        expect(buffers.get(again)).toEqual(expected);
        for (const point of [
          { x: 120.5, y: 180.5 },
          { x: 300.5, y: 400.5 },
        ]) {
          const painted = paintedPatternAt(
            store.project,
            new Map([[BiomeCode.Grass, again]]),
            buffers,
            store.view(),
            point,
          );
          expect(
            painted,
            'map-coordinate probe lies inside painted biome coverage',
          ).not.toBeNull();
          expect(painted).toEqual(
            rgba(expected, Math.floor(point.x), Math.floor(point.y)),
          );
        }
      }
    }
    project.settings.biomeLooks = {
      ...project.settings.biomeLooks,
      [BiomeCode.Grass]: { mode: 'png', png },
    };
    const unchanged = (
      await loadBiomeLooks(project, 'coloured', source)
    ).tiles.get(BiomeCode.Grass)!;
    expect(buffers.get(unchanged)).toEqual(periodicSources()[0]);
    expect(serializeProject(parsed.project)).toBe(saved);
  });

  it('CL2 invalid saved texture data and texture preparation failures remain explicit without document edits', async () => {
    const project = texturedProject();
    const saved = serializeProject(project);
    const file = JSON.parse(saved);
    file.settings.biomeLooks[BiomeCode.Grass].randomiseTexture = 'yes';
    const parsed = parseProjectFile(JSON.stringify(file));
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.error).toContain('randomiseTexture');
    const failed: TextureSource = {
      load: async () => {
        throw new Error('decode failed');
      },
    };
    await expect(loadBiomeLooks(project, 'coloured', failed)).rejects.toThrow(
      'decode failed',
    );
    const store = TestBed.runInInjectionContext(() => new EditorStore());
    store.loadProject(project);
    const live = new BiomeTextureCanvas(
      store,
      () => true,
      () => {},
      drawVisibleCoastline,
      failed,
    );
    live.sync();
    await vi.waitFor(() =>
      expect(store.canvasMessage()).toContain('could not be prepared'),
    );
    expect(serializeProject(store.project)).toBe(saved);
    expect(store.canUndo()).toBe(false);
  });
});
