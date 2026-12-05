import { TestBed } from '@angular/core/testing';
import { BiomeCode, TerrainCode } from '../map/catalog';
import type { Point } from '../map/coordinates';
import { createMapProject } from '../map/map-project';
import { parseProjectFile, serializeProject } from '../map/project-file';
import { SYMBOL_CATEGORIES } from '../map/symbol-categories';
import { MAX_SYMBOLS, type PlacedSymbol } from '../map/symbols';
import { EditorStore, SYMBOL_PLACEMENT_SEED_SOURCE } from './editor-store';
import type { GenerationClient } from './generation-client';
import { PngEncoder } from './png-export';
import { SvgEncoder } from './svg-encoder';

interface Options {
  size: boolean;
  rotation: boolean;
  mirror: boolean;
  variant: boolean;
}
type R2Editor = EditorStore & {
  symbolRandomisation(): Readonly<Options>;
  setSymbolRandomisation(effect: keyof Options, enabled: boolean): void;
};
const off: Options = {
  size: false,
  rotation: false,
  mirror: false,
  variant: false,
};
const mixed: Options = {
  size: true,
  rotation: false,
  mirror: true,
  variant: false,
};
const all: Options = {
  size: true,
  rotation: true,
  mirror: true,
  variant: true,
};
const effects = ['size', 'rotation', 'mirror', 'variant'] as const;
const point = { x: 128, y: 128 };
const end = { x: 384, y: 256 };
const iconData =
  'data:image/svg+xml;base64,' +
  btoa(
    '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="4"><path d="M0 0L8 4L0 4Z"/></svg>',
  );

function editor(mode: 'single' | 'scatter' = 'single'): R2Editor {
  const store = TestBed.runInInjectionContext(
    () => new EditorStore(),
  ) as R2Editor;
  const map = createMapProject({ width: 512, height: 512 });
  map.terrain.fill(TerrainCode.Land);
  map.biome.fill(BiomeCode.Forest);
  store.loadProject(map);
  store.selectTool('place-symbol');
  store.selectSymbolKind('conifer');
  store.setSymbolScale(1.35);
  store.setSymbolPlacementMode(mode);
  store.setScatterRadius(4);
  store.setScatterDensity(1);
  return store;
}

function configure(store: R2Editor, options: Options): void {
  expect(
    typeof store.symbolRandomisation,
    'R2 exposes a four-effect preference snapshot',
  ).toBe('function');
  expect(
    typeof store.setSymbolRandomisation,
    'R2 allows independent effect changes',
  ).toBe('function');
  for (const effect of effects)
    store.setSymbolRandomisation(effect, options[effect]);
  expect(store.symbolRandomisation()).toEqual(options);
}

function place(store: R2Editor, at = point): PlacedSymbol[] {
  const start = store.project.symbols.length;
  if (store.symbolPlacementMode() === 'single') store.placeSymbol(at);
  else {
    expect(store.beginScatterStroke(at)).toBe(true);
    store.endScatterStroke();
  }
  return store.project.symbols.slice(start).map((symbol) => ({ ...symbol }));
}

function path(store: R2Editor, points: readonly Point[]): PlacedSymbol[] {
  expect(store.beginScatterStroke(points[0])).toBe(true);
  for (const at of points.slice(1)) store.extendScatterStroke(at);
  const live = serializeProject(store.project);
  store.endScatterStroke();
  expect(
    serializeProject(store.project),
    'release must not reroll the live preview',
  ).toBe(live);
  return store.project.symbols.map((symbol) => ({ ...symbol }));
}

async function generate(store: EditorStore): Promise<void> {
  const client: GenerationClient = {
    generate: async () => {
      const map = createMapProject({ width: 512, height: 512 });
      map.terrain.fill(TerrainCode.Land);
      return {
        columns: map.columns,
        rows: map.rows,
        terrain: map.terrain,
        biome: map.biome,
        symbols: [],
      };
    },
    dispose: () => undefined,
  };
  store.setGenerationClient(client);
  expect(
    await store.generateMapFromDialog(
      { seed: 7, style: 'islands', landAmount: 0.4, decorate: false },
      true,
      { width: 512, height: 512 },
    ),
  ).toBe('applied');
}

