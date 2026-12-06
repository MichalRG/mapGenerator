/// <reference types="node" />
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { buildBiomeTextureTiles } from '../map/biome-textures';
import { BiomeCode, TerrainCode } from '../map/catalog';
import { buildCoastlineLayers, countCoastalCells } from '../map/coastline-cap';
import { createMapProject, type MapProject } from '../map/map-project';
import { renderMapImage } from '../map/raster-renderer';
import { SYMBOL_DESIGN_SIZE } from '../map/symbols';
import { SvgRecordingContext } from '../map/svg-recording-context';
import { SvgDocumentWriter } from '../map/svg-writer';
import { setProjectTheme, type MapTheme } from '../map/themes';
import { EditorStore } from './editor-store';
import {
  buildMapLayers,
  drawMapLayers,
  exportVisibility,
  loadTextures,
  PngEncoder,
  type MapLayersContext,
} from './png-export';
import { SvgEncoder } from './svg-encoder';
import { TileEncoder } from './tile-encoder';

const tinted = 'parchment-tinted' as MapTheme;
const seam = 2048;
const png =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j8n8AAAAASUVORK5CYII=';
const icon = document.createElement('img');
const iconSource = { load: async () => ({ image: icon, width: 1, height: 1 }) };
const digest = (value: string | Uint8ClampedArray) =>
  createHash('sha256').update(value).digest('hex');

function mixed(theme: MapTheme): MapProject {
  const p = createMapProject({
    width: seam + SYMBOL_DESIGN_SIZE * 4,
    height: SYMBOL_DESIGN_SIZE * 4,
  });
  setProjectTheme(p, theme);
  for (let row = 0; row < p.rows; row++)
    for (let col = 0; col < p.columns; col++) {
      const index = row * p.columns + col;
      if (col * p.cellSize < seam) {
        p.terrain[index] = TerrainCode.Land;
        p.biome[index] = row % 2 ? BiomeCode.Forest : BiomeCode.Sand;
      }
    }
  p.assets = [{ id: 'icon', name: 'Inline PNG', data: png }];
  p.symbols = [
    {
      kind: 'conifer',
      x: seam,
      y: 110,
      scale: 1.25,
      rotation: 15,
      mirror: true,
      shade: -0.2,
    },
    { kind: 'castle', x: seam + 8, y: 100, scale: 1 },
    { kind: 'blended-peak', x: seam - 8, y: 95, scale: 1.5, shade: 0.2 },
    { kind: 'sea-serpent', x: seam + 90, y: 140, scale: 1 },
    {
      kind: 'custom',
      asset: 'icon',
      x: seam - 80,
      y: 155,
      scale: 0.75,
      rotation: 20,
      mirror: true,
      shade: 0.5,
    },
  ];
  p.paths = [
    {
      kind: 'river',
      width: 12,
      geometry: 'linear',
      points: [
        { x: seam - 120, y: 190 },
        { x: seam + 140, y: 190 },
      ],
    },
    {
      kind: 'road',
      width: 4,
      points: [
        { x: seam - 120, y: 50 },
        { x: seam + 140, y: 50 },
      ],
    },
    {
      kind: 'sea-route',
      width: 3,
      color: '#1269c7',
      points: [
        { x: seam - 120, y: 220 },
        { x: seam + 140, y: 220 },
      ],
    },
    {
      kind: 'river',
      width: 8,
      color: '#b24f91',
      points: [
        { x: seam - 120, y: 240 },
        { x: seam + 140, y: 240 },
      ],
    },
  ];
  p.regions = [
    {
      kind: 'region',
      color: 'violet',
      borderStyle: 'dashed',
      points: [
        { x: seam - 100, y: 30 },
        { x: seam + 100, y: 30 },
        { x: seam + 100, y: 170 },
      ],
    },
    {
      kind: 'province',
      color: 'gold',
      borderStyle: 'solid',
      fillColor: '#1269c7',
      borderColor: '#e53572',
      points: [
        { x: seam - 90, y: 60 },
        { x: seam + 90, y: 60 },
        { x: seam + 90, y: 180 },
      ],
    },
  ];
  p.labels = [0, 40].map((curve) => ({
    text: 'Northmere',
    x: seam,
    y: 30 + curve,
    size: 16,
    font: 'serif',
    bold: false,
    italic: false,
    color: 'red',
    halo: true,
    letterSpacing: 1,
    curve,
  }));
  return p;
}

