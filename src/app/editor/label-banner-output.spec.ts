import { EXPORT_TILE_SIZES } from '../map/export-tile-choices';
import { drawLabels, type LabelContext } from '../map/label-render';
import { type LabelMetricsResolver } from '../map/label-geometry';
import { labelColorEntry, type PlacedLabel } from '../map/labels';
import { setProjectLayerHidden } from '../map/layers';
import { createMapProject, type MapProject } from '../map/map-project';
import { SvgRecordingContext } from '../map/svg-recording-context';
import {
  MAP_THEMES,
  mapThemePalette,
  projectTheme,
  setProjectTheme,
  type MapTheme,
} from '../map/themes';
import { labelFontMetrics } from './label-fonts';
import { PngEncoder, snapshotProject } from './png-export';
import { SvgEncoder } from './svg-encoder';
import { TileEncoder } from './tile-encoder';

type Op = [string, ...unknown[]];
interface Paint {
  kind: string;
  path: Op[];
  fill: unknown;
  stroke: unknown;
  width: unknown;
  text?: unknown[];
}
type BackgroundLabel = PlacedLabel & { background?: string };
const DRAW_METHODS = [
  'save',
  'restore',
  'beginPath',
  'moveTo',
  'lineTo',
  'quadraticCurveTo',
  'bezierCurveTo',
  'closePath',
  'rect',
  'arc',
  'fill',
  'stroke',
  'fillText',
  'strokeText',
  'translate',
  'scale',
  'rotate',
];

function project(): MapProject {
  const map = createMapProject({
    width: EXPORT_TILE_SIZES[0] + 256,
    height: 128,
  });
  const labels: BackgroundLabel[] = [
    {
      text: 'Border',
      x: EXPORT_TILE_SIZES[0],
      y: 64,
      size: 24,
      font: 'serif',
      bold: false,
      italic: false,
      color: 'red',
      halo: true,
      letterSpacing: 0,
      background: 'ribbon',
    },
    {
      text: 'Scroll',
      x: 200,
      y: 64,
      size: 24,
      font: 'sans',
      bold: false,
      italic: false,
      color: 'ink',
      halo: false,
      letterSpacing: 0,
      background: 'scroll',
    },
    {
      text: 'Plaque',
      x: 400,
      y: 64,
      size: 24,
      font: 'serif',
      bold: false,
      italic: false,
      color: 'ink',
      halo: true,
      letterSpacing: 0,
      background: 'plaque',
    },
  ];
  map.labels.push(...labels);
  return map;
}

class Recording {
  readonly paints: Paint[] = [];
  readonly transforms: Op[] = [];
  private path: Op[] = [];
  private state: Record<string, unknown> = {
    font: '10px serif',
    letterSpacing: '0px',
  };
  private stack: Record<string, unknown>[] = [];

  call(name: string, args: unknown[]): void {
    if (name === 'save') this.stack.push({ ...this.state });
    if (name === 'restore') this.state = this.stack.pop() ?? {};
    if (name === 'beginPath') this.path = [];
    if (
      [
        'moveTo',
        'lineTo',
        'quadraticCurveTo',
        'bezierCurveTo',
        'closePath',
        'rect',
        'arc',
      ].includes(name)
    )
      this.path.push([
        name,
        ...args.map((value) => (typeof value === 'number' ? value + 0 : value)),
      ]);
    if (['translate', 'scale', 'rotate'].includes(name))
      this.transforms.push([
        name,
        ...args.map((value) => (typeof value === 'number' ? value + 0 : value)),
      ]);
    if (['fill', 'stroke', 'fillText', 'strokeText'].includes(name)) {
      this.paints.push({
        kind: name,
        path: name.endsWith('Text') ? [] : this.path.slice(),
        fill: name.startsWith('fill') ? this.state['fillStyle'] : undefined,
        stroke: name.startsWith('stroke')
          ? this.state['strokeStyle']
          : undefined,
        width: name.startsWith('stroke') ? this.state['lineWidth'] : undefined,
        ...(name.endsWith('Text')
          ? {
              text: [
                ...args,
                this.state['font'],
                this.state['textBaseline'],
                this.state['letterSpacing'],
              ],
            }
          : {}),
      });
    }
  }
  set(name: string, value: unknown): void {
    this.state[name] = value;
  }
  context(): CanvasRenderingContext2D {
    return new Proxy(
      {},
      {
        get: (_target, key) => {
          const name = String(key);
          if (name in this.state) return this.state[name];
          if (name === 'measureText')
            return (text: string) => {
              const width =
                text.length * 12 +
                text.length *
                  parseFloat(String(this.state['letterSpacing'] ?? 0));
              return {
                width,
                actualBoundingBoxLeft: width / 2 + 3,
                actualBoundingBoxRight: width / 2 + 1,
                actualBoundingBoxAscent: 15,
                actualBoundingBoxDescent: 6,
                alphabeticBaseline: -5,
              };
            };
          if (name === 'createImageData' || name === 'getImageData')
            return (...args: number[]) => {
              const [width, height] = args.slice(-2);
              return {
                width,
                height,
                data: new Uint8ClampedArray(width * height * 4),
              };
            };
          if (name === 'getLineDash') return () => [];
          return (...args: unknown[]) => this.call(name, args);
        },
        set: (_target, key, value) => {
          this.set(String(key), value);
          return true;
        },
      },
    ) as CanvasRenderingContext2D;
  }
}

