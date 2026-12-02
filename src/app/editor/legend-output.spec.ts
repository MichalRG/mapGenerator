import { EXPORT_TILE_SIZES } from '../map/export-tile-choices';
import { labelFontEntry, type LabelFont } from '../map/labels';
import { setProjectLayerHidden } from '../map/layers';
import { createMapProject, type MapProject } from '../map/map-project';
import { SvgRecordingContext } from '../map/svg-recording-context';
import { drawSymbol } from '../map/symbol-render';
import type { SymbolKind } from '../map/symbols';
import { MAP_THEMES, setProjectTheme } from '../map/themes';
import { prepareExportLabelFonts } from './label-fonts';
import { PngEncoder, snapshotProject } from './png-export';
import { SvgEncoder } from './svg-encoder';
import { TileEncoder } from './tile-encoder';

interface LegendRecord {
  visible: boolean;
  style: 'aged' | 'torn' | 'double-frame';
  title: string;
  titleFont: LabelFont;
  x: number;
  y: number;
  width: number;
  height: number;
  entries: { kind: SymbolKind; label: string }[];
}
type LegendProject = MapProject & { legend?: LegendRecord };
type Op = [string, ...unknown[]];
interface Paint {
  operation: string;
  path: Op[];
  args: unknown[];
  font: unknown;
  fill: unknown;
  stroke: unknown;
  alpha: unknown;
  matrix: number[];
}
function project(): LegendProject {
  const map: LegendProject = createMapProject({
    width: EXPORT_TILE_SIZES[0] + 256,
    height: 256,
  });
  map.legend = {
    visible: true,
    style: 'aged',
    title: 'Ports & <Cities> "North"',
    titleFont: 'serif',
    x: EXPORT_TILE_SIZES[0] - 100,
    y: 30,
    width: 350,
    height: 180,
    entries: [
      { kind: 'city', label: 'Cities & ports' },
      { kind: 'conifer', label: '<Forests>' },
    ],
  };
  return map;
}
function textOf(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Cannot read SVG'));
    reader.readAsText(blob);
  });
}
const METHODS = [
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
  'translate',
  'scale',
  'rotate',
  'transform',
  'setTransform',
  'resetTransform',
  'fillRect',
  'strokeRect',
];
const PROPERTIES = [
  'font',
  'textAlign',
  'textBaseline',
  'letterSpacing',
  'fillStyle',
  'strokeStyle',
  'lineWidth',
  'globalAlpha',
];
class Recording {
  paints: Paint[] = [];
  calls: Op[] = [];
  private path: Op[] = [];
  private state: Record<string, unknown> = {
    globalAlpha: 1,
    font: '10px serif',
    letterSpacing: '0px',
    matrix: [1, 0, 0, 1, 0, 0],
  };
  private stack: Record<string, unknown>[] = [];
  call(name: string, args: unknown[]): void {
    this.calls.push([name, ...args]);
    if (name === 'save') this.stack.push({ ...this.state });
    if (name === 'restore') this.state = this.stack.pop() ?? this.state;
    const matrix = this.state['matrix'] as number[];
    if (name === 'translate') {
      const [x, y] = args as number[];
      this.state['matrix'] = [
        matrix[0],
        matrix[1],
        matrix[2],
        matrix[3],
        matrix[4] + matrix[0] * x + matrix[2] * y,
        matrix[5] + matrix[1] * x + matrix[3] * y,
      ];
    }
    if (name === 'scale') {
      const [x, y] = args as number[];
      this.state['matrix'] = [
        matrix[0] * x,
        matrix[1] * x,
        matrix[2] * y,
        matrix[3] * y,
        matrix[4],
        matrix[5],
      ];
    }
    if (name === 'rotate' || name === 'transform') {
      const angle = args[0] as number;
      const transform =
        name === 'rotate'
          ? [
              Math.cos(angle),
              Math.sin(angle),
              -Math.sin(angle),
              Math.cos(angle),
              0,
              0,
            ]
          : (args as number[]);
      this.state['matrix'] = [
        matrix[0] * transform[0] + matrix[2] * transform[1],
        matrix[1] * transform[0] + matrix[3] * transform[1],
        matrix[0] * transform[2] + matrix[2] * transform[3],
        matrix[1] * transform[2] + matrix[3] * transform[3],
        matrix[0] * transform[4] + matrix[2] * transform[5] + matrix[4],
        matrix[1] * transform[4] + matrix[3] * transform[5] + matrix[5],
      ];
    }
    if (name === 'setTransform') {
      if (args.length === 6) this.state['matrix'] = [...args];
      else {
        const value = args[0] as DOMMatrix2DInit;
        this.state['matrix'] = [
          value.a ?? 1,
          value.b ?? 0,
          value.c ?? 0,
          value.d ?? 1,
          value.e ?? 0,
          value.f ?? 0,
        ];
      }
    }
    if (name === 'resetTransform') this.state['matrix'] = [1, 0, 0, 1, 0, 0];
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
    if (
      [
        'fill',
        'stroke',
        'fillText',
        'strokeText',
        'fillRect',
        'strokeRect',
      ].includes(name)
    ) {
      this.paints.push({
        operation: name,
        path:
          name.endsWith('Text') || name.endsWith('Rect') ? [] : [...this.path],
        args,
        font: this.state['font'],
        fill: this.state['fillStyle'],
        stroke: this.state['strokeStyle'],
        alpha: this.state['globalAlpha'],
        matrix: [...(this.state['matrix'] as number[])],
      });
    }
  }
  set(name: string, value: unknown): void {
    this.state[name] = value;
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
              const width = text.length * 10;
              const center = this.state['textAlign'] === 'center';
              return {
                width,
                actualBoundingBoxLeft: center ? width / 2 + 3 : 3,
                actualBoundingBoxRight: center ? width / 2 + 5 : width + 5,
                actualBoundingBoxAscent: 16,
                actualBoundingBoxDescent: 7,
                alphabeticBaseline: 0,
              };
            };
          if (name === 'getLineDash') return () => [];
          if (
            name === 'createLinearGradient' ||
            name === 'createRadialGradient'
          )
            return () => ({ addColorStop: () => undefined });
          if (name === 'createPattern')
            return () => ({ setTransform: () => undefined });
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
function art(record: Recording): Paint[] {
  return record.paints.filter(
    (paint) => paint.path.length > 0 || paint.operation.endsWith('Text'),
  );
}

describe('LG1 public map output contracts', () => {
  let records: WeakMap<HTMLCanvasElement, Recording>;
  let encoded: Recording[];
  let svg: Recording | undefined;
  let pendingEncodes: (() => void)[];
  let hold: boolean;
  beforeEach(() => {
    records = new WeakMap();
    encoded = [];
    svg = undefined;
    hold = false;
    pendingEncodes = [];
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      function (this: HTMLCanvasElement) {
        let record = records.get(this);
        if (!record) records.set(this, (record = new Recording()));
        return record.context(this);
      },
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(
      function (this: HTMLCanvasElement, callback) {
        const record = records.get(this);
        if (!record) throw new Error('Missing output recording');
        encoded.push(record);
        const finish = () =>
          callback(new Blob(['recorded PNG'], { type: 'image/png' }));
        if (hold) pendingEncodes.push(finish);
        else finish();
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
      const record = (svg = new Recording());
      let depth = 0;
      for (const name of METHODS) {
        const method = Reflect.get(this, name);
        if (typeof method !== 'function') continue;
        Object.defineProperty(this, name, {
          configurable: true,
          value: (...values: unknown[]) => {
            if (depth === 0) record.call(name, values);
            depth++;
            try {
              return method.apply(this, values);
            } finally {
              depth--;
            }
          },
        });
      }
      for (const name of PROPERTIES) {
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
  afterEach(() => {
    for (const finish of pendingEncodes.splice(0)) finish();
    vi.restoreAllMocks();
  });
  async function svgDocument(map: MapProject): Promise<Document> {
    const doc = new DOMParser().parseFromString(
      await textOf(await new SvgEncoder().encode(map)),
      'image/svg+xml',
    );
    expect(doc.querySelector('parsererror')).toBeNull();
    expect(doc.documentElement.localName).toBe('svg');
    return doc;
  }

  it('LG1 three parchment styles are distinct in every theme and themed rows retain saved content', async () => {
    const map = project();
    const content = structuredClone(map.legend!);
    const themeArt: string[] = [];
    for (const theme of MAP_THEMES) {
      setProjectTheme(map, theme);
      const styles: string[] = [];
      for (const style of ['aged', 'torn', 'double-frame'] as const) {
        map.legend!.style = style;
        const doc = await svgDocument(map);
        expect(
          [...doc.querySelectorAll('text')].map((node) => node.textContent),
        ).toEqual([
          content.title,
          ...content.entries.map((entry) => entry.label),
        ]);
        expect(doc.querySelectorAll('path').length).toBeGreaterThan(0);
        styles.push(
          [...doc.querySelectorAll('path,rect,polygon')]
            .map((node) => node.outerHTML)
            .join(''),
        );
        expect(map.legend!.entries).toEqual(content.entries);
        expect([map.legend!.x, map.legend!.y, map.legend!.title]).toEqual([
          content.x,
          content.y,
          content.title,
        ]);
        const signature = (paint: Paint) => ({
          operation: paint.operation,
          path: paint.path,
          paint: paint.operation === 'stroke' ? paint.stroke : paint.fill,
          alpha: paint.alpha,
        });
        const actual = svg!.paints
          .filter((paint) => paint.path.length > 0)
          .map(signature);
        for (const entry of content.entries) {
          const expected = new Recording();
          drawSymbol(
            expected.context(document.createElement('canvas')),
            { kind: entry.kind, x: 0, y: 0, scale: 1 },
            theme,
          );
          const shapes = expected.paints
            .filter((paint) => paint.path.length > 0)
            .map(signature);
          expect(
            shapes.length,
            `${theme} ${entry.kind} has observable art`,
          ).toBeGreaterThan(0);
          let after = 0;
          for (const shape of shapes) {
            const index = actual.findIndex(
              (candidate, index) =>
                index >= after &&
                JSON.stringify(candidate) === JSON.stringify(shape),
            );
            expect(
              index,
              `${theme}: legend contains current ${entry.kind} artwork`,
            ).toBeGreaterThanOrEqual(after);
            after = index + 1;
          }
        }
      }
      expect(new Set(styles).size).toBe(3);
      themeArt.push(styles[0]);
    }
    expect(themeArt[MAP_THEMES.indexOf('parchment')]).not.toBe(
      themeArt[MAP_THEMES.indexOf('parchment-tinted')],
    );
  });

  it('LG1 PNG real adjacent tile origins and SVG share clipped map-space art and literal ordered text', async () => {
    const map = project();
    map.settings.layerOrder = ['regions', 'paths', 'symbols', 'labels'];
    map.settings.borderFrame = true;
    map.labels.push({
      text: 'Underlying map label',
      x: map.legend!.x + 20,
      y: 50,
      size: 20,
      font: 'serif',
      bold: false,
      italic: false,
      color: 'ink',
      halo: false,
      letterSpacing: 0,
    });
    await new PngEncoder().encode(map);
    expect(
      encoded
        .at(-1)!
        .paints.filter((paint) => paint.operation === 'fillText')
        .map((paint) => paint.args[0]),
    ).toEqual([
      'Underlying map label',
      map.legend!.title,
      ...map.legend!.entries.map((entry) => entry.label),
    ]);
    setProjectLayerHidden(map, 'labels', true);
    await new PngEncoder().encode(map);
    const png = encoded.at(-1)!;
    const text = png.paints.filter((paint) => paint.operation === 'fillText');
    expect(text.map((paint) => paint.args[0])).toEqual([
      map.legend!.title,
      ...map.legend!.entries.map((entry) => entry.label),
    ]);
    const anchors = text.map((paint) => {
      const x = Number(paint.args[1]),
        y = Number(paint.args[2]),
        matrix = paint.matrix;
      return {
        x: matrix[0] * x + matrix[2] * y + matrix[4],
        y: matrix[1] * x + matrix[3] * y + matrix[5],
      };
    });
    for (const anchor of anchors) {
      expect(anchor.x).toBeGreaterThanOrEqual(map.legend!.x);
      expect(anchor.x).toBeLessThanOrEqual(map.legend!.x + map.legend!.width);
      expect(anchor.y).toBeGreaterThanOrEqual(map.legend!.y);
      expect(anchor.y).toBeLessThanOrEqual(map.legend!.y + map.legend!.height);
    }
    for (let index = 1; index < anchors.length; index++) {
      expect(
        anchors[index].y - anchors[index - 1].y,
        'single-line ink does not overlap adjacent rows',
      ).toBeGreaterThanOrEqual(16 + 7);
    }
    expect(png.calls.some(([name]) => name === 'clip')).toBe(true);
    const job = await new TileEncoder().prepareSnapshot(
      snapshotProject(map),
      undefined,
      undefined,
      { format: 'png', scale: 1, tileSize: EXPORT_TILE_SIZES[0] },
    );
    try {
      expect(job.grid.tiles.map((tile) => [tile.x, tile.y])).toEqual([
        [0, 0],
        [EXPORT_TILE_SIZES[0], 0],
      ]);
      for (const tile of job.grid.tiles) {
        await job.encodeTile(tile);
        const record = encoded.at(-1)!;
        expect(record.calls).toContainEqual(['translate', -tile.x, -tile.y]);
        expect(
          art(record).map((paint) => ({
            ...paint,
            matrix: [
              ...paint.matrix.slice(0, 4),
              paint.matrix[4] + tile.x,
              paint.matrix[5] + tile.y,
            ],
          })),
        ).toEqual(art(png));
      }
    } finally {
      job.release();
    }
    const doc = await svgDocument(map);
    expect(
      [...doc.querySelectorAll('text')].map((node) => node.textContent),
    ).toEqual([
      map.legend!.title,
      ...map.legend!.entries.map((entry) => entry.label),
    ]);
    expect(art(svg!)).toEqual(art(png));
    const lastText = [...doc.querySelectorAll('text')].at(-1)!;
    expect(
      lastText.closest('[clip-path]'),
      'legend text is clipped to map bounds',
    ).not.toBeNull();
    expect(
      doc.querySelector('[stroke="#ffd34d"]'),
      'editor selection ink is not exported',
    ).toBeNull();
  });

  it('LG1 exports retain captured position and nested entries while encoding is pending including later tiles', async () => {
    const map = project();
    const captured = snapshotProject(map) as LegendProject;
    const before = structuredClone(map.legend!);
    const job = await new TileEncoder().prepareSnapshot(
      captured,
      undefined,
      undefined,
      { format: 'png', scale: 1, tileSize: EXPORT_TILE_SIZES[0] },
    );
    try {
      hold = true;
      const pending = job.encodeTile(job.grid.tiles[0]);
      expect(pendingEncodes).toHaveLength(1);
      map.legend!.x = 25;
      map.legend!.entries[0].label = 'Edited after export start';
      map.legend!.entries.reverse();
      expect(captured.legend).toEqual(before);
      pendingEncodes.shift()!();
      await pending;
      hold = false;
      await job.encodeTile(job.grid.tiles[1]);
      expect(captured.legend).toEqual(before);
      expect(
        encoded
          .at(-1)!
          .paints.filter((paint) => paint.operation === 'fillText')
          .map((paint) => paint.args[0]),
      ).toEqual([before.title, ...before.entries.map((entry) => entry.label)]);
    } finally {
      job.release();
    }
  });

  it('LG1 absent and hidden legends leave existing paint unchanged in PNG tiles and SVG', async () => {
    const map = project();
    const value = map.legend!;
    delete map.legend;
    await new PngEncoder().encode(map);
    const baseline = art(encoded.at(-1)!);
    const absent = await textOf(await new SvgEncoder().encode(map));
    map.legend = value;
    await new PngEncoder().encode(map);
    expect(art(encoded.at(-1)!).length).toBeGreaterThan(baseline.length);
    map.legend.visible = false;
    map.legend.titleFont = 'almendra';
    await new PngEncoder().encode(map);
    expect(art(encoded.at(-1)!)).toEqual(baseline);
    expect(await textOf(await new SvgEncoder().encode(map))).toBe(absent);
    const job = await new TileEncoder().prepareSnapshot(
      snapshotProject(map),
      undefined,
      undefined,
      { format: 'png', scale: 1, tileSize: EXPORT_TILE_SIZES[0] },
    );
    try {
      for (const tile of job.grid.tiles) {
        await job.encodeTile(tile);
        expect(art(encoded.at(-1)!)).toEqual(baseline);
      }
    } finally {
      job.release();
    }
    expect(await prepareExportLabelFonts(map)).toEqual([]);
  });

  it('LG1 legend-only bundled font loads app-local with Labels hidden and is embedded in SVG', async () => {
    const map = project();
    map.legend!.titleFont = 'almendra';
    setProjectLayerHidden(map, 'labels', true);
    const descriptor = Object.getOwnPropertyDescriptor(document, 'fonts');
    const registered = new Set<FontFace>();
    class LocalFace {
      status = 'loaded';
      constructor(readonly family: string) {}
      async load() {
        return this;
      }
    }
    Object.defineProperty(document, 'fonts', {
      configurable: true,
      value: {
        add: (face: FontFace) => {
          registered.add(face);
          return document.fonts;
        },
        has: (face: FontFace) => registered.has(face),
        check: () => true,
      },
    });
    vi.stubGlobal('FontFace', LocalFace);
    const fetch = vi.fn(async (url: string | URL | Request) => {
      const resolved = new URL(String(url), document.baseURI);
      expect(resolved.origin, 'no remote font request').toBe(
        new URL(document.baseURI).origin,
      );
      return new Response(new Uint8Array([0, 1, 0, 0]));
    });
    vi.stubGlobal('fetch', fetch);
    try {
      const faces = await prepareExportLabelFonts(map);
      expect(faces.map((face) => face.family)).toContain(
        labelFontEntry('almendra')!.family.split(',')[0].replace(/"/g, ''),
      );
      expect(fetch).toHaveBeenCalled();
      const doc = await svgDocument(map);
      expect(doc.querySelector('style')?.textContent).toContain(
        'data:font/ttf;base64,',
      );
      expect(doc.querySelector('text')?.getAttribute('font-family')).toContain(
        'FMG Almendra',
      );
      map.legend!.visible = false;
      const hidden = await svgDocument(map);
      expect(hidden.querySelector('style')).toBeNull();
      expect(hidden.querySelector('text')).toBeNull();
    } finally {
      if (descriptor) Object.defineProperty(document, 'fonts', descriptor);
      else Reflect.deleteProperty(document, 'fonts');
      vi.unstubAllGlobals();
    }
  });
});