function raster(p: MapProject, theme: MapTheme) {
  const buffer = {
    width: p.width,
    height: p.height,
    data: new Uint8ClampedArray(p.width * p.height * 4),
  };
  renderMapImage(p, buffer, theme);
  return buffer.data;
}

function vector(
  p: MapProject,
  theme: MapTheme,
  loaded: Awaited<ReturnType<typeof loadTextures>> = null,
) {
  const writer = new SvgDocumentWriter(p.width, p.height, 'TH2 fixed scene');
  const ctx = new SvgRecordingContext(
    writer,
    (image) => (image === icon ? { href: png, width: 1, height: 1 } : null),
    (text) => Array.from(text).length * 10,
  );
  drawMapLayers(ctx as unknown as MapLayersContext, {
    project: p,
    theme,
    ...exportVisibility(p),
    lookup: () => ({ image: icon, width: 1, height: 1 }),
    loaded,
    ...buildMapLayers(p, theme),
  });
  return writer.finish().join('');
}

function blobText(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Cannot read recorded export'));
    reader.readAsText(blob);
  });
}

function itemPaints(text: string) {
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
  expect(doc.querySelector('parsererror')).toBeNull();
  const referenced = (value: string) => {
    const id = /^url\(#([^)]+)\)$/.exec(value)?.[1];
    if (!id) return value;
    const definition = doc.getElementById(id);
    expect(definition, 'referenced paint or filter exists').not.toBeNull();
    const copy = definition!.cloneNode(true) as Element;
    copy.removeAttribute('id');
    return copy.outerHTML;
  };
  return [...doc.querySelectorAll('path, text, use')]
    .filter((el) => {
      if (el.closest('defs')) return false;
      if (el.localName !== 'use') return true;
      const id = el.getAttribute('xlink:href')?.slice(1);
      return id && doc.getElementById(id)?.getAttribute('xlink:href') === png;
    })
    .map((el) => [
      el.localName,
      el.textContent,
      [...el.attributes]
        .filter((a) => a.name !== 'id')
        .map((a) => [
          a.name,
          a.name === 'xlink:href' ? png : referenced(a.value),
        ]),
    ]);
}

// Captured on 688d2b20537334ee3c3f5d6b660c482b5d7fdc5c with Node 20.19.4.
// Raster references are real RGBA; vector references use deterministic 10-unit text advances.
// Neither these vectors nor the recording encoder below are native PNG-byte evidence.
const frozen = {
  coloured: {
    raster: 'f36dd7811c9b394dd15a4b6c72718dbd9f94804809ca71eb462fc21cb5d8eb73',
    vector: 'a40ff6eaa87db0e1a643df39c1113c13bb31775d546a4434098a2e2f13bdfe65',
  },
  parchment: {
    raster: 'db7c79d7a88f3c7e016dcb0f8f7723725e7e0d8583911d268a5f62a69850053a',
    vector: 'a881661e06219a79db282057ff966febb66c53c05e3b240bc72a3190b7699be0',
  },
  monochrome: {
    raster: '76f530ea035094c64b0a759cc82d34d5bbc54bb3bb45a81cf9703da66968ff5b',
    vector: 'bce836ed30fba128149df823f68ba373c26c0c37f61d31026f8d818051919418',
  },
};

interface NativeOutput {
  rgba: string;
  png: string;
  svg: string;
  tiles: { name: string; x: number; y: number; digest: string }[];
}

// Captured from unchanged production source at 688d2b20537334ee3c3f5d6b660c482b5d7fdc5c:
// macOS, Chrome 158 (captured on 158.0.8127.89, still exact on .108), Node 20.19.4, 1x Canvas, bundled Uncial Antiqua.
// RGBA includes native text, translucent Custom image and all shared map layers.
// PNG/SVG and named PNG tiles come from the real encoders, without Canvas mocks or ZIP dates.
const nativeFrozen: Record<
  'coloured' | 'parchment' | 'monochrome',
  NativeOutput
> = {
  coloured: {
    rgba: '8b54380f7e29fa6bef30710e4039942018c61550821d6b998c1239f7d068c10c',
    png: '5304f16bdbfbb117e0cd355fd889ad266dfe77a4b7c76a00d26168a876e653ac',
    svg: '2773ab8889f776706c51be136be887106bbac814f7953e6efe0dd5b5506ffc64',
    tiles: [
      {
        name: 'untitled-map-r1c1.png',
        x: 0,
        y: 0,
        digest:
          'e7eb9088e02ffd83a43cb6dfcbeb0b2940cb923d587ec5692f04903648aee573',
      },
      {
        name: 'untitled-map-r1c2.png',
        x: 2048,
        y: 0,
        digest:
          '5d44065fcdee095113ac66a0dc041a6bd930d2f990c5ab7c7f16d9ea6be858a2',
      },
    ],
  },
  parchment: {
    rgba: '3873fbb1d044bf05234219a9c44ee1ef56aad57392f0cb8487b4deefa2f105fd',
    png: '5a65adb20af3b8bd83990630abf669e344608a0f9cf7e626afd62079963855f8',
    svg: '05a8a0d392e1541cc461cbb89f4bb14f36db332ae4d009392e08b2c3ed2253b2',
    tiles: [
      {
        name: 'untitled-map-r1c1.png',
        x: 0,
        y: 0,
        digest:
          'ec29efefcce92a8f103d923720ead1e98684e481834ff42e917b70dc017b9e72',
      },
      {
        name: 'untitled-map-r1c2.png',
        x: 2048,
        y: 0,
        digest:
          'f8ca681f9a5cc8b0299d85448554133f4f9f13517de706c471828b540d82c7fd',
      },
    ],
  },
  monochrome: {
    rgba: 'aac05a60a025fa7b98becb76f1f8569d28f48737b4d256d1ed71f967f8ceaa9e',
    png: 'fbad3b2e14a0374d640db4d629c6c2b1a7db282030636d9a0c8de00987ad86da',
    svg: 'de071bd834b7871833df3b0fcccdfdd4bb5b26fbd5c1ff916c9705b63ab44c73',
    tiles: [
      {
        name: 'untitled-map-r1c1.png',
        x: 0,
        y: 0,
        digest:
          '8c7aae40f25ec3a36d394db3aab69c8495a3fd03717077f67ddd0e887bd41bfa',
      },
      {
        name: 'untitled-map-r1c2.png',
        x: 2048,
        y: 0,
        digest:
          'f1ee69907ce921ef3454868f59fcf6a8c11922e6c785c071816d77e75c0cac08',
      },
    ],
  },
};

async function nativeOutputs(): Promise<{
  browser: string;
  platform: string;
  font: string;
  before: Record<string, NativeOutput>;
  after: Record<string, NativeOutput>;
  recordsUnchanged: boolean;
}> {
  const root = process.cwd();
  const fixture = mixed('coloured');
  fixture.labels.forEach((label) => {
    label.font = 'uncial-antiqua';
  });
  const font = await readFile(
    resolve(root, 'public/fonts/uncialantiqua/UncialAntiqua-Regular.ttf'),
  );
  const execute = promisify(execFile);
  const options = {
    stdin: {
      resolveDir: root,
      sourcefile: 'th2-native-inline.ts',
      contents: `
        import '@angular/compiler';
        import { createMapProject } from './src/app/map/map-project';
        import { TerrainCode, BiomeCode } from './src/app/map/catalog';
        import { SYMBOL_DESIGN_SIZE } from './src/app/map/symbols';
        import { setProjectTheme } from './src/app/map/themes';
        import { EditorStore } from './src/app/editor/editor-store';
        import { PngEncoder, buildMapLayers, drawMapLayers, exportVisibility,
          renderRasterScratch, releaseCanvas } from './src/app/editor/png-export';
        import { SvgEncoder } from './src/app/editor/svg-encoder';
        import { TileEncoder } from './src/app/editor/tile-encoder';
        import { tileFileName } from './src/app/map/export-tiles';
        import { prepareExportLabelFonts } from './src/app/editor/label-fonts';
        const seam = ${seam};
        const png = ${JSON.stringify(png)};
        const fixture = ${JSON.stringify({
          ...fixture,
          terrain: Array.from(fixture.terrain),
          biome: Array.from(fixture.biome),
        })};
        function mixed(theme) {
          const p = createMapProject({ width: fixture.width, height: fixture.height });
          p.terrain.set(fixture.terrain);
          p.biome.set(fixture.biome);
          for (const key of ['settings', 'assets', 'symbols', 'paths', 'regions', 'labels'])
            p[key] = structuredClone(fixture[key]);
          setProjectTheme(p, theme);
          return p;
        }
        const hash = async bytes => Array.from(new Uint8Array(await crypto.subtle.digest(
          'SHA-256', bytes))).map(x => x.toString(16).padStart(2, '0')).join('');
        const image = new Image();
        image.src = png;
        await image.decode();
        const icons = { load: async () => ({ image, width: 1, height: 1 }) };
        async function output(p) {
          await prepareExportLabelFonts(p);
          const theme = p.settings.theme || 'coloured';
          const { visibility } = exportVisibility(p);
          const canvas = renderRasterScratch(p, theme, visibility);
          let rgba;
          try {
            const ctx = canvas.getContext('2d');
            drawMapLayers(ctx, { project: p, theme, visibility,
              lookup: () => ({ image, width: 1, height: 1 }), loaded: null,
              ...buildMapLayers(p, theme) });
            rgba = await hash(ctx.getImageData(0, 0, p.width, p.height).data);
          } finally { releaseCanvas(canvas); }
          const full = await new PngEncoder().encode(p, icons);
          const svg = await new SvgEncoder().encode(p, icons);
          const job = await new TileEncoder().prepareSnapshot(p, icons, undefined,
            { format: 'png', scale: 1, tileSize: seam });
          const tiles = [];
          try {
            for (const tile of job.grid.tiles) {
              tiles.push({ name: tileFileName(p.settings.name, 'png', 1,
                tile.row, tile.column, job.grid.rows, job.grid.columns),
                x: tile.x, y: tile.y,
                digest: await hash(await (await job.encodeTile(tile)).arrayBuffer()) });
            }
          } finally { job.release(); }
          return { rgba, png: await hash(await full.arrayBuffer()),
            svg: await hash(await svg.arrayBuffer()), tiles };
        }
        window.th2Native = async () => {
          const before = {}, after = {};
          let recordsUnchanged = true;
          for (const theme of ['coloured', 'parchment', 'monochrome']) {
            const p = mixed(theme);
            const records = JSON.stringify([p.symbols, p.paths, p.regions, p.labels]);
            before[theme] = await output(p);
            const store = new EditorStore();
            store.loadProject(p);
            // At RED the base does not recognize TH2; registration has its own failing test.
            // Running its painters still exposes any cache contamination once TH2 exists.
            store.setTheme('parchment-tinted');
            await output(mixed('parchment-tinted'));
            store.setTheme(theme);
            after[theme] = await output(p);
            recordsUnchanged &&= records === JSON.stringify(
              [p.symbols, p.paths, p.regions, p.labels]);
          }
          const font = await hash(await (await fetch(
            '/fonts/uncialantiqua/UncialAntiqua-Regular.ttf')).arrayBuffer());
          return { platform: navigator.platform, font, before, after, recordsUnchanged };
        };
      `,
    },
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'browser',
    target: 'chrome145',
    tsconfig: resolve(root, 'tsconfig.app.json'),
  };
  // Run the installed bundler in Node's realm, not jsdom's incompatible typed-array realm.
  const { stdout: script } = await execute(
    process.execPath,
    [
      '-e',
      "require('esbuild').build(JSON.parse(process.argv[1])).then(r => process.stdout.write(r.outputFiles[0].text)).catch(e => { console.error(e); process.exitCode = 1; });",
      JSON.stringify(options),
    ],
    { cwd: root, maxBuffer: 16 * 1024 * 1024, timeout: 30_000 },
  );
  const server = createServer((request, response) => {
    if (request.url === '/fonts/uncialantiqua/UncialAntiqua-Regular.ttf') {
      response.setHeader('Content-Type', 'font/ttf');
      response.end(font);
    } else if (request.url === '/harness.js') {
      response.setHeader('Content-Type', 'text/javascript');
      response.end(script);
    } else {
      response.setHeader('Content-Type', 'text/html');
      response.end(
        '<!doctype html><script type="module" src="/harness.js"></script>',
      );
    }
  });
  const work = await mkdtemp(join(tmpdir(), 'fmg-th2-native-'));
  const session = `th2-native-${process.pid}`;
  const cli = async (...args: string[]) =>
    (
      await execute('playwright-cli', [`-s=${session}`, '--raw', ...args], {
        cwd: work,
        timeout: 120_000,
        maxBuffer: 4 * 1024 * 1024,
      }).catch((error: Error & { stdout?: string; stderr?: string }) => {
        throw new Error(
          `Native browser harness failed: ${error.stdout || error.stderr || error.message}`,
        );
      })
    ).stdout;
  let opened = false;
  try {
    await new Promise<void>((done, fail) => {
      server.once('error', fail);
      server.listen(0, '127.0.0.1', done);
    });
    const address = server.address();
    if (!address || typeof address === 'string')
      throw new Error('Native harness has no port');
    await cli('open', `http://127.0.0.1:${address.port}`);
    opened = true;
    const text = await cli(
      'run-code',
      `async page => {
      await page.waitForFunction(() => typeof window.th2Native === 'function');
      const result = await page.evaluate(() => window.th2Native());
      return { browser: page.context().browser().version(), ...result };
    }`,
    );
    return JSON.parse(text.trim());
  } finally {
    try {
      if (opened) await cli('close');
    } finally {
      await new Promise<void>((done, fail) =>
        server.close((error) => (error ? fail(error) : done())),
      );
      await rm(work, { recursive: true, force: true });
    }
  }
}

describe('TH2 ground and output boundaries', () => {
  afterEach(() => vi.restoreAllMocks());

  it('TH2 ground textures soft coast decorations visibility and capped fallback match Parchment without enabling options', async () => {
    const p = mixed('parchment');
    p.symbols = [];
    p.paths = [];
    p.labels = [];
    p.regions = [];
    delete p.assets;
    for (const settings of [
      {},
      { softCoast: true as const },
      { borderFrame: true as const, compassRose: true as const },
      { hiddenLayers: ['land'] as ['land'] },
      { hiddenLayers: ['water'] as ['water'] },
    ]) {
      p.settings = { name: 'Ground', theme: 'parchment', ...settings };
      const before = JSON.stringify(p.settings);
      expect(digest(raster(p, tinted))).toBe(digest(raster(p, 'parchment')));
      expect(digest(JSON.stringify(buildMapLayers(p, tinted)))).toBe(
        digest(JSON.stringify(buildMapLayers(p, 'parchment'))),
      );
      expect(digest(vector(p, tinted))).toBe(digest(vector(p, 'parchment')));
      expect(JSON.stringify(p.settings)).toBe(before);
    }
    for (const variant of [1, 2, 3] as const) {
      const actual = buildBiomeTextureTiles(tinted, variant),
        ink = buildBiomeTextureTiles('parchment', variant);
      expect([...actual.keys()]).toEqual([...ink.keys()]);
      for (const [code, tile] of actual) {
        const reference = ink.get(code)!;
        expect([tile.width, tile.height, digest(tile.data)]).toEqual([
          reference.width,
          reference.height,
          digest(reference.data),
        ]);
      }
    }
    const count = countCoastalCells(p);
    expect(count).toBeGreaterThan(0);
    expect(buildCoastlineLayers(p, tinted, undefined, count - 1)).toEqual(
      buildCoastlineLayers(p, 'parchment', undefined, count - 1),
    );
    expect(buildCoastlineLayers(p, tinted, undefined, count - 1).capped).toBe(
      true,
    );
    p.settings = {
      name: 'Imported ground',
      theme: 'parchment',
      borderFrame: true,
    };
    p.textures = {
      land: { name: 'Land PNG', data: png },
      sea: { name: 'Sea PNG', data: png },
    };
    const source = { load: async () => ({ image: icon, width: 1, height: 1 }) };
    const ink = await loadTextures(p, 'parchment', source);
    const actual = await loadTextures(p, tinted, source);
    expect(actual, 'both imported textures remain eligible').toEqual(ink);
    expect(actual?.land).toBeDefined();
    expect(actual?.sea).toBeDefined();
    expect(digest(vector(p, tinted, actual))).toBe(
      digest(vector(p, 'parchment', ink)),
    );
  });

  it('TH2 mixed PNG tile and SVG encoder recordings agree at a populated actual tile seam', async () => {
    const p = mixed(tinted);
    // Ground has its independent coverage above. Hide it here to compare item paint without
    // confusing SVG's embedded grain tile with PNG's individual grain speckles.
    p.settings.hiddenLayers = ['land', 'water'];
    const references = JSON.stringify([
      p.symbols,
      p.paths,
      p.regions,
      p.labels,
    ]);
    const captures = new Map<
      HTMLCanvasElement,
      { writer: SvgDocumentWriter; translations: number[][] }
    >();
    let origin = 0;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      function (this: HTMLCanvasElement) {
        let capture = captures.get(this);
        if (!capture) {
          capture = {
            writer: new SvgDocumentWriter(
              p.width,
              p.height,
              'Recorded encoder',
            ),
            translations: [],
          };
          captures.set(this, capture);
        }
        const ctx = new SvgRecordingContext(
          capture.writer,
          (image) =>
            image === icon ? { href: png, width: 1, height: 1 } : null,
          (text) => Array.from(text).length * 10,
        );
        ctx.translate(origin, 0);
        const target = ctx;
        return new Proxy(target, {
          get(object, key) {
            if (key === 'createImageData')
              return (width: number, height: number) => ({
                width,
                height,
                colorSpace: 'srgb',
                data: new Uint8ClampedArray(width * height * 4),
              });
            if (key === 'putImageData') return () => {};
            if (key === 'drawImage')
              return (image: CanvasImageSource, ...args: number[]) => {
                if (image === icon) ctx.drawImage(image, ...args);
              };
            if (key === 'translate')
              return (x: number, y: number) => {
                capture!.translations.push([x, y]);
                ctx.translate(x, y);
              };
            const value = Reflect.get(object, key, object);
            return typeof value === 'function' ? value.bind(object) : value;
          },
          set(object, key, value) {
            return Reflect.set(object, key, value, object);
          },
        }) as unknown as CanvasRenderingContext2D;
      } as unknown as HTMLCanvasElement['getContext'],
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(
      function (this: HTMLCanvasElement, callback) {
        const capture = captures.get(this);
        if (!capture) throw new Error('Unrecorded export canvas');
        callback(
          new Blob([capture.writer.finish().join('')], { type: 'text/plain' }),
        );
      },
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(
      'data:image/png;base64,AA==',
    );
    const full = await blobText(await new PngEncoder().encode(p, iconSource));
    const expected = itemPaints(full);
    expect(expected.length).toBeGreaterThan(0);
    expect(full).toContain('#1269c7');
    expect(full).toContain('#e53572');
    const job = await new TileEncoder().prepareSnapshot(
      p,
      iconSource,
      undefined,
      { format: 'png', scale: 1, tileSize: seam },
    );
    expect(job.grid.tiles.map((t) => t.x)).toEqual([0, seam]);
    try {
      for (const tile of job.grid.tiles) {
        origin = tile.x;
        const before = new Set(captures.keys());
        const text = await blobText(await job.encodeTile(tile));
        expect(itemPaints(text)).toEqual(expected);
        const output = [...captures].find(
          ([canvas]) => !before.has(canvas),
        )![1];
        expect(output.translations[0]).toEqual([-tile.x, -tile.y]);
      }
    } finally {
      job.release();
      origin = 0;
    }
    const svg = await blobText(await new SvgEncoder().encode(p, iconSource));
    expect(itemPaints(svg)).toEqual(expected);
    const crossing = p.symbols[0];
    expect(crossing.x - (SYMBOL_DESIGN_SIZE * crossing.scale) / 2).toBeLessThan(
      seam,
    );
    expect(
      crossing.x + (SYMBOL_DESIGN_SIZE * crossing.scale) / 2,
    ).toBeGreaterThan(seam);
    expect(JSON.stringify([p.symbols, p.paths, p.regions, p.labels])).toBe(
      references,
    );
  });

  it('TH2 legacy themes retain frozen raster and deterministic vector bytes after switching through tinted', () => {
    const themes = ['coloured', 'parchment', 'monochrome'] as const;
    for (const theme of themes) {
      const p = mixed(theme);
      const actual = {
        raster: digest(raster(p, theme)),
        vector: digest(vector(p, theme)),
      };
      expect(actual).toEqual(frozen[theme]);
    }
    for (const theme of themes) {
      const p = mixed(theme);
      const records = JSON.stringify([p.symbols, p.paths, p.regions, p.labels]);
      const store = new EditorStore();
      store.loadProject(p);
      expect(store.setTheme(tinted)).toBe(true);
      vector(p, tinted);
      expect(store.setTheme(theme)).toBe(true);
      expect({
        raster: digest(raster(p, theme)),
        vector: digest(vector(p, theme)),
      }).toEqual(frozen[theme]);
      expect(JSON.stringify([p.symbols, p.paths, p.regions, p.labels])).toBe(
        records,
      );
    }
  });

  it('TH2 legacy mixed scenes retain fixed native RGBA PNG SVG and named tile payloads after switching through tinted', async () => {
    const actual = await nativeOutputs();
    // Patch releases keep these pixels; a new major may legitimately re-render text.
    expect(actual.browser.split('.')[0]).toBe('158');
    expect(actual.platform).toBe('MacIntel');
    expect(actual.font).toBe(
      '33a5128b59d1c95d4f3788164f4ab3a1196f0a982263cb2cd278c47418366766',
    );
    expect(actual.before).toEqual(nativeFrozen);
    expect(actual.after).toEqual(nativeFrozen);
    expect(actual.recordsUnchanged).toBe(true);
    for (const output of Object.values(actual.before)) {
      expect(output.tiles.map((tile) => tile.x)).toEqual([0, seam]);
      expect(output.tiles.map((tile) => tile.y)).toEqual([0, 0]);
    }
  }, 120_000);
});
