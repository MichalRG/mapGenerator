/// <reference types="node" />

import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { TestBed } from '@angular/core/testing';
import {
  labelCssFont,
  labelFontEntry,
  type LabelFont,
  type PlacedLabel,
} from '../map/labels';
import { setProjectLayerHidden } from '../map/layers';
import { createMapProject, type MapProject } from '../map/map-project';
import { MAX_SVG_EXPORT_BYTES, SVG_TOO_LARGE } from '../map/svg-export';
import { svgElement } from '../map/svg-writer';
import { EditorStore } from './editor-store';
import { FileDownload } from './file-download';
import { MapImageExporter } from './map-image-export';
import { PngEncoder, snapshotProject } from './png-export';
import { SvgEncoder } from './svg-encoder';
import { TileEncoder } from './tile-encoder';

const ASSETS = [
  ['uncial-antiqua', 'uncialantiqua/UncialAntiqua-Regular.ttf'],
  ['medieval-sharp', 'medievalsharp/MedievalSharp.ttf'],
  ['im-fell-dw-pica', 'imfelldwpica/IMFePIrm28P.ttf'],
  ['cinzel-decorative', 'cinzeldecorative/CinzelDecorative-Regular.ttf'],
  ['pirata-one', 'pirataone/PirataOne-Regular.ttf'],
  ['almendra', 'almendra/Almendra-Regular.ttf'],
] as const;
const CINZEL_BOLD = 'cinzeldecorative/CinzelDecorative-Bold.ttf';
const ALMENDRA_BOLD = 'almendra/Almendra-Bold.ttf';
const ALMENDRA_ITALIC = 'almendra/Almendra-Italic.ttf';
const PNG = 'data:image/png;base64,AAAA';

