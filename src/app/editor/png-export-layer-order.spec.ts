import { TestBed } from '@angular/core/testing';
import { BiomeCode, TerrainCode } from '../map/catalog';
import { ITEM_LAYERS, setProjectLayerOrder } from '../map/layer-order';
import { drawLabels, type LabelContext } from '../map/label-render';
import type { PlacedLabel } from '../map/labels';
import { setProjectLayerHidden } from '../map/layers';
import { compassLayout, frameLayout, projectBorderFrame, projectCompassRose, setProjectBorderFrame, setProjectCompassRose } from '../map/map-decorations';
import { drawCompassRose, drawFrameLines, drawFrameMargin, type DecorationContext } from '../map/map-decorations-render';
import { createMapProject, type MapProject } from '../map/map-project';
import { buildPaperLook } from '../map/paper-look';
import { drawPaths, type PathContext } from '../map/path-render';
import type { PlacedPath } from '../map/paths';
import { buildRegionOutline } from '../map/region-geometry';
import { drawRegion, type RegionContext } from '../map/region-render';
import type { PlacedRegion } from '../map/regions';
import { drawSymbols, type SymbolContext } from '../map/symbol-render';
import type { PlacedSymbol } from '../map/symbols';
import { setProjectTheme, type MapTheme } from '../map/themes';
import { PngEncoder } from './png-export';

/**
 * Export PNG draws paths, symbols and labels in the chosen item layer order (P1 LAYERS L3, AC20 to
 * AC23). A Proxy context records every call and property write. What the encoder must draw after the
 * coastline is computed by running the same pure modules on their own recorders; the six sequences below
 * are written out here from the owner rule (items bottom to top, the compass directly under the topmost
 * item, the margin paper directly under the labels, the frame lines last), not read from the helper.
 * Errors are forced by throwing from the recorded call at a chosen log index. Owner rule 10: no absence
 * assertion runs over a whole log; slices are compared exactly.
 */

type LoggedOp = [string, ...unknown[]];

