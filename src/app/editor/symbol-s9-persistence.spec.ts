import { ComponentFixture, TestBed } from '@angular/core/testing';
import { createMapProject } from '../map/map-project';
import { parseProjectFile, serializeProject } from '../map/project-file';
import { MAX_SYMBOL_SCALE, MIN_SYMBOL_SCALE } from '../map/symbols';
import { EditorStore } from './editor-store';
import { Toolbar } from './toolbar/toolbar';

const kinds = [
  'deer',
  'wolf',
  'brown-bear',
  'polar-bear',
  'camel',
  'beaver',
  'flying-dragon',
  'griffin',
  'eagle',
  'sea-serpent',
];
const baseline = () =>
  JSON.parse(serializeProject(createMapProject({ width: 512, height: 512 })));

describe('S9 project compatibility', () => {
  it('S9 v1-v4 Open and Save preserve ordinary creature records metadata and version selection', () => {
    const base = baseline();
    const legacy = { kind: 'castle', x: 20, y: 30, scale: 1 };
    const records = kinds.map((kind, i) => ({
      kind,
      x: i === 0 ? 0 : i === kinds.length - 1 ? base.width : 20.25 + i * 40,
      y: i === 0 ? 0 : i === kinds.length - 1 ? base.height : 200.5 - i * 16,
      scale: i % 2 ? MIN_SYMBOL_SCALE : MAX_SYMBOL_SCALE,
      rotation: i % 2 ? -180 : 180,
      mirror: i % 2 === 0,
      ...(i === 0 ? {} : { shade: i === 1 ? 0 : i % 2 ? -1 : 1 }),
    }));
    for (const version of [1, 2, 3, 4]) {
      for (const symbols of [
        [legacy],
        [
          legacy,
          ...records.map((record, i) => ({
            ...record,
            ...(version > 1
              ? { name: `Creature ${i}`, description: 'First\nSecond' }
              : {}),
          })),
        ],
      ]) {
        const file = { ...base, version, symbols };
        if (version < 3) delete file.regions;
        const opened = parseProjectFile(JSON.stringify(file));
        expect(opened.ok, opened.ok ? '' : opened.error).toBe(true);
        if (!opened.ok) throw new Error(opened.error);
        expect(opened.project.symbols).toEqual(symbols);
      }
    }
    const symbols = [
      legacy,
      ...records.map((record, i) => ({
        ...record,
        name: `Creature ${i}`,
        description: 'Original creature\nMap note',
      })),
    ];
    const savedSymbols = symbols.map((record) => {
      if (!('shade' in record) || record.shade !== 0) return record;
      const { shade: _shade, ...rest } = record;
      return rest;
    });
    for (const mode of ['ordinary', 'detail', 'linear'] as const) {
      const file = { ...base, symbols };
      if (mode === 'detail') {
        file.version = 4;
        file.settings = {
          ...file.settings,
          detailOf: {
            parentTitle: 'Coast',
            x: 12,
            y: 34,
            width: 256,
            height: 256,
            scale: 2,
          },
          detailSeed: 12345,
        };
      }
      if (mode === 'linear') {
        file.version = 4;
        file.paths = [
          {
            kind: 'road',
            width: 4,
            geometry: 'linear',
            points: [
              { x: 10, y: 10 },
              { x: 30, y: 40 },
            ],
          },
        ];
      }
      const opened = parseProjectFile(JSON.stringify(file));
      expect(opened.ok, opened.ok ? '' : opened.error).toBe(true);
      if (!opened.ok) throw new Error(opened.error);
      const text = serializeProject(opened.project),
        saved = JSON.parse(text);
      expect(saved.version).toBe(mode === 'ordinary' ? 3 : 4);
      expect(saved.symbols).toEqual(savedSymbols);
      expect(saved.assets ?? []).toEqual([]);
      const reopened = parseProjectFile(text);
      expect(reopened.ok, reopened.ok ? '' : reopened.error).toBe(true);
      if (!reopened.ok) throw new Error(reopened.error);
      expect(reopened.project.symbols).toEqual(savedSymbols);
      expect(serializeProject(reopened.project)).toBe(text);
    }
  });
});

