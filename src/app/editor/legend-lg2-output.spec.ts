import { EXPORT_TILE_SIZES } from '../map/export-tile-choices';
import { layoutLegend, type LegendTextMeasure } from '../map/legend-layout';
import type { MapLegend } from '../map/map-legend';
import { createMapProject } from '../map/map-project';
import { SvgRecordingContext } from '../map/svg-recording-context';
import { PngEncoder, snapshotProject } from './png-export';
import { SvgEncoder } from './svg-encoder';
import { TileEncoder } from './tile-encoder';

type Lg2Legend = MapLegend & {
  columns?: 'auto' | 1 | 2 | 3 | 4;
  titleSize?: number;
  entrySize?: number;
};
type Op = [string, ...unknown[]];
const measure: LegendTextMeasure = (text, font) => {
  const size = Number(/([\d.]+)px/.exec(font)![1]);
  const width = text.length * size / 2;
  return { width, left: 0, right: width, ascent: size * 0.75, descent: size / 4 };
};
type Clip = { path: Op[]; matrix: number[] };
type Paint = {
  operation: string;
  args: unknown[];
  path: Op[];
  matrix: number[];
  clips: Clip[];
  font: unknown;
  fill: unknown;
  stroke: unknown;
  alpha: unknown;
};
const methods = [
  'save',
  'restore',
  'beginPath',
  'moveTo',
  'lineTo',
  'rect',
  'arc',
  'ellipse',
  'quadraticCurveTo',
  'bezierCurveTo',
  'closePath',
  'clip',
  'fill',
  'stroke',
  'fillText',
  'strokeText',
  'fillRect',
  'strokeRect',
  'translate',
  'scale',
  'rotate',
  'transform',
  'setTransform',
  'resetTransform',
];
const properties = [
  'font',
  'textAlign',
  'textBaseline',
  'letterSpacing',
  'fillStyle',
  'strokeStyle',
  'lineWidth',
  'globalAlpha',
];
class Recorder {
  readonly paints: Paint[] = [];
  private path: Op[] = [];
  private state: Record<string, unknown> = {
    font: '10px serif',
    globalAlpha: 1,
    matrix: [1, 0, 0, 1, 0, 0],
    clips: [] as Clip[],
  };
  private stack: Record<string, unknown>[] = [];
  set(name: string, value: unknown): void {
    this.state[name] = value;
  }
  call(name: string, args: unknown[]): void {
    if (name === 'save') this.stack.push({ ...this.state });
    if (name === 'restore') this.state = this.stack.pop() ?? this.state;
    if (name === 'resetTransform') this.state['matrix'] = [1, 0, 0, 1, 0, 0];
    if (name === 'setTransform') {
      const value = args[0] as DOMMatrix2DInit;
      this.state['matrix'] =
        args.length === 6
          ? [...args]
          : [
              value.a ?? 1,
              value.b ?? 0,
              value.c ?? 0,
              value.d ?? 1,
              value.e ?? 0,
              value.f ?? 0,
            ];
    }
    if (['translate', 'scale', 'rotate', 'transform'].includes(name)) {
      const [x, y] = args as number[];
      const t =
        name === 'translate'
          ? [1, 0, 0, 1, x, y]
          : name === 'scale'
            ? [x, 0, 0, y, 0, 0]
            : name === 'rotate'
              ? [Math.cos(x), Math.sin(x), -Math.sin(x), Math.cos(x), 0, 0]
              : (args as number[]);
      const m = this.state['matrix'] as number[];
      this.state['matrix'] = [
        m[0] * t[0] + m[2] * t[1],
        m[1] * t[0] + m[3] * t[1],
        m[0] * t[2] + m[2] * t[3],
        m[1] * t[2] + m[3] * t[3],
        m[0] * t[4] + m[2] * t[5] + m[4],
        m[1] * t[4] + m[3] * t[5] + m[5],
      ];
    }
    if (name === 'beginPath') this.path = [];
    if (
      [
        'moveTo',
        'lineTo',
        'rect',
        'arc',
        'ellipse',
        'quadraticCurveTo',
        'bezierCurveTo',
        'closePath',
      ].includes(name)
    )
      this.path.push([name, ...args]);
    if (name === 'clip')
      this.state['clips'] = [
        ...(this.state['clips'] as Clip[]),
        {
          path: [...this.path],
          matrix: [...(this.state['matrix'] as number[])],
        },
      ];
    if (
      [
        'fill',
        'stroke',
        'fillText',
        'strokeText',
        'fillRect',
        'strokeRect',
      ].includes(name)
    )
      this.paints.push({
        operation: name,
        args,
        path:
          name.endsWith('Text') || name.endsWith('Rect') ? [] : [...this.path],
        matrix: [...(this.state['matrix'] as number[])],
        clips: [...(this.state['clips'] as Clip[])],
        font: this.state['font'],
        fill: this.state['fillStyle'],
        stroke: this.state['strokeStyle'],
        alpha: this.state['globalAlpha'],
      });
  }
  context(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
    return new Proxy(
      {},
      {
        get: (_target, key) => {
          const name = String(key);
          if (name === 'canvas') return canvas;
          if (name in this.state) return this.state[name];
          if (name === 'measureText')
            return (text: string) => {
              const size = Number(
                /([\d.]+)px/.exec(String(this.state['font']))![1],
              );
              const width = (text.length * size) / 2;
              return {
                width,
                actualBoundingBoxLeft: 0,
                actualBoundingBoxRight: width,
                actualBoundingBoxAscent: size * 0.75,
                actualBoundingBoxDescent: size * 0.25,
              };
            };
          if (
            name === 'createLinearGradient' ||
            name === 'createRadialGradient'
          )
            return () => ({ addColorStop: () => undefined });
          if (name === 'createPattern')
            return () => ({ setTransform: () => undefined });
          if (name === 'getLineDash') return () => [];
          if (name === 'createImageData' || name === 'getImageData')
            return (...args: number[]) => {
              const [width, height] = args.slice(-2);
              return {
                width,
                height,
                data: new Uint8ClampedArray(width * height * 4),
              };
            };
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
function project() {
  const map = createMapProject({
    width: EXPORT_TILE_SIZES[0] + 256,
    height: 256,
  });
  const legend: Lg2Legend = {
    visible: true,
    style: 'double-frame',
    title: 'The northern key',
    titleFont: 'serif',
    x: EXPORT_TILE_SIZES[0] - 150,
    y: -30,
    width: 280,
    height: 180,
    columns: 3,
    titleSize: 40.5,
    entrySize: 28.25,
    entries: [
      { kind: 'conifer', label: 'Forests' },
      { kind: 'city', label: 'Cities' },
      { kind: 'dot', label: 'Waypoints' },
      { kind: 'port', label: 'Harbours' },
      { kind: 'mountain', label: 'Peaks' },
    ],
  };
  map.legend = legend;
  map.settings.borderFrame = true;
  return map;
}
function normalized(record: Recorder, origin = { x: 0, y: 0 }): Paint[] {
  const matrix = (value: number[]) => [
    ...value.slice(0, 4),
    value[4] + origin.x,
    value[5] + origin.y,
  ];
  return record.paints
    .filter((paint) => paint.path.length || paint.operation.endsWith('Text'))
    .map((paint) => ({
      ...paint,
      matrix: matrix(paint.matrix),
      clips: paint.clips.map((clip) => ({
        ...clip,
        matrix: matrix(clip.matrix),
      })),
    }));
}
function read(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Cannot read SVG'));
    reader.readAsText(blob);
  });
}

describe('LG2 public encoder contracts', () => {
  let records: WeakMap<HTMLCanvasElement, Recorder>;
  let encoded: { record: Recorder; width: number; height: number }[];
  let svg: Recorder | undefined;
  beforeEach(() => {
    records = new WeakMap();
    encoded = [];
    svg = undefined;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      function (this: HTMLCanvasElement) {
        let record = records.get(this);
        if (!record) records.set(this, (record = new Recorder()));
        return record.context(this);
      },
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(
      function (this: HTMLCanvasElement, callback) {
        const record = records.get(this);
        if (!record) throw new Error('Missing canvas recording');
        encoded.push({ record, width: this.width, height: this.height });
        callback(new Blob(['PNG contract recording'], { type: 'image/png' }));
      },
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(
      'data:image/png;base64,AAAA',
    );
    const original = SvgRecordingContext.prototype.drawEmbeddedImage;
    vi.spyOn(
      SvgRecordingContext.prototype,
      'drawEmbeddedImage',
    ).mockImplementation(function (this: SvgRecordingContext, ...args) {
      original.apply(this, args);
      const record = (svg = new Recorder());
      let depth = 0;
      for (const name of methods) {
        const method = Reflect.get(this, name);
        if (typeof method !== 'function') continue;
        Object.defineProperty(this, name, {
          configurable: true,
          value: (...values: unknown[]) => {
            if (!depth) record.call(name, values);
            depth++;
            try {
              return method.apply(this, values);
            } finally {
              depth--;
            }
          },
        });
      }
      for (const name of properties) {
        const descriptor = Object.getOwnPropertyDescriptor(
          SvgRecordingContext.prototype,
          name,
        );
        if (!descriptor?.get || !descriptor.set) continue;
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

  it('LG2 export snapshots retain optional layout fields and isolate subsequent live edits', () => {
    const map = project();
    const before = structuredClone(map.legend!);
    const captured = snapshotProject(map);
    expect(captured.legend).toEqual(before);
    Object.assign(map.legend!, {
      columns: 'auto',
      titleSize: 60,
      entrySize: 12,
      x: -200,
    });
    map.legend!.entries[0].label = 'Changed after capture';
    expect(captured.legend).toEqual(before);
    expect(captured.legend).not.toBe(map.legend);
    expect(captured.legend!.entries[0]).not.toBe(map.legend!.entries[0]);
  });

  it('LG2 PNG adjacent tiles and SVG preserve captured columns lettering and symbol transforms', async () => {
    const live = project();
    const expected = structuredClone(live.legend!);
    const captured = snapshotProject(live);
    Object.assign(live.legend!, { columns: 1, entrySize: 12, titleSize: 18 });
    live.legend!.entries.reverse();
    await new PngEncoder().encode({ snapshot: captured });
    const png = encoded.at(-1)!;
    expect([png.width, png.height]).toEqual([captured.width, captured.height]);
    const runs = png.record.paints.filter(
      (paint) => paint.operation === 'fillText',
    );
    expect(runs.map((paint) => paint.args[0])).toEqual([
      expected.title,
      ...expected.entries.map((entry) => entry.label),
    ]);
    expect.soft(runs[0].font).toContain('40.5px');
    expect
      .soft(runs.slice(1).every((run) => String(run.font).includes('28.25px')))
      .toBe(true);
    expect
      .soft(new Set(runs.slice(1).map((run) => run.args[1])).size)
      .toBeGreaterThan(1);
    const tiles = await new TileEncoder().prepareSnapshot(
      captured,
      undefined,
      undefined,
      { format: 'png', scale: 1, tileSize: EXPORT_TILE_SIZES[0] },
    );
    try {
      expect(tiles.grid.tiles.map((tile) => tile.x)).toEqual([
        0,
        EXPORT_TILE_SIZES[0],
      ]);
      for (const tile of tiles.grid.tiles) {
        await tiles.encodeTile(tile);
        expect(normalized(encoded.at(-1)!.record, tile)).toEqual(
          normalized(png.record),
        );
      }
    } finally {
      tiles.release();
    }
    const doc = new DOMParser().parseFromString(
      await read(await new SvgEncoder().encode(captured)),
      'image/svg+xml',
    );
    expect(doc.querySelector('parsererror')).toBeNull();
    expect(
      [...doc.querySelectorAll('text')].map((node) => node.textContent),
    ).toEqual([
      expected.title,
      ...expected.entries.map((entry) => entry.label),
    ]);
    expect(svg).toBeDefined();
    expect(normalized(svg!)).toEqual(normalized(png.record));
  });

  it('LG3 PNG adjacent tiles and SVG fit legacy and oversized panels with all ink map-clipped', async () => {
    for (const scenario of ['partly-outside', 'wholly-outside', 'oversized']) {
      const map = project();
      if (scenario === 'wholly-outside')
        Object.assign(map.legend!, { x: map.width + 200, y: map.height + 200 });
      if (scenario === 'oversized')
        Object.assign(map.legend!, { width: map.width + 100, height: map.height + 100 });
      const input = structuredClone(map.legend!);
      const dimensions = layoutLegend(input, measure);
      const placed = {
        ...input,
        x: Math.max(0, Math.min(input.x, Math.max(0, map.width - dimensions.width))),
        y: Math.max(0, Math.min(input.y, Math.max(0, map.height - dimensions.height))),
      };
      const expected = layoutLegend(placed, measure);
      await new PngEncoder().encode(map);
      const outputs = [encoded.at(-1)!.record];
      const tiles = await new TileEncoder().prepareSnapshot(
        snapshotProject(map),
        undefined,
        undefined,
        { format: 'png', scale: 1, tileSize: EXPORT_TILE_SIZES[0] },
      );
      try {
        for (const tile of tiles.grid.tiles) {
          await tiles.encodeTile(tile);
          outputs.push(encoded.at(-1)!.record);
        }
      } finally {
        tiles.release();
      }
      const doc = new DOMParser().parseFromString(
        await read(await new SvgEncoder().encode(map)),
        'image/svg+xml',
      );
      expect(doc.querySelector('parsererror')).toBeNull();
      expect(svg).toBeDefined();
      outputs.push(svg!);
      for (const output of outputs) {
        const runs = output.paints.filter(
          (paint) => paint.operation === 'fillText',
        );
        expect(runs.map((run) => run.args[0])).toEqual([
          map.legend!.title,
          ...map.legend!.entries.map((entry) => entry.label),
        ]);
        expect.soft(runs.map((run) => run.args)).toEqual(
          [expected.title, ...expected.rows.map((row) => row.text)]
            .map((run) => [run.text, run.x, run.y]),
        );
        for (const run of runs)
          expect(
            run.clips.some((clip) =>
              clip.path.some(
                (op) =>
                  JSON.stringify(op) ===
                  JSON.stringify(['rect', 0, 0, map.width, map.height]),
              ),
            ),
            'legend ink is clipped to the map, not the decorative margin',
          ).toBe(true);
        const panelStart = output.paints.findIndex((paint) =>
          paint.path.some(
            (op) =>
              op[0] === 'rect' &&
              op[1] === placed.x &&
              op[2] === placed.y &&
              op[3] === expected.width &&
              op[4] === expected.height,
          ),
        );
        expect(panelStart, 'the legend panel was drawn').toBeGreaterThanOrEqual(
          0,
        );
        const lastText = output.paints.lastIndexOf(runs.at(-1)!);
        const clippedArt = output.paints.slice(panelStart, lastText + 1);
        expect(
          clippedArt.every((paint) =>
            paint.clips.some((clip) =>
              clip.path.some(
                (op) =>
                  JSON.stringify(op) ===
                  JSON.stringify(['rect', 0, 0, map.width, map.height]),
              ),
            ),
          ),
          'all legend artwork is map-clipped, including icons and panel strokes',
        ).toBe(true);
        expect(
          clippedArt.length,
          'the clip applies to panel and symbol artwork too',
        ).toBeGreaterThan(runs.length);
        expect(
          output.paints.some(
            (paint) => paint.fill === '#ffd34d' || paint.stroke === '#b67919',
          ),
        ).toBe(false);
      }
      expect(map.legend, 'encoders never mutate the captured legend').toEqual(input);
      expect(Number(doc.documentElement.getAttribute('width'))).toBe(map.width);
      expect(Number(doc.documentElement.getAttribute('height'))).toBe(
        map.height,
      );
    }
  });
});
