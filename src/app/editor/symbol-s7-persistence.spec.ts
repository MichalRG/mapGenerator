import { ComponentFixture, TestBed } from '@angular/core/testing';
import { createMapProject } from '../map/map-project';
import { parseProjectFile, serializeProject } from '../map/project-file';
import { MIN_SYMBOL_SCALE, MAX_SYMBOL_SCALE } from '../map/symbols';
import { EditorStore } from './editor-store';
import { Toolbar } from './toolbar/toolbar';

const kinds = ['blended-peak', 'blended-range', 'foothills', 'shaded-peak'];
describe('S7 Save and transactional Open', () => {
  let fixture: ComponentFixture<Toolbar>;
  let store: EditorStore;
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Toolbar],
      providers: [EditorStore],
    }).compileComponents();
    fixture = TestBed.createComponent(Toolbar);
    store = TestBed.inject(EditorStore);
    store.loadProject(createMapProject({ width: 512, height: 512 }));
    fixture.detectChanges();
    await fixture.whenStable();
  });
  afterEach(() => {
    fixture.destroy();
    TestBed.resetTestingModule();
  });
  async function open(text: string) {
    const blob = new Blob([text], { type: 'application/json' });
    Object.defineProperty(blob, 'text', { value: async () => text });
    await fixture.componentInstance.openFile(blob);
    fixture.detectChanges();
    await fixture.whenStable();
  }

  it('S7 Save and Open preserve records legacy versions and format selection while malformed symbols preserve both history stacks', async () => {
    const base = JSON.parse(serializeProject(store.project));
    const legacy = { kind: 'castle', x: 20, y: 30, scale: 1 };
    const records = kinds.map((kind, i) => ({
      kind,
      x: i === 0 ? 0 : i === 3 ? base.width : 20.25 + i * 48,
      y: i === 0 ? 0 : i === 3 ? base.height : 200.5 - i * 16,
      scale: i % 2 ? MIN_SYMBOL_SCALE : MAX_SYMBOL_SCALE,
      rotation: i % 2 ? -180 : 32.5,
      mirror: i % 2 === 0,
      shade: i % 2 ? -0.37 : 1,
    }));
    for (const version of [1, 2, 3, 4]) {
      for (const symbols of [
        [legacy],
        [
          legacy,
          ...records.map((record) => ({
            ...record,
            ...(version > 1
              ? { name: record.kind, description: 'First\nSecond' }
              : {}),
          })),
        ],
      ]) {
        const file = { ...base, version, symbols };
        if (version < 3) delete file.regions;
        const text = JSON.stringify(file);
        const result = parseProjectFile(text);
        expect(result.ok, result.ok ? '' : result.error).toBe(true);
        if (!result.ok) throw new Error(result.error);
        await open(text);
        expect(store.project.symbols).toEqual(symbols);
        expect(JSON.parse(serializeProject(store.project)).symbols).toEqual(
          symbols,
        );
      }
    }
    for (const mode of ['ordinary', 'detail', 'linear']) {
      const symbols = records.map((record) => ({
        ...record,
        name: record.kind,
        description: 'On the land',
      }));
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
      await open(JSON.stringify(file));
      expect(store.project.symbols).toEqual(symbols);
      const saved = JSON.parse(serializeProject(store.project));
      expect(saved.version).toBe(mode === 'ordinary' ? 3 : 4);
      expect(saved.symbols).toEqual(symbols);
      expect(Object.keys(saved.settings).sort()).toEqual(
        Object.keys(file.settings).sort(),
      );
    }
    store.loadProject(createMapProject({ width: 512, height: 512 }));
    store.selectTool('place-symbol');
    store.placeSymbol({ x: 80, y: 80 });
    store.placeSymbol({ x: 180, y: 180 });
    const both = store.project.symbols.map((record) => ({ ...record }));
    store.undo();
    const project = store.project,
      before = serializeProject(project),
      revision = store.documentRevision();
    const malformed: [Record<string, unknown>, string][] = [
      [{ kind: 'unknown-S7' }, '.kind'],
      [{ asset: 'missing' }, 'either kind or asset'],
      [{ x: -0.01 }, '.x'],
      [{ x: base.width + 0.01 }, '.x'],
      [{ x: '20' }, '.x'],
      [{ x: null }, '.x'],
      [{ y: -0.01 }, '.y'],
      [{ y: base.height + 0.01 }, '.y'],
      [{ y: '20' }, '.y'],
      [{ scale: MIN_SYMBOL_SCALE / 2 }, '.scale'],
      [{ scale: MAX_SYMBOL_SCALE + 0.01 }, '.scale'],
      [{ scale: '1' }, '.scale'],
      [{ rotation: -180.01 }, '.rotation'],
      [{ rotation: 180.01 }, '.rotation'],
      [{ rotation: '0' }, '.rotation'],
      [{ mirror: 1 }, '.mirror'],
      [{ mirror: null }, '.mirror'],
      [{ shade: -1.01 }, '.shade'],
      [{ shade: 1.01 }, '.shade'],
      [{ shade: '0' }, '.shade'],
      [{ shade: null }, '.shade'],
    ];
    for (const kind of kinds) {
      const textFor = (patch: Record<string, unknown>) =>
        JSON.stringify({
          ...base,
          symbols: [legacy, { kind, x: 128, y: 128, scale: 1, ...patch }],
        });
      const invalid = malformed.map(([patch, field]) => [
        textFor(patch),
        field,
      ]);
      for (const field of ['x', 'y', 'scale', 'rotation', 'shade'])
        invalid.push([
          textFor({ [field]: 'overflow-S7' }).replace('"overflow-S7"', '1e400'),
          `.${field}`,
        ]);
      for (const [text, field] of invalid) {
        const result = parseProjectFile(text);
        expect(result.ok).toBe(false);
        if (result.ok) throw new Error('Malformed S7 record accepted');
        expect(result.error).toContain('symbols[1]');
        expect(result.error).toContain(field);
        await open(text);
        const alert = (
          fixture.nativeElement as HTMLElement
        ).querySelector<HTMLElement>('[role="alert"]');
        expect(alert).not.toBeNull();
        expect(alert!.hidden).toBe(false);
        expect(alert!.textContent).toContain('symbols[1]');
        expect(alert!.textContent).toContain(field);
        expect(store.project).toBe(project);
        expect(serializeProject(project)).toBe(before);
        expect(store.documentRevision()).toBe(revision);
        expect(store.canUndo()).toBe(true);
        expect(store.canRedo()).toBe(true);
      }
    }
    store.redo();
    expect(project.symbols).toEqual(both);
    store.undo();
    expect(serializeProject(project)).toBe(before);
    store.undo();
    expect(project.symbols).toEqual([]);
  });
});