interface FakeImagePixels {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

interface FakeRecording {
  log: LoggedOp[];
  context: Record<string, unknown>;
}

function recording(throwAt?: number): FakeRecording {
  const log: LoggedOp[] = [];
  let alpha = 1;
  const alphas: number[] = [];
  const context = new Proxy({} as Record<string, unknown>, {
    get(_target, key): unknown {
      const name = String(key);
      if (name === 'globalAlpha') return alpha;
      if (name === 'createLinearGradient') return (...axis: number[]) => {
        const stops: [number, string][] = [];
        const gradient = { axis, stops };
        Object.defineProperty(gradient, 'addColorStop', { value: (offset: number, colour: string) => stops.push([offset, colour]) });
        log.push([name, ...axis]);
        return gradient;
      };
      if (name === 'createImageData') {
        return (w: number, h: number): FakeImagePixels => {
          log.push(['createImageData', w, h]);
          return { data: new Uint8ClampedArray(w * h * 4), width: w, height: h };
        };
      }
      return (...args: unknown[]): void => {
        const index = log.length;
        log.push([name, ...args]);
        if (name === 'save') alphas.push(alpha);
        if (name === 'restore') alpha = alphas.pop() ?? alpha;
        if (throwAt !== undefined && index >= throwAt) throw new Error(`forced failure of ${name} at ${index}`);
      };
    },
    set(_target, key, value): boolean {
      if (key === 'globalAlpha') alpha = Number(value);
      log.push([`set:${String(key)}`, value]);
      return true;
    },
  });
  return { log, context: context as unknown as Record<string, unknown> };
}

function opsOf(draw: (context: Record<string, unknown>) => void): LoggedOp[] {
  const rec = recording();
  draw(rec.context);
  return rec.log;
}

type Id = string;
type Step = 'paths' | 'symbols' | 'labels' | 'regions' | 'compass' | 'margin';

interface OrderCase {
  name: string;
  order: Id[];
  /** The bottom-to-top steps after the coastline, before the frame lines (owner rule, AC7). */
  steps: Step[];
}

const DEFAULT_CASE: OrderCase = {
  name: 'Labels, Symbols, Paths',
  order: ['labels', 'symbols', 'paths', 'regions'],
  steps: ['regions', 'paths', 'symbols', 'compass', 'margin', 'labels'],
};

const OTHER_CASES: OrderCase[] = [
  { name: 'Labels, Paths, Symbols', order: ['labels', 'paths', 'symbols', 'regions'], steps: ['regions', 'symbols', 'paths', 'compass', 'margin', 'labels'] },
  { name: 'Symbols, Labels, Paths', order: ['symbols', 'labels', 'paths', 'regions'], steps: ['regions', 'paths', 'margin', 'labels', 'compass', 'symbols'] },
  { name: 'Symbols, Paths, Labels', order: ['symbols', 'paths', 'labels', 'regions'], steps: ['regions', 'margin', 'labels', 'paths', 'compass', 'symbols'] },
  { name: 'Paths, Labels, Symbols', order: ['paths', 'labels', 'symbols', 'regions'], steps: ['regions', 'symbols', 'margin', 'labels', 'compass', 'paths'] },
  { name: 'Paths, Symbols, Labels', order: ['paths', 'symbols', 'labels', 'regions'], steps: ['regions', 'margin', 'labels', 'symbols', 'compass', 'paths'] },
];

const ALL_CASES: OrderCase[] = [DEFAULT_CASE, ...OTHER_CASES];

const setOrder = setProjectLayerOrder as unknown as (project: MapProject, order: readonly string[]) => void;

const PATHS: PlacedPath[] = [
  { kind: 'river', width: 6, points: [{ x: 10, y: 10 }, { x: 60, y: 60 }, { x: 120, y: 50 }] },
  { kind: 'road', width: 3, points: [{ x: 5, y: 120 }, { x: 150, y: 100 }] },
];
const SYMBOLS: PlacedSymbol[] = [
  { kind: 'castle', x: 80, y: 40, scale: 1 },
  { kind: 'camp', x: 40, y: 90, scale: 1 },
];
const LABELS: PlacedLabel[] = [
  { text: 'Northmere', x: 96, y: 72, size: 12, font: 'serif', bold: false, italic: false, color: 'ink', halo: true, letterSpacing: 0 },
];

interface BuildOptions {
  width?: number;
  height?: number;
  theme: MapTheme;
  order?: Id[];
  frame?: boolean;
  compass?: boolean;
  /** Paths, symbols and labels; default true. */
  content?: boolean;
}

/** An island with a lake on a sea map, with the requested items, settings and item order. */
function build(options: BuildOptions): MapProject {
  const project = createMapProject({ width: options.width ?? 192, height: options.height ?? 144 });
  const put = (col: number, row: number, terrain: number, biome: number): void => {
    project.terrain[row * project.columns + col] = terrain;
    project.biome[row * project.columns + col] = biome;
  };
  for (let row = 3; row <= 12; row++) {
    for (let col = 3; col <= 14; col++) put(col, row, TerrainCode.Land, col < 8 ? BiomeCode.Forest : BiomeCode.Sand);
  }
  put(6, 6, TerrainCode.Water, BiomeCode.None);
  put(7, 6, TerrainCode.Water, BiomeCode.None);
  setProjectTheme(project, options.theme);
  if (options.content !== false) {
    project.paths.push(...PATHS.map((p: PlacedPath) => JSON.parse(JSON.stringify(p)) as PlacedPath));
    project.symbols.push(...SYMBOLS.map((s: PlacedSymbol) => ({ ...s })));
    project.labels.push(...LABELS.map((l: PlacedLabel) => ({ ...l })));
  }
  setProjectBorderFrame(project, options.frame === true);
  setProjectCompassRose(project, options.compass === true);
  if (options.order) setOrder(project, options.order);
  return project;
}

type MarginGrainArg = Parameters<typeof drawFrameMargin>[3];

interface PartsByName {
  paths: LoggedOp[];
  symbols: LoggedOp[];
  labels: LoggedOp[];
  regions: LoggedOp[];
  compass: LoggedOp[];
  margin: LoggedOp[];
  lines: LoggedOp[];
}

/** What the pure modules draw after the coastline, part by part. */
function expectedParts(project: MapProject, theme: MapTheme, hidden: readonly Id[] = []): PartsByName {
  const frameOn = projectBorderFrame(project);
  const frame = frameOn ? frameLayout(project) : null;
  const compass = projectCompassRose(project) ? compassLayout(project, frameOn) : null;
  const look = buildPaperLook(project, theme);
  const grain = (look ? { grain: look.grain } : null) as unknown as MarginGrainArg;
  const regions = (project as unknown as { regions: PlacedRegion[] }).regions;
  return {
    paths: !hidden.includes('paths') && project.paths.length > 0 ? opsOf((c) => Reflect.apply(drawPaths, undefined, [c as unknown as PathContext, project.paths, theme, project])) : [],
    symbols:
      !hidden.includes('symbols') && project.symbols.length > 0 ? opsOf((c) => drawSymbols(c as unknown as SymbolContext, project.symbols, theme)) : [],
    labels: !hidden.includes('labels') && project.labels.length > 0 ? opsOf((c) => drawLabels(c as unknown as LabelContext, project.labels)) : [],
    regions: !hidden.includes('regions') && regions.length > 0 ? opsOf((c) => {
      for (const region of regions) drawRegion(c as unknown as RegionContext, region, buildRegionOutline(region.points), theme);
    }) : [],
    compass: compass ? opsOf((c) => drawCompassRose(c as unknown as DecorationContext, compass, theme)) : [],
    margin: frame ? opsOf((c) => drawFrameMargin(c as unknown as DecorationContext, frame, theme, grain)) : [],
    lines: frame ? opsOf((c) => drawFrameLines(c as unknown as DecorationContext, frame, theme)) : [],
  };
}

function tailFor(parts: PartsByName, steps: readonly Step[]): LoggedOp[] {
  return [...steps.flatMap((step: Step) => parts[step]), ...parts.lines];
}

describe('PngEncoder with an item layer order', () => {
  let encoder: PngEncoder;
  let fake: FakeRecording;
  const pngBlob = new Blob(['png-bytes'], { type: 'image/png' });

  function install(throwAt?: number): void {
    fake = recording(throwAt);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => fake.context) as unknown as HTMLCanvasElement['getContext']);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback) => {
      fake.log.push(['toBlob']);
      callback(pngBlob);
    });
  }

  beforeEach(() => {
    encoder = TestBed.inject(PngEncoder);
    install();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** The calls between putImageData and toBlob. */
  function drawn(): LoggedOp[] {
    const putIndex = fake.log.findIndex((c: LoggedOp) => c[0] === 'putImageData');
    const blobIndex = fake.log.findIndex((c: LoggedOp) => c[0] === 'toBlob');
    return fake.log.slice(putIndex + 1, blobIndex === -1 ? undefined : blobIndex);
  }

  async function drawnFor(project: MapProject): Promise<LoggedOp[]> {
    install();
    await encoder.encode(project);
    return drawn();
  }

  /** How many calls the encoder makes up to and including the coastline: the same project without items or decorations. */
  async function prefixLength(project: MapProject, theme: MapTheme): Promise<number> {
    const bare = build({ width: project.width, height: project.height, theme, content: false });
    install();
    await encoder.encode(bare);
    return fake.log.filter((c: LoggedOp) => c[0] !== 'toBlob').length;
  }

  async function failureOf(project: MapProject, throwAt: number): Promise<string> {
    install(throwAt);
    try {
      await encoder.encode(project);
    } catch (error) {
      return (error as Error).message;
    }
    throw new Error('expected the export to fail');
  }

  /** Checks that the drawn tail of the project equals the pure parts joined in the given steps, after an unchanged prefix. */
  async function expectTail(project: MapProject, theme: MapTheme, steps: readonly Step[], label: string, hidden: readonly Id[] = []): Promise<void> {
    const parts = expectedParts(project, theme, hidden);
    const tail = tailFor(parts, steps);
    const actual = await drawnFor(project);
    if (parts.regions.length > 0) {
      const bare = await drawnFor(build({ width: project.width, height: project.height, theme, content: false }));
      const oldTail = tailFor(parts, steps.filter((step) => step !== 'regions'));
      expect(actual.slice(0, bare.length), `${label} prefix`).toEqual(bare);
      expect(actual.slice(actual.length - oldTail.length), `${label} other item tail`).toEqual(oldTail);
      const regionPart = actual.slice(bare.length, actual.length - oldTail.length);
      const visibleOps = (ops: LoggedOp[]): LoggedOp[] => ops.filter((op) => [
        'moveTo', 'bezierCurveTo', 'closePath', 'fill', 'stroke', 'setLineDash',
        'set:fillStyle', 'set:strokeStyle', 'set:globalAlpha', 'set:lineWidth',
        'set:lineCap', 'set:lineJoin',
      ].includes(op[0]));
      expect(visibleOps(regionPart), `${label} region geometry and paint`).toEqual(visibleOps(parts.regions));
      return;
    }
    expect(actual.length, `${label} length`).toBeGreaterThanOrEqual(tail.length);
    expect(actual.slice(actual.length - tail.length), `${label} tail`).toEqual(tail);
    const bare = await drawnFor(build({ width: project.width, height: project.height, theme, content: false }));
    expect(actual.slice(0, actual.length - tail.length), `${label} prefix`).toEqual(bare);
  }

  describe('the default order', () => {
    it('draws exactly the call sequence of the base for the default order and a different one for another order', async () => {
      for (const theme of ['coloured', 'parchment', 'monochrome'] as MapTheme[]) {
        const project = build({ theme, frame: true, compass: true });
        const parts = expectedParts(project, theme);
        expect(parts.compass.length, theme).toBeGreaterThan(0);
        expect(parts.margin.length, theme).toBeGreaterThan(0);
        await expectTail(project, theme, DEFAULT_CASE.steps, `${theme} default`);
        // An explicit default order is stored nowhere, so it draws the same.
        const explicit = build({ theme, frame: true, compass: true, order: [...DEFAULT_CASE.order] });
        const defaultLog = await drawnFor(project);
        expect(await drawnFor(explicit), theme).toEqual(defaultLog);
        // Anchor: a custom order changes the sequence of this same fixture.
        const custom = build({ theme, frame: true, compass: true, order: ['paths', 'labels', 'symbols'] });
        expect(await drawnFor(custom), theme).not.toEqual(defaultLog);
      }
    });
  });

  describe('each non-default order', () => {
    /** One order: the drawn tail equals the pure parts joined in the owner-rule steps, then the frame lines. */
    async function checkOrder(c: OrderCase): Promise<void> {
      for (const theme of ['coloured', 'parchment'] as MapTheme[]) {
        const project = build({ theme, frame: true, compass: true, order: c.order });
        const parts = expectedParts(project, theme);
        for (const step of c.steps.filter((step) => step !== 'regions')) expect(parts[step].length, `${theme} ${step}`).toBeGreaterThan(0);
        await expectTail(project, theme, c.steps, `${theme} ${c.name}`);
      }
    }

    it('draws symbols, paths, compass, margin, labels, then the frame lines, for the order Labels, Paths, Symbols', async () => {
      await checkOrder(OTHER_CASES[0]);
    });

    it('draws paths, margin, labels, compass, symbols, then the frame lines, for the order Symbols, Labels, Paths', async () => {
      await checkOrder(OTHER_CASES[1]);
    });

    it('draws margin, labels, paths, compass, symbols, then the frame lines, for the order Symbols, Paths, Labels', async () => {
      await checkOrder(OTHER_CASES[2]);
    });

    it('draws symbols, margin, labels, compass, paths, then the frame lines, for the order Paths, Labels, Symbols', async () => {
      await checkOrder(OTHER_CASES[3]);
    });

    it('draws margin, labels, symbols, compass, paths, then the frame lines, for the order Paths, Symbols, Labels', async () => {
      await checkOrder(OTHER_CASES[4]);
    });
  });

  describe('hidden layers, decorations off and small maps', () => {
    it('skips a hidden item layer at its step under every order while the compass and the margin stay at their rule positions', async () => {
      for (const c of ALL_CASES) {
        for (const layer of ITEM_LAYERS) {
          const project = build({ theme: 'coloured', frame: true, compass: true, order: c.order });
          Object.assign(project, { regions: [{
            kind: 'kingdom', color: 'violet', borderStyle: 'dashed',
            points: [{ x: 20, y: 20 }, { x: 140, y: 20 }, { x: 80, y: 100 }],
          } satisfies PlacedRegion] });
          if (layer === 'resources' || layer === 'crests') {
            // The same project without the resource (or crest) is the reference for a hidden layer.
            const without = await drawnFor(project);
            project.symbols.push(layer === 'resources'
              ? { kind: 'resource-gold', x: 120, y: 60, scale: 1 }
              : { kind: 'crest-tower', x: 120, y: 60, scale: 1, opacity: 0.5 });
            expect(await drawnFor(project), `${c.name} visible ${layer}`).not.toEqual(without);
            setProjectLayerHidden(project, layer, true);
            expect(await drawnFor(project), `${c.name} hidden ${layer}`).toEqual(without);
            continue;
          }
          const visibleParts = expectedParts(project, 'coloured');
          expect(visibleParts[layer].length, `${c.name} visible ${layer}`).toBeGreaterThan(0);
          await expectTail(project, 'coloured', c.steps, `${c.name} visible ${layer}`);
          setProjectLayerHidden(project, layer, true);
          const parts = expectedParts(project, 'coloured', [layer]);
          expect(parts[layer as Step], `${c.name} hidden ${layer}`).toEqual([]);
          expect(parts.compass.length).toBeGreaterThan(0);
          expect(parts.margin.length).toBeGreaterThan(0);
          await expectTail(project, 'coloured', c.steps, `${c.name} hidden ${layer}`, [layer]);
        }
      }
    });

    it('draws only the items, in the chosen order, when the compass and the frame are off', async () => {
      for (const c of ALL_CASES) {
        const project = build({ theme: 'coloured', order: c.order });
        await expectTail(project, 'coloured', c.steps, `${c.name} decorations off`);
      }
      // Anchor: the order really changes the call sequence of the same fixture.
      const a = await drawnFor(build({ theme: 'coloured', order: ['labels', 'symbols', 'paths'] }));
      const b = await drawnFor(build({ theme: 'coloured', order: ['paths', 'labels', 'symbols'] }));
      expect(a).not.toEqual(b);
    });

    it('draws only the items on a map under 128 units, whatever the order, with both decorations on', async () => {
      for (const c of ALL_CASES) {
        const project = build({ width: 96, height: 96, theme: 'coloured', frame: true, compass: true, order: c.order });
        const parts = expectedParts(project, 'coloured');
        expect(parts.compass, c.name).toEqual([]);
        expect(parts.margin, c.name).toEqual([]);
        await expectTail(project, 'coloured', c.steps, `${c.name} small map`);
      }
      const a = await drawnFor(build({ width: 96, height: 96, theme: 'coloured', frame: true, compass: true, order: ['labels', 'symbols', 'paths'] }));
      const b = await drawnFor(build({ width: 96, height: 96, theme: 'coloured', frame: true, compass: true, order: ['paths', 'symbols', 'labels'] }));
      expect(a).not.toEqual(b);
    });
  });

  describe('errors', () => {
    const MESSAGES: Record<Step | 'lines', string> = {
      paths: 'the paths could not be drawn',
      symbols: 'the symbols could not be drawn',
      labels: 'the labels could not be drawn',
      regions: 'the regions could not be drawn',
      compass: 'the compass rose could not be drawn',
      margin: 'the border frame could not be drawn',
      lines: 'the border frame could not be drawn',
    };

    it('keeps each step its own error text under every order, with the failure forced at the first call of that step', async () => {
      for (const c of ALL_CASES) {
        const project = build({ theme: 'coloured', frame: true, compass: true, order: c.order });
        const parts = expectedParts(project, 'coloured');
        const base = await prefixLength(project, 'coloured');
        let offset = 0;
        for (const step of [...c.steps, 'lines'] as Array<Step | 'lines'>) {
          if (step === 'regions' && parts.regions.length === 0) continue;
          const message = await failureOf(project, base + offset);
          expect(message, `${c.name} ${step}`).toBe(MESSAGES[step]);
          offset += parts[step].length;
        }
        // Anchor: without a forced failure the same project encodes.
        install();
        await expect(encoder.encode(project)).resolves.toBe(pngBlob);
      }
    });
  });
});