interface Gate {
  promise: Promise<void>;
  release(): void;
}
function gate(): Gate {
  let release!: () => void;
  const promise = new Promise<void>((done) => {
    release = done;
  });
  return { promise, release };
}
function fontLabel(
  font = 'almendra',
  extra: Partial<PlacedLabel> = {},
): PlacedLabel {
  return {
    text: 'Wi',
    x: 120,
    y: 80,
    size: 32,
    font: font as LabelFont,
    bold: false,
    italic: false,
    color: 'ink',
    halo: true,
    letterSpacing: 2,
    ...extra,
  };
}
function map(labels: PlacedLabel[] = [fontLabel()]): MapProject {
  const project = createMapProject({ width: 256, height: 192 });
  project.labels.push(...labels);
  return project;
}
function blobText(blob: Blob): Promise<string> {
  return new Promise((resolveText, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolveText(String(reader.result));
    reader.onerror = () => reject(new Error('N1 could not read SVG'));
    reader.readAsText(blob);
  });
}
function parseSvg(text: string): Document {
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
  expect(
    doc.querySelector('parsererror'),
    'export is well-formed XML',
  ).toBeNull();
  return doc;
}
function rules(doc: Document): string[] {
  return Array.from(doc.querySelectorAll('style')).flatMap((node) =>
    Array.from(
      (node.textContent ?? '').matchAll(/@font-face\s*\{([^}]+)\}/g),
      (match) => match[1],
    ),
  );
}
function property(rule: string, key: string, fallback?: string): string {
  const match = new RegExp(`(?:^|;)\\s*${key}\\s*:\\s*([^;]+)`, 'i').exec(rule);
  if (!match && fallback !== undefined) return fallback;
  expect(match, `font declaration includes ${key}`).not.toBeNull();
  return match![1].trim().replace(/^['"]|['"]$/g, '');
}
function embeddedBytes(rule: string): string {
  const match = /data:font\/ttf;base64,([A-Za-z0-9+/]+=*)/.exec(rule);
  expect(match, 'shipped face is embedded as base64 TTF').not.toBeNull();
  return match![1];
}
function family(id: string): string {
  const entry = labelFontEntry(id);
  expect(entry, `catalog entry for ${id}`).toBeDefined();
  return entry!.family.split(',')[0].replace(/["']/g, '').trim();
}

interface Paint {
  method: 'fillText' | 'strokeText';
  text: string;
  font: string;
  x: number;
  y: number;
  angle: number;
  ready: boolean;
  baseline: string;
}

describe('N1 ready fonts at the public export boundaries', () => {
  let held: Gate;
  let waitForDecode: boolean;
  let decodeFailure: boolean;
  let readFailure: boolean;
  let requests: string[];
  let paints: Paint[];
  let encoded: string[];
  let rasterDataUrl: string;
  let decoded: ControlledFace[];
  let registered: Set<ControlledFace>;
  let base: HTMLBaseElement;
  let download: ReturnType<typeof vi.fn>;
  let exporter: MapImageExporter;
  let originalFonts: PropertyDescriptor | undefined;
  let inFlight: Promise<unknown>[];

  class ControlledFace {
    readonly family: string;
    readonly weight: string;
    readonly style: string;
    readonly loaded: Promise<ControlledFace>;
    readonly bytes: Uint8Array;
    status: FontFaceLoadStatus = 'unloaded';
    constructor(
      name: string,
      source: string | BufferSource,
      descriptors: FontFaceDescriptors = {},
    ) {
      this.family = name;
      this.weight = descriptors.weight ?? 'normal';
      this.style = descriptors.style ?? 'normal';
      if (typeof source === 'string')
        throw new Error('N1 decode fixture expects fetched static font bytes');
      this.bytes =
        source instanceof ArrayBuffer
          ? new Uint8Array(source)
          : new Uint8Array(source.buffer, source.byteOffset, source.byteLength);
      this.loaded = (waitForDecode ? held.promise : Promise.resolve()).then(
        () => {
          if (decodeFailure) {
            this.status = 'error';
            throw new Error('N1 forced TTF decode failure');
          }
          this.status = 'loaded';
          return this;
        },
      );
      // A real FontFace.loaded can reject before a consumer attaches its load handler.
      void this.loaded.catch(() => undefined);
      decoded.push(this);
    }
    load(): Promise<ControlledFace> {
      if (this.status === 'unloaded') this.status = 'loading';
      return this.loaded;
    }
  }

  function ready(font: string): boolean {
    return [...registered].some(
      (face) =>
        face.status === 'loaded' &&
        font.includes(face.family.replace(/["']/g, '')),
    );
  }

  beforeEach(() => {
    held = gate();
    waitForDecode = false;
    decodeFailure = false;
    readFailure = false;
    requests = [];
    paints = [];
    encoded = [];
    decoded = [];
    registered = new Set();
    inFlight = [];
    rasterDataUrl = PNG;
    base = document.createElement('base');
    base.href = '/nested-editor/';
    document.head.prepend(base);
    vi.stubGlobal('FontFace', ControlledFace);
    originalFonts = Object.getOwnPropertyDescriptor(document, 'fonts');
    Object.defineProperty(document, 'fonts', {
      configurable: true,
      value: {
        add: (face: ControlledFace) => {
          registered.add(face);
          return document.fonts;
        },
        delete: (face: ControlledFace) => registered.delete(face),
        has: (face: ControlledFace) => registered.has(face),
        check: (font: string) => ready(font),
        ready: Promise.resolve(),
        [Symbol.iterator]: () => registered[Symbol.iterator](),
      } as unknown as FontFaceSet,
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = new URL(
          typeof input === 'string' || input instanceof URL
            ? String(input)
            : input.url,
          document.baseURI,
        );
        requests.push(url.href);
        expect(url.origin).toBe(new URL(document.baseURI).origin);
        expect(url.pathname.startsWith('/nested-editor/fonts/')).toBe(true);
        if (readFailure) return new Response('unavailable', { status: 404 });
        const path = url.pathname.slice('/nested-editor/fonts/'.length);
        const allowed = [
          ...ASSETS.map((entry) => entry[1]),
          CINZEL_BOLD,
          ALMENDRA_BOLD,
          ALMENDRA_ITALIC,
        ];
        if (!allowed.includes(path))
          throw new Error(`unexpected font asset: ${path}`);
        const bytes = await readFile(resolve('public/fonts', path));
        return new Response(Uint8Array.from(bytes), {
          headers: { 'Content-Type': 'font/ttf' },
        });
      }),
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      function (this: HTMLCanvasElement) {
        const state: Record<string, unknown> = {
          canvas: this,
          font: '10px sans-serif',
          letterSpacing: '0px',
        };
        let x = 0,
          y = 0,
          angle = 0;
        const stack: {
          state: Record<string, unknown>;
          x: number;
          y: number;
          angle: number;
        }[] = [];
        return new Proxy(state, {
          get: (target, key) => {
            if (key in target) return target[String(key)];
            if (key === 'save')
              return () => stack.push({ state: { ...state }, x, y, angle });
            if (key === 'restore')
              return () => {
                const previous = stack.pop();
                if (previous) {
                  Object.assign(state, previous.state);
                  x = previous.x;
                  y = previous.y;
                  angle = previous.angle;
                }
              };
            if (key === 'translate')
              return (dx: number, dy: number) => {
                x += Math.cos(angle) * dx - Math.sin(angle) * dy;
                y += Math.sin(angle) * dx + Math.cos(angle) * dy;
              };
            if (key === 'rotate')
              return (value: number) => {
                angle += value;
              };
            if (key === 'createImageData' || key === 'getImageData')
              return (...args: number[]) => {
                const [width, height] = args.slice(-2);
                return {
                  width,
                  height,
                  data: new Uint8ClampedArray(width * height * 4),
                };
              };
            if (key === 'measureText')
              return (text: string) => {
                const font = String(state['font']);
                const advance = (ch: string) =>
                  ready(font) ? (ch === 'W' ? 50 : ch === 'i' ? 6 : 16) : 10;
                const width =
                  Array.from(text).reduce((sum, ch) => sum + advance(ch), 0) +
                  Array.from(text).length *
                    (parseFloat(String(state['letterSpacing'])) || 0);
                const middle = state['textBaseline'] === 'middle';
                return {
                  width,
                  actualBoundingBoxLeft: width / 2 + 3,
                  actualBoundingBoxRight: width / 2 + 5,
                  actualBoundingBoxAscent: middle ? 19 : 26,
                  actualBoundingBoxDescent: middle ? 7 : 0,
                  fontBoundingBoxAscent: middle ? 18 : 25,
                  fontBoundingBoxDescent: middle ? 16 : 9,
                  emHeightAscent: middle ? 19 : 26,
                  emHeightDescent: middle ? 19 : 12,
                  alphabeticBaseline: middle ? -7 : 0,
                };
              };
            if (key === 'fillText' || key === 'strokeText')
              return (text: string, dx: number, dy: number) =>
                paints.push({
                  method: key,
                  text,
                  font: String(state['font']),
                  x: x + Math.cos(angle) * dx - Math.sin(angle) * dy,
                  y: y + Math.sin(angle) * dx + Math.cos(angle) * dy,
                  angle,
                  ready: ready(String(state['font'])),
                  baseline: String(state['textBaseline']),
                });
            if (key === 'getLineDash') return () => [];
            return () => undefined;
          },
          set: (target, key, value) => {
            target[String(key)] = value;
            return true;
          },
        }) as unknown as CanvasRenderingContext2D;
      },
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(
      () => rasterDataUrl,
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(
      (callback, type) => {
        encoded.push(type ?? 'image/png');
        callback(new Blob(['N1 raster'], { type: type ?? 'image/png' }));
      },
    );
    download = vi.fn();
    TestBed.configureTestingModule({
      providers: [{ provide: FileDownload, useValue: { download } }],
    });
    exporter = TestBed.inject(MapImageExporter);
  });

  afterEach(async () => {
    held.release();
    await Promise.allSettled(decoded.map((face) => face.loaded));
    await Promise.allSettled(inFlight);
    TestBed.resetTestingModule();
    base.remove();
    if (originalFonts) Object.defineProperty(document, 'fonts', originalFonts);
    else Reflect.deleteProperty(document, 'fonts');
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  async function until(condition: () => boolean): Promise<void> {
    for (let turn = 0; turn < 200; turn++) {
      if (condition()) return;
      await new Promise<void>((done) => setTimeout(done, 0));
    }
    throw new Error('N1 export did not reach font preparation or completion');
  }

  it('N1 matches every family and style to the shipped face and keeps requested SVG synthesis', async () => {
    for (const [id, regular] of ASSETS)
      for (const bold of [false, true])
        for (const italic of [false, true]) {
          let path: string = regular;
          if (id === 'almendra')
            path = italic ? ALMENDRA_ITALIC : bold ? ALMENDRA_BOLD : regular;
          if (id === 'cinzel-decorative' && bold) path = CINZEL_BOLD;
          const label = fontLabel(id, {
            text: `${id}-${Number(bold)}${Number(italic)}`,
            bold,
            italic,
            halo: false,
          });
          const doc = parseSvg(
            await blobText(await new SvgEncoder().encode(map([label]))),
          );
          const fontRules = rules(doc);
          expect(fontRules, label.text).toHaveLength(1);
          expect(embeddedBytes(fontRules[0]), label.text).toBe(
            (await readFile(resolve('public/fonts', path))).toString('base64'),
          );
          expect(property(fontRules[0], 'font-family')).toBe(
            family(label.font),
          );
          expect(
            property(fontRules[0], 'font-weight', 'normal')
              .replace('normal', '400')
              .replace('bold', '700'),
          ).toBe(path.endsWith('-Bold.ttf') ? '700' : '400');
          expect(property(fontRules[0], 'font-style', 'normal')).toBe(
            path.endsWith('-Italic.ttf') ? 'italic' : 'normal',
          );
          const text = Array.from(doc.querySelectorAll('text')).find(
            (node) => node.textContent === label.text,
          )!;
          expect(text, label.text).toBeDefined();
          expect(
            text.getAttribute('font-family')?.replace(/["']/g, ''),
          ).toContain(family(label.font));
          expect(
            ['bold', '700'].includes(text.getAttribute('font-weight') ?? ''),
          ).toBe(label.bold);
          expect(text.getAttribute('font-style') === 'italic').toBe(
            label.italic,
          );
        }
  });

  it('N1 PNG JPEG and tile exports wait for ready faces and retain the export-start snapshot', async () => {
    waitForDecode = true;
    const live = map([
      fontLabel('almendra', { curve: 90, bold: true, italic: true }),
    ]);
    const privateTiles = snapshotProject(live);
    let completed = 0;
    const operations = [
      new PngEncoder().encode(live),
      new PngEncoder().encode(live, undefined, undefined, {
        format: 'jpeg',
        scale: 1,
      }),
      new TileEncoder()
        .prepareSnapshot(privateTiles, undefined, undefined, {
          format: 'png',
          scale: 1,
          tileSize: 2048,
        })
        .then(async (job) => {
          try {
            return await job.encodeTile(job.grid.tiles[0]);
          } finally {
            job.release();
          }
        }),
    ].map((promise) =>
      promise.then(
        (value) => {
          completed++;
          return { value };
        },
        (error: unknown) => {
          completed++;
          return { error };
        },
      ),
    );
    inFlight.push(...operations);
    await until(() => decoded.length > 0 || completed > 0);
    expect(
      completed,
      'no export completes before the required face decodes',
    ).toBe(0);
    expect(encoded).toEqual([]);
    live.labels[0].text = 'Changed live text';
    live.labels[0].italic = false;
    setProjectLayerHidden(live, 'labels', true);
    held.release();
    const results = await Promise.all(operations);
    for (const result of results)
      expect('error' in result ? String(result.error) : '').toBe('');
    expect(encoded.sort()).toEqual(['image/jpeg', 'image/png', 'image/png']);
    expect(requests.length).toBeGreaterThan(0);
    for (const request of requests)
      expect(request.endsWith(ALMENDRA_ITALIC)).toBe(true);
    const fills = paints.filter((paint) => paint.method === 'fillText');
    expect(fills.map((paint) => paint.text)).toEqual([
      'W',
      'i',
      'W',
      'i',
      'W',
      'i',
    ]);
    for (const paint of fills) {
      expect(paint.ready).toBe(true);
      expect(paint.font).toBe(labelCssFont(privateTiles.labels[0]));
    }
    const strokes = paints.filter((paint) => paint.method === 'strokeText');
    expect(strokes.map((paint) => ({ ...paint, method: 'fillText' }))).toEqual(
      fills,
    );
    const theta = Math.PI / 2;
    const advances = [50 + 2, 6 + 2];
    const radius = advances.reduce((sum, value) => sum + value, 0) / theta;
    let before = 0;
    for (let i = 0; i < advances.length; i++) {
      const phi =
        ((-radius * theta) / 2 + before + (advances[i] - 2) / 2) / radius;
      before += advances[i];
      const baselineOffset = fills[i].baseline === 'alphabetic' ? 7 : 0;
      expect(
        fills[i].x + Math.sin(fills[i].angle) * baselineOffset,
      ).toBeCloseTo(privateTiles.labels[0].x + radius * Math.sin(phi), 5);
      expect(
        fills[i].y - Math.cos(fills[i].angle) * baselineOffset,
      ).toBeCloseTo(
        privateTiles.labels[0].y + radius - radius * Math.cos(phi),
        5,
      );
      expect(fills[i].angle).toBeCloseTo(phi, 5);
    }
  });

  it('N1 embeds only distinct visible faces even after other families have been loaded', async () => {
    await new SvgEncoder().encode(
      map(ASSETS.map(([id]) => fontLabel(id, { halo: false }))),
    );
    const labels = [
      fontLabel('almendra', { text: 'First', halo: false }),
      fontLabel('almendra', { text: 'Second', halo: false }),
      fontLabel('serif', { text: 'System', halo: false }),
    ];
    const doc = parseSvg(
      await blobText(await new SvgEncoder().encode(map(labels))),
    );
    expect(
      Array.from(doc.querySelectorAll('text')).map((node) => node.textContent),
    ).toEqual(labels.map((label) => label.text));
    const used = rules(doc);
    expect(used).toHaveLength(1);
    expect(embeddedBytes(used[0])).toBe(
      (
        await readFile(resolve('public/fonts/almendra/Almendra-Regular.ttf'))
      ).toString('base64'),
    );
    const system = parseSvg(
      await blobText(await new SvgEncoder().encode(map([fontLabel('serif')]))),
    );
    expect(system.querySelector('text')?.textContent).toBe('Wi');
    expect(rules(system)).toEqual([]);
  });

  it('N1 SVG and raster preserve ready curved advances halo positions and measured Canvas baselines', async () => {
    const straight = fontLabel('almendra', {
      text: 'Wi',
      bold: true,
      italic: true,
    });
    const curved = fontLabel('cinzel-decorative', {
      text: 'Wi',
      x: 120,
      y: 130,
      curve: -90,
      bold: true,
      italic: true,
    });
    const project = map([straight, curved]);
    await new PngEncoder().encode(project);
    const raster = paints.slice();
    const doc = parseSvg(
      await blobText(await new SvgEncoder().encode(project)),
    );
    const texts = Array.from(doc.querySelectorAll('text'));
    expect(texts.map((node) => node.textContent)).toEqual(
      raster.map((paint) => paint.text),
    );
    for (let i = 0; i < raster.length; i++) {
      const paint = raster[i];
      const text = texts[i];
      expect(paint.ready).toBe(true);
      expect(text.getAttribute('font-family')?.replace(/["']/g, '')).toContain(
        family(i < 2 ? straight.font : curved.font),
      );
      expect(text.getAttribute('font-style')).toBe('italic');
      expect(['bold', '700']).toContain(text.getAttribute('font-weight'));
      expect(text.getAttribute('fill') === 'none').toBe(
        paint.method === 'strokeText',
      );
      let matrix = [1, 0, 0, 1, 0, 0];
      const transform = text.getAttribute('transform');
      if (transform) {
        const match = /^matrix\(([^)]+)\)$/.exec(transform);
        expect(
          match,
          'SVG text transform can be evaluated in map units',
        ).not.toBeNull();
        matrix = match![1]
          .trim()
          .split(/[\s,]+/)
          .map(Number);
      }
      const baseline = text.getAttribute('dominant-baseline') ?? 'alphabetic';
      // The fixture's em box (25 ascent, 9 descent) has its SVG central baseline 8px
      // above alphabetic; Canvas middle was independently measured 7px above alphabetic.
      const svgBaselineOffset = baseline === 'central' ? (25 - 9) / 2 : 0;
      expect(['central', 'alphabetic', 'auto']).toContain(baseline);
      const localX =
        Number(text.getAttribute('x')) + Number(text.getAttribute('dx') ?? 0);
      const localY =
        Number(text.getAttribute('y')) +
        Number(text.getAttribute('dy') ?? 0) +
        svgBaselineOffset;
      const svgX = matrix[0] * localX + matrix[2] * localY + matrix[4];
      const svgY = matrix[1] * localX + matrix[3] * localY + matrix[5];
      const canvasOffset = paint.baseline === 'middle' ? 7 : 0;
      expect(svgX).toBeCloseTo(
        paint.x - Math.sin(paint.angle) * canvasOffset,
        1,
      );
      expect(svgY).toBeCloseTo(
        paint.y + Math.cos(paint.angle) * canvasOffset,
        1,
      );
      expect(Math.atan2(matrix[1], matrix[0])).toBeCloseTo(paint.angle, 3);
    }
  });

  it('N1 hidden label layers do not fetch wait draw or embed fantasy fonts in any exporter', async () => {
    waitForDecode = true;
    const project = map();
    setProjectLayerHidden(project, 'labels', true);
    await new PngEncoder().encode(project);
    await new PngEncoder().encode(project, undefined, undefined, {
      format: 'jpeg',
      scale: 1,
    });
    const job = await new TileEncoder().prepareSnapshot(
      snapshotProject(project),
      undefined,
      undefined,
      { format: 'png', scale: 1, tileSize: 2048 },
    );
    try {
      await job.encodeTile(job.grid.tiles[0]);
    } finally {
      job.release();
    }
    const svg = parseSvg(
      await blobText(await new SvgEncoder().encode(project)),
    );
    expect(encoded).toEqual(['image/png', 'image/jpeg', 'image/png']);
    expect(
      svg.querySelector('image'),
      'the hidden-label map still exports its terrain',
    ).not.toBeNull();
    expect(requests).toEqual([]);
    expect(paints).toEqual([]);
    expect(rules(svg)).toEqual([]);
  });

  it('N1 read and decode failures use the export error path and never deliver fallback output', async () => {
    const store = new EditorStore();
    store.loadProject(map());
    const before = snapshotProject(store.project);
    readFailure = true;
    await exporter.run(store);
    expect(store.exportStatus()).toMatch(
      /Could not export image:.*(?:font|Almendra)/i,
    );
    expect(download).not.toHaveBeenCalled();
    expect(store.project).toEqual(before);
    readFailure = false;
    decodeFailure = true;
    // A different face avoids imposing a retry policy on a failed resource.
    store.loadProject(map([fontLabel('pirata-one')]));
    store.setExportFormat('svg');
    await exporter.run(store);
    expect(store.exportStatus()).toMatch(
      /Could not export image:.*(?:font|Pirata)/i,
    );
    expect(download).not.toHaveBeenCalled();
    expect(encoded).toEqual([]);
  });

  it('N1 trusted embedded font CSS cannot turn hostile label text into SVG markup or references', async () => {
    const hostile =
      '</style><script>alert(1)</script><style>@font-face{src:url(https://evil.invalid/x)}&"';
    const project = map([
      fontLabel('almendra', { text: hostile, halo: false }),
    ]);
    const doc = parseSvg(
      await blobText(await new SvgEncoder().encode(project)),
    );
    expect(doc.querySelector('text')?.textContent).toBe(hostile);
    const fontRules = rules(doc);
    expect(fontRules).toHaveLength(1);
    expect(embeddedBytes(fontRules[0])).toBe(
      (
        await readFile(resolve('public/fonts/almendra/Almendra-Regular.ttf'))
      ).toString('base64'),
    );
    expect(doc.querySelector('script')).toBeNull();
    for (const node of Array.from(doc.querySelectorAll('*'))) {
      for (const attr of Array.from(node.attributes)) {
        expect(attr.name).not.toMatch(/^on/i);
        if (attr.localName === 'href')
          expect(attr.value).toMatch(
            /^(?:#|data:image\/(?:png|svg\+xml);base64,)/,
          );
      }
    }
    for (const style of Array.from(doc.querySelectorAll('style'))) {
      expect(style.textContent).not.toContain('evil.invalid');
      expect(
        (style.textContent ?? '').replace(/@font-face\s*\{[^}]+\}/g, '').trim(),
      ).toBe('');
    }
    expect(() =>
      svgElement('image', [['href', 'https://evil.invalid/image.png']]),
    ).toThrow();
    expect(() =>
      svgElement('image', [['href', 'data:font/ttf;base64,AAAA']]),
    ).toThrow();
  });

  it('N1 font embedding that exceeds the existing SVG byte limit reports failure without a download', async () => {
    const systemProject = map([fontLabel('serif', { halo: false })]);
    const small = await new SvgEncoder().encode(systemProject);
    const fontBytes = await readFile(
      resolve('public/fonts/almendra/Almendra-Regular.ttf'),
    );
    const fontPayloadSize = fontBytes.toString('base64').length;
    const spare = Math.floor(fontPayloadSize / 2);
    const padding =
      Math.floor((MAX_SVG_EXPORT_BYTES - small.size - spare) / 4) * 4;
    rasterDataUrl = PNG + 'A'.repeat(padding);
    const underLimit = await new SvgEncoder().encode(systemProject);
    expect(underLimit.size).toBeLessThan(MAX_SVG_EXPORT_BYTES);
    expect(underLimit.size + fontPayloadSize).toBeGreaterThan(
      MAX_SVG_EXPORT_BYTES,
    );
    const store = new EditorStore();
    store.loadProject(map([fontLabel('almendra', { halo: false })]));
    store.setExportFormat('svg');
    await exporter.run(store);
    expect(store.exportStatus()).toContain(SVG_TOO_LARGE);
    expect(download).not.toHaveBeenCalled();
  });
});