function canvasDouble(): void {
  const context = new Proxy(
    {},
    {
      get: (_target, key) => {
        if (key === 'createImageData')
          return (width: number, height: number) => ({
            width,
            height,
            data: new Uint8ClampedArray(width * height * 4),
          });
        if (key === 'measureText') return () => ({ width: 8 });
        return () => undefined;
      },
      set: () => true,
    },
  ) as CanvasRenderingContext2D;
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context);
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(
    (callback) => callback(new Blob(['R2'])),
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(
    'data:image/png;base64,AAAA',
  );
}

describe('R2 editor placement acceptance', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        { provide: SYMBOL_PLACEMENT_SEED_SOURCE, useValue: () => 918273 },
      ],
    });
  });
  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  it('R2 Single and Scatter apply only selected effects and keep custom assets without variant draws', () => {
    const treeKinds = SYMBOL_CATEGORIES.find(
      (category) => category.id === 'trees',
    )!.kinds;
    for (const mode of ['single', 'scatter'] as const) {
      const ship = editor(mode);
      ship.selectSymbolKind('ship');
      configure(ship, { ...off, variant: true });
      expect(place(ship)).toEqual([
        {
          kind: mode === 'single' ? 'iso-sailing-ship' : 'whirlpool',
          ...(mode === 'single'
            ? point
            : { x: 126.41407510589262, y: 130.38813363727905 }),
          scale: 1.35,
        },
      ]);
      for (const options of [
        off,
        ...effects.map((effect) => ({ ...off, [effect]: true })),
        mixed,
        all,
      ]) {
        for (const custom of [false, true]) {
          const store = editor(mode);
          const reference = editor(mode);
          if (custom)
            for (const target of [store, reference])
              target.addIcons(target.project, [
                { name: 'Arrow', data: iconData },
              ]);
          const asset = store.activeIconId();
          configure(store, options);
          configure(reference, {
            ...options,
            variant: custom ? false : options.variant,
          });
          const chosen = store.activeSymbolKind();
          const records: PlacedSymbol[] = [];
          for (let i = 0; i < 12; i++) {
            const at = {
              x: 32 + (i % 4) * 128,
              y: 32 + Math.floor(i / 4) * 128,
            };
            const result = place(store, at);
            expect(result).toHaveLength(1);
            expect(result).toEqual(place(reference, at));
            records.push(...result);
          }
          for (const record of records) {
            if (custom) expect(record).toMatchObject({ kind: 'custom', asset });
            else if (!options.variant) expect(record.kind).toBe(chosen);
            else expect(treeKinds).toContain(record.kind);
            if (!options.size) expect(record.scale).toBe(store.symbolScale());
            else {
              expect(record.scale).toBeGreaterThanOrEqual(1.35 * 0.85);
              expect(record.scale).toBeLessThanOrEqual(1.35 * 1.15);
            }
            if (!options.rotation)
              expect(Object.hasOwn(record, 'rotation')).toBe(false);
            else expect(Math.abs(record.rotation ?? 0)).toBeLessThanOrEqual(8);
            if (!options.mirror)
              expect(Object.hasOwn(record, 'mirror')).toBe(false);
            else if (Object.hasOwn(record, 'mirror'))
              expect(record.mirror).toBe(true);
          }
          if (options.size)
            expect(
              new Set(records.map((record) => record.scale)).size,
            ).toBeGreaterThan(1);
          if (options.rotation)
            expect(records.some((record) => (record.rotation ?? 0) !== 0)).toBe(
              true,
            );
          if (options.mirror) {
            expect(records.some((record) => record.mirror === true)).toBe(true);
            expect(
              records.some((record) => !Object.hasOwn(record, 'mirror')),
            ).toBe(true);
          }
          if (options.variant && !custom)
            expect(
              new Set(records.map((record) => record.kind)).size,
            ).toBeGreaterThan(1);
          expect(store.activeSymbolKind()).toBe(chosen);
          expect(store.activeIconId()).toBe(asset);
          expect(store.symbolScale()).toBe(1.35);
          const file = serializeProject(store.project);
          const opened = parseProjectFile(file);
          if (!opened.ok) throw new Error(opened.error);
          expect(opened.project.symbols).toEqual(store.project.symbols);
          const original = store.project.symbols.map((record) => ({
            ...record,
          }));
          store.undo();
          expect(store.project.symbols).toEqual(original.slice(0, -1));
          configure(store, off);
          store.redo();
          expect(store.project.symbols).toEqual(original);
        }
      }
    }
  });

  it('R2 preferences are document neutral and preserve seeded R1 sequences across editor actions', async () => {
    // Frozen by executing the pinned R1 sampler at seed 918273, not the candidate sampler.
    const fixtures = [
      {
        options: off,
        single: [
          { kind: 'conifer', x: 64, y: 64, scale: 1.35 },
          { kind: 'conifer', x: 80, y: 64, scale: 1.35 },
          { kind: 'conifer', x: 96, y: 64, scale: 1.35 },
        ],
        scatter: [
          {
            kind: 'conifer',
            x: 126.41407510589262,
            y: 130.38813363727905,
            scale: 1.35,
          },
          {
            kind: 'conifer',
            x: 381.11240110556764,
            y: 383.493244826862,
            scale: 1.35,
          },
        ],
      },
      {
        options: { ...all, variant: false },
        single: [
          {
            kind: 'conifer',
            x: 64,
            y: 64,
            scale: 1.519178889244795,
            rotation: -3.191601946949959,
            mirror: true,
          },
          {
            kind: 'conifer',
            x: 80,
            y: 64,
            scale: 1.5284881172853055,
            rotation: -6.630555983632803,
            mirror: true,
          },
          {
            kind: 'conifer',
            x: 96,
            y: 64,
            scale: 1.4625934410374613,
            rotation: 6.156438827514648,
            mirror: true,
          },
        ],
        scatter: [
          {
            kind: 'conifer',
            x: 126.41407510589262,
            y: 130.38813363727905,
            scale: 1.365061650822172,
            rotation: 0.4423859976232052,
            mirror: true,
          },
          {
            kind: 'conifer',
            x: 380.6782444739204,
            y: 384.8298628376549,
            scale: 1.180374028652441,
            rotation: 0.17139124125242233,
          },
        ],
      },
      {
        options: all,
        single: [
          {
            kind: 'iso-conifer',
            x: 64,
            y: 64,
            scale: 1.519178889244795,
            rotation: -3.191601946949959,
            mirror: true,
          },
          {
            kind: 'iso-conifer',
            x: 80,
            y: 64,
            scale: 1.1821640516642946,
            rotation: -2.9960480630397797,
          },
          {
            kind: 'flat-conifer-group',
            x: 96,
            y: 64,
            scale: 1.1897355219873136,
            rotation: 6.857463993132114,
          },
        ],
        scatter: [
          {
            kind: 'flat-deciduous-group',
            x: 126.41407510589262,
            y: 130.38813363727905,
            scale: 1.365061650822172,
            rotation: 0.4423859976232052,
            mirror: true,
          },
          {
            kind: 'conifer-group',
            x: 386.3703504582375,
            y: 385.3259039563951,
            scale: 1.354338340794202,
            rotation: 5.8447808139026165,
            mirror: true,
          },
        ],
      },
    ];
    for (const fixture of fixtures) {
      const single = editor();
      const scatter = editor('scatter');
      configure(single, fixture.options);
      configure(scatter, fixture.options);
      for (let i = 0; i < fixture.single.length; i++)
        place(single, { x: 64 + i * 16, y: 64 });
      expect(single.project.symbols).toEqual(fixture.single);
      place(scatter, point);
      place(scatter, { x: 384, y: 384 });
      expect(scatter.project.symbols).toEqual(fixture.scatter);
    }
    canvasDouble();
    for (const mode of ['single', 'scatter'] as const) {
      const control = editor(mode);
      const noisy = editor(mode);
      expect(noisy.symbolRandomisation()).toEqual(off);
      configure(control, mixed);
      configure(noisy, mixed);
      place(control);
      place(noisy);
      noisy.markDocumentSaved(noisy.documentRevision());
      const snapshot = () => ({
        file: serializeProject(noisy.project),
        revision: noisy.documentRevision(),
        dirty: noisy.documentDirty(),
        undo: noisy.canUndo(),
        redo: noisy.canRedo(),
      });
      let before = snapshot();
      configure(noisy, all);
      configure(noisy, mixed);
      expect(snapshot()).toEqual(before);
      noisy.undo();
      before = snapshot();
      configure(noisy, off);
      configure(noisy, mixed);
      expect(snapshot()).toEqual(before);
      noisy.redo();
      expect(noisy.symbolRandomisation()).toEqual(mixed);
      for (const action of [
        'other-mode',
        'rejected',
        'unchecked',
        'new',
        'generate',
        'open',
        'export',
      ] as const) {
        if (action === 'other-mode') {
          noisy.setSymbolPlacementMode(
            mode === 'single' ? 'scatter' : 'single',
          );
          place(noisy, { x: 64, y: 384 });
          noisy.setSymbolPlacementMode(mode);
        }
        if (action === 'rejected') {
          const file = serializeProject(noisy.project);
          noisy.selectTool('land');
          noisy.placeSymbol(point);
          noisy.selectTool('place-symbol');
          noisy.setLayerLocked('symbols', true);
          noisy.placeSymbol(point);
          expect(noisy.beginScatterStroke(point)).toBe(false);
          noisy.setLayerLocked('symbols', false);
          for (const invalid of [
            { x: NaN, y: 1 },
            { x: 1, y: Infinity },
            { x: -1, y: 1 },
            { x: 513, y: 1 },
          ]) {
            noisy.placeSymbol(invalid);
            expect(noisy.beginScatterStroke(invalid)).toBe(false);
          }
          expect(serializeProject(noisy.project)).toBe(file);
        }
        if (action === 'unchecked') {
          noisy.setSymbolPlacementMode('single');
          configure(noisy, off);
          noisy.placeSymbol({ x: 16, y: 16 });
          configure(noisy, mixed);
          noisy.setSymbolPlacementMode(mode);
        }
        if (action === 'new') noisy.newProject({ width: 512, height: 512 });
        if (action === 'generate') await generate(noisy);
        if (action === 'open') {
          const opened = parseProjectFile(serializeProject(noisy.project));
          if (!opened.ok) throw new Error(opened.error);
          noisy.loadProject(opened.project);
        }
        if (action === 'export') {
          const beforeExport = serializeProject(noisy.project);
          await TestBed.inject(PngEncoder).encode(noisy.project);
          await TestBed.inject(SvgEncoder).encode(noisy.project);
          expect(serializeProject(noisy.project)).toBe(beforeExport);
        }
        noisy.selectTool('land');
        noisy.selectTool('place-symbol');
        expect(noisy.symbolRandomisation()).toEqual(mixed);
        // Clear anchors equally without touching either seeded stream.
        for (const store of [control, noisy]) {
          store.project.symbols = [];
          store.project.terrain.fill(TerrainCode.Land);
          store.selectSymbolKind('conifer');
          store.setSymbolScale(1.35);
          store.setSymbolPlacementMode(mode);
        }
        expect(place(noisy, end)).toEqual(place(control, end));
        expect(noisy.project.symbols.length).toBeGreaterThan(0);
      }
    }
  });

  it('R2 Scatter captures independent preferences and preserves subdivision guards spacing and stroke history', () => {
    for (const options of [
      off,
      mixed,
      { ...off, rotation: true, variant: true },
    ]) {
      const control = editor('scatter');
      const changed = editor('scatter');
      for (const store of [control, changed]) {
        store.setSymbolScale(0.25);
        store.setScatterRadius(32);
        store.setScatterDensity(4);
        configure(store, options);
        expect(store.beginScatterStroke(point)).toBe(true);
      }
      const nextOptions: Options = {
        size: !options.size,
        rotation: !options.rotation,
        mirror: !options.mirror,
        variant: !options.variant,
      };
      configure(changed, nextOptions);
      for (const store of [control, changed]) {
        store.extendScatterStroke(end);
        store.endScatterStroke();
      }
      expect(changed.project.symbols.length).toBeGreaterThan(1);
      expect(changed.project.symbols).toEqual(control.project.symbols);
      configure(control, nextOptions);
      expect(place(changed, { x: 384, y: 384 })).toEqual(
        place(control, { x: 384, y: 384 }),
      );
      const records = changed.project.symbols.map((symbol) => ({ ...symbol }));
      changed.undo();
      expect(changed.project.symbols.length).toBeLessThan(records.length);
      configure(changed, off);
      changed.redo();
      expect(changed.project.symbols).toEqual(records);
    }
    const first = { x: 80.125, y: 80.25 };
    const last = { x: 4.562506249999956, y: 473.04805185143323 };
    const split = (t: number): Point => ({
      x: first.x + (last.x - first.x) * t,
      y: first.y + (last.y - first.y) * t,
    });
    for (const options of [off, mixed]) {
      const sparse = editor('scatter');
      const dense = editor('scatter');
      for (const store of [sparse, dense]) {
        store.setSymbolScale(0.25);
        store.setScatterRadius(32);
        store.setScatterDensity(4);
        configure(store, options);
      }
      const expected = path(sparse, [first, last]);
      expect(expected.length).toBeGreaterThan(0);
      expect(
        path(dense, [first, split(0.1), split(0.3), split(0.7), last]),
      ).toEqual(expected);
      expect(serializeProject(dense.project)).toBe(
        serializeProject(sparse.project),
      );
      expect(
        path(dense, [
          { x: 400, y: 80 },
          { x: 400, y: 400 },
        ]),
      ).toEqual(
        path(sparse, [
          { x: 400, y: 80 },
          { x: 400, y: 400 },
        ]),
      );
      for (const store of [sparse, dense]) {
        for (let i = 0; i < store.project.symbols.length; i++) {
          const symbol = store.project.symbols[i];
          expect(symbol.x).toBeGreaterThanOrEqual(0);
          expect(symbol.x).toBeLessThanOrEqual(store.project.width);
          expect(symbol.y).toBeGreaterThanOrEqual(0);
          expect(symbol.y).toBeLessThanOrEqual(store.project.height);
          for (const neighbor of store.project.symbols.slice(0, i))
            expect(
              Math.hypot(symbol.x - neighbor.x, symbol.y - neighbor.y),
            ).toBeGreaterThanOrEqual(8 * (symbol.scale + neighbor.scale));
        }
      }
    }
    const store = editor('scatter');
    configure(store, all);
    store.project.terrain.fill(TerrainCode.Sea);
    const revision = store.documentRevision();
    expect(store.canUndo()).toBe(false);
    path(store, [point, end]);
    expect(store.project.symbols).toEqual([]);
    expect(store.documentRevision()).toBe(revision);
    expect(store.canUndo()).toBe(false);
    store.setScatterOnlyOnLand(false);
    const accepted = path(store, [point]);
    expect(accepted.length).toBeGreaterThan(0);
    store.undo();
    expect(store.project.symbols).toEqual([]);
    expect(store.canUndo()).toBe(false);
    configure(store, mixed);
    store.redo();
    expect(store.project.symbols).toEqual(accepted);
    store.project.symbols = Array.from({ length: MAX_SYMBOLS }, () => ({
      kind: 'tower',
      x: 0,
      y: 0,
      scale: 0.25,
    }));
    const full = serializeProject(store.project);
    const fullRevision = store.documentRevision();
    store.placeSymbol(point);
    store.beginScatterStroke(point);
    store.extendScatterStroke(end);
    store.endScatterStroke();
    expect(serializeProject(store.project)).toBe(full);
    expect(store.documentRevision()).toBe(fullRevision);
  });
});