describe('S9 atomic browser Open', () => {
  let fixture: ComponentFixture<Toolbar>;
  let store: EditorStore;
  let root: HTMLElement;
  beforeEach(async () => {
    const NativeBlob = Blob;
    class ReadableProjectBlob extends NativeBlob {
      override text(): Promise<string> {
        return new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(new Error('Cannot read S9 project'));
          reader.readAsText(this);
        });
      }
    }
    vi.stubGlobal('Blob', ReadableProjectBlob);
    vi.stubGlobal('mapGeneratorDesktop', undefined);
    await TestBed.configureTestingModule({
      imports: [Toolbar],
      providers: [EditorStore],
    }).compileComponents();
    fixture = TestBed.createComponent(Toolbar);
    root = fixture.nativeElement;
    store = TestBed.inject(EditorStore);
    store.loadProject(createMapProject({ width: 512, height: 512 }));
    fixture.detectChanges();
  });
  afterEach(() => {
    fixture.destroy();
    TestBed.resetTestingModule();
    vi.unstubAllGlobals();
  });
  async function open(text: string) {
    const previous = store.project;
    fixture.componentInstance.message.set(null);
    const input = root.querySelector<HTMLInputElement>(
      'input[type="file"][accept*=".json"]',
    );
    expect(input, 'browser Open input').not.toBeNull();
    Object.defineProperty(input!, 'files', {
      configurable: true,
      value: [new Blob([text], { type: 'application/json' })],
    });
    input!.dispatchEvent(new Event('change', { bubbles: true }));
    for (let attempt = 0; attempt < 200; attempt++) {
      fixture.detectChanges();
      if (fixture.componentInstance.message() || store.project !== previous)
        return;
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
    throw new Error('S9 Open did not settle');
  }

  it('S9 Open reports indexed malformed creature fields without replacing the project or losing history', async () => {
    const base = baseline();
    base.settings.name = 'Replacement';
    const validText = JSON.stringify({
      ...base,
      symbols: kinds.map((kind, i) => ({
        kind,
        x: 50 + i * 20,
        y: 128,
        scale: 1,
      })),
    });
    const valid = parseProjectFile(validText);
    expect(valid.ok, valid.ok ? '' : valid.error).toBe(true);
    await open(validText);
    expect(store.project.symbols.map((record) => record.kind)).toEqual(kinds);
    store.selectTool('place-symbol');
    store.placeSymbol({ x: 64, y: 64 });
    const active = store.project,
      before = serializeProject(active),
      revision = store.documentRevision();
    expect(store.canUndo()).toBe(true);
    const bad: [Record<string, unknown>, string][] = [
      [{ kind: 'unknown-S9-kind' }, '.kind'],
      [{ asset: 'missing' }, 'either kind or asset'],
      [{ extra: true }, 'extra'],
      [{ x: -0.01 }, '.x'],
      [{ x: base.width + 0.01 }, '.x'],
      [{ y: -0.01 }, '.y'],
      [{ y: base.height + 0.01 }, '.y'],
      [{ scale: MIN_SYMBOL_SCALE / 2 }, '.scale'],
      [{ scale: MAX_SYMBOL_SCALE + 0.01 }, '.scale'],
      [{ rotation: -180.01 }, '.rotation'],
      [{ rotation: 180.01 }, '.rotation'],
      [{ mirror: 1 }, '.mirror'],
      [{ mirror: null }, '.mirror'],
      [{ shade: -1.01 }, '.shade'],
      [{ shade: 1.01 }, '.shade'],
      ...['x', 'y', 'scale', 'rotation', 'shade'].map(
        (field): [Record<string, unknown>, string] => [
          { [field]: 'S9_OVERFLOW' },
          `.${field}`,
        ],
      ),
    ];
    for (const kind of kinds) {
      for (const [patch, field] of bad) {
        const text = JSON.stringify({
          ...base,
          symbols: [
            { kind: 'castle', x: 10, y: 10, scale: 1 },
            { kind, x: 128, y: 128, scale: 1, ...patch },
          ],
        }).replace('"S9_OVERFLOW"', '1e400');
        await open(text);
        const alert = root.querySelector('[role="alert"]');
        expect(alert, 'Open rejection is visible').not.toBeNull();
        expect(alert!.textContent).toContain('symbols[1]');
        expect(alert!.textContent).toContain(field);
        expect(store.project).toBe(active);
        expect(serializeProject(store.project)).toBe(before);
        expect(store.documentRevision()).toBe(revision);
        expect(store.canUndo()).toBe(true);
      }
    }
    store.undo();
    expect(store.project.symbols).toHaveLength(kinds.length);
    store.redo();
    expect(serializeProject(store.project)).toBe(before);
  }, 30000);
});