function art(record: Recording): Paint[] {
  return record.paints.filter(
    (paint) =>
      paint.path.length > 0 ||
      paint.text?.[0] === 'Border' ||
      paint.text?.[0] === 'Scroll' ||
      paint.text?.[0] === 'Plaque',
  );
}
function readBlob(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Cannot read exported SVG'));
    reader.readAsText(blob);
  });
}

describe('K1 public banner export boundaries', () => {
  let encoded: Recording[];
  let contexts: WeakMap<HTMLCanvasElement, Recording>;
  let svg: Recording | undefined;

  beforeEach(() => {
    encoded = [];
    contexts = new WeakMap();
    svg = undefined;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      function (this: HTMLCanvasElement) {
        let record = contexts.get(this);
        if (!record) {
          record = new Recording();
          contexts.set(this, record);
        }
        return record.context();
      },
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(
      function (this: HTMLCanvasElement, callback) {
        const record = contexts.get(this);
        if (!record) throw new Error('Output canvas has no recording');
        encoded.push(record);
        callback(new Blob(['PNG fixture'], { type: 'image/png' }));
      },
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(
      'data:image/png;base64,AAAA',
    );
    const embedded = SvgRecordingContext.prototype.drawEmbeddedImage;
    vi.spyOn(
      SvgRecordingContext.prototype,
      'drawEmbeddedImage',
    ).mockImplementation(function (this: SvgRecordingContext, ...args) {
      embedded.apply(this, args);
      const record = new Recording();
      svg = record;
      let depth = 0;
      for (const name of DRAW_METHODS) {
        const original = Reflect.get(this, name) as (
          ...values: unknown[]
        ) => unknown;
        Object.defineProperty(this, name, {
          configurable: true,
          value: (...values: unknown[]) => {
            if (depth === 0) record.call(name, values);
            depth++;
            try {
              return original.apply(this, values);
            } finally {
              depth--;
            }
          },
        });
      }
      for (const name of [
        'fillStyle',
        'strokeStyle',
        'lineWidth',
        'font',
        'textAlign',
        'textBaseline',
        'letterSpacing',
      ]) {
        const descriptor = Object.getOwnPropertyDescriptor(
          SvgRecordingContext.prototype,
          name,
        )!;
        Object.defineProperty(this, name, {
          configurable: true,
          get: () => descriptor.get!.call(this),
          set: (value: unknown) => {
            record.set(name, value);
            descriptor.set!.call(this, value);
          },
        });
      }
    });
  });
  afterEach(() => vi.restoreAllMocks());

  it('K1 PNG both seam tiles and SVG preserve shared map-space banner art paint and text alignment', async () => {
    const map = project();
    for (const theme of MAP_THEMES) {
      setProjectTheme(map, theme);
      const draw: (
        context: LabelContext,
        entries: readonly PlacedLabel[],
        resolve?: LabelMetricsResolver,
        theme?: MapTheme,
      ) => void = drawLabels;
      await new PngEncoder().encode(map);
      const png = encoded.at(-1)!;
      const expected = new Recording();
      draw(expected.context(), map.labels, labelFontMetrics, projectTheme(map));
      const paths = art(expected).filter((paint) => paint.path.length);
      expect(
        paths.length,
        `${theme}: banners are actually painted`,
      ).toBeGreaterThan(0);
      expect(art(png)).toEqual(art(expected));
      const tiles = await new TileEncoder().prepareSnapshot(
        snapshotProject(map),
        undefined,
        undefined,
        {
          format: 'png',
          scale: 1,
          tileSize: EXPORT_TILE_SIZES[0],
        },
      );
      try {
        expect(tiles.grid.tiles.length).toBeGreaterThan(1);
        for (const tile of tiles.grid.tiles) {
          await tiles.encodeTile(tile);
          const record = encoded.at(-1)!;
          expect(record.transforms).toContainEqual([
            'translate',
            -tile.x + 0,
            -tile.y + 0,
          ]);
          expect(art(record)).toEqual(art(png));
        }
      } finally {
        tiles.release();
      }
      const blob = await new SvgEncoder().encode(map);
      expect(svg).toBeDefined();
      expect(art(svg!)).toEqual(art(png));
      const doc = new DOMParser().parseFromString(
        await readBlob(blob),
        'image/svg+xml',
      );
      expect(doc.querySelector('parsererror')).toBeNull();
      expect(doc.querySelectorAll('path').length).toBeGreaterThan(0);
      expect(
        Array.from(doc.querySelectorAll('text'))
          .map((node) => node.textContent)
          .join(''),
      ).toBe(map.labels.map((entry) => entry.text).join(''));
      expect(
        doc.querySelectorAll('text[stroke]:not([stroke="none"])'),
      ).toHaveLength(0);
      expect(
        Array.from(doc.querySelectorAll('image')).every(
          (node) => !node.getAttribute('href')?.startsWith('data:image/svg'),
        ),
      ).toBe(true);
      expect(
        Array.from(doc.querySelectorAll('[stroke]')).some(
          (node) => node.getAttribute('stroke') === '#ffd34d',
        ),
      ).toBe(false);
    }
  });

  it('K1 theme changes recolour only banner paint and Monochrome uses grey fills and theme ink', async () => {
    const map = project();
    const choices = map.labels.map((entry) => ({ ...entry }));
    const fills: unknown[][] = [];
    for (const theme of ['coloured', 'parchment', 'monochrome'] as const) {
      setProjectTheme(map, theme);
      await new PngEncoder().encode(map);
      const record = encoded.at(-1)!;
      const artwork = art(record).filter((paint) => paint.path.length);
      expect(artwork.length).toBeGreaterThan(0);
      const borders = artwork.filter((paint) => paint.kind === 'stroke');
      expect(borders.length).toBeGreaterThan(0);
      expect(
        borders.every((paint) => paint.stroke === mapThemePalette(theme).ink),
      ).toBe(true);
      const text = record.paints.filter((paint) => paint.kind === 'fillText');
      expect(text.map((paint) => paint.fill)).toEqual(
        map.labels.map((entry) => labelColorEntry(entry.color)!.fill),
      );
      expect(
        record.paints.filter((paint) => paint.kind === 'strokeText'),
      ).toEqual([]);
      const colors = artwork
        .filter((paint) => paint.kind === 'fill')
        .map((paint) => paint.fill);
      expect(colors.length).toBeGreaterThan(0);
      if (theme === 'monochrome') {
        for (const color of colors) {
          const context = document.createElement('span').style;
          context.color = String(color);
          const rgb = context.color.match(/\d+/g)?.map(Number);
          expect(rgb, `valid banner fill ${String(color)}`).toBeDefined();
          expect(rgb![0]).toBe(rgb![1]);
          expect(rgb![1]).toBe(rgb![2]);
        }
      }
      fills.push(colors);
      expect(map.labels).toEqual(choices);
    }
    expect(fills[2]).not.toEqual(fills[0]);
    const legacy = { ...map.labels[0] } as BackgroundLabel;
    delete legacy.background;
    map.labels.splice(0, map.labels.length, legacy);
    await new PngEncoder().encode(map);
    const strokes = encoded
      .at(-1)!
      .paints.filter((paint) => paint.kind === 'strokeText');
    expect(strokes.length).toBeGreaterThan(0);
    expect(
      strokes.every(
        (paint) => paint.stroke === labelColorEntry(legacy.color)!.halo,
      ),
    ).toBe(true);
  });

  it('K1 hidden label layers omit their banners and text from every public output', async () => {
    const map = project();
    await new PngEncoder().encode(map);
    expect(art(encoded.at(-1)!).length).toBeGreaterThan(0);
    setProjectLayerHidden(map, 'labels', true);
    await new PngEncoder().encode(map);
    expect(art(encoded.at(-1)!)).toEqual([]);
    const job = await new TileEncoder().prepareSnapshot(
      snapshotProject(map),
      undefined,
      undefined,
      {
        format: 'png',
        scale: 1,
        tileSize: EXPORT_TILE_SIZES[0],
      },
    );
    try {
      for (const tile of job.grid.tiles) {
        await job.encodeTile(tile);
        expect(art(encoded.at(-1)!)).toEqual([]);
      }
    } finally {
      job.release();
    }
    const blob = await new SvgEncoder().encode(map);
    const doc = new DOMParser().parseFromString(
      await readBlob(blob),
      'image/svg+xml',
    );
    expect(doc.querySelector('svg')).not.toBeNull();
    expect(doc.querySelectorAll('text')).toHaveLength(0);
    expect(art(svg!)).toEqual([]);
  });
});
