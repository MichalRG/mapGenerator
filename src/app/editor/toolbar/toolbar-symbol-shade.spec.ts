import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TerrainCode } from '../../map/catalog';
import type { Point } from '../../map/coordinates';
import { createMapProject } from '../../map/map-project';
import { parseProjectFile, serializeProject } from '../../map/project-file';
import type { PlacedSymbol } from '../../map/symbols';
import { EditorStore, SYMBOL_PLACEMENT_SEED_SOURCE } from '../editor-store';
import type { GenerationClient } from '../generation-client';
import { Toolbar } from './toolbar';

type ShadedSymbol = PlacedSymbol & { shade?: number };
interface ShadePreferences {
  random: boolean;
  fixed: number;
  darkest: number;
  lightest: number;
}
type ShadeEditor = EditorStore & {
  symbolShadePreferences(): Readonly<ShadePreferences>;
  setRandomSymbolShade(enabled: boolean): void;
  setSymbolShadePreference(
    field: 'fixed' | 'darkest' | 'lightest',
    input: unknown,
  ): boolean;
};
const defaults: ShadePreferences = {
  random: false,
  fixed: 0,
  darkest: -0.4,
  lightest: 0.4,
};
const iconData =
  'data:image/svg+xml;base64,' +
  btoa(
    '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="4"><path d="M0 0L8 4L0 4Z"/></svg>',
  );
const effects = ['size', 'rotation', 'mirror', 'variant'] as const;

function editor(mode: 'single' | 'scatter' = 'single'): ShadeEditor {
  const store = TestBed.runInInjectionContext(
    () => new EditorStore(),
  ) as ShadeEditor;
  const map = createMapProject({ width: 512, height: 512 });
  map.terrain.fill(TerrainCode.Land);
  store.loadProject(map);
  store.selectTool('place-symbol');
  store.selectSymbolKind('conifer');
  store.setSymbolPlacementMode(mode);
  store.setScatterRadius(4);
  store.setScatterDensity(1);
  return store;
}

async function generate(
  store: EditorStore,
  keepExisting = true,
  decorate = false,
): Promise<void> {
  const client: GenerationClient = {
    generate: async () => {
      const map = createMapProject({ width: 512, height: 512 });
      map.terrain.fill(TerrainCode.Land);
      return {
        columns: map.columns,
        rows: map.rows,
        terrain: map.terrain,
        biome: map.biome,
        symbols: decorate
          ? [{ kind: 'mountain', x: 384, y: 384, scale: 1 }]
          : [],
      };
    },
    dispose: () => undefined,
  };
  store.setGenerationClient(client);
  expect(
    await store.generateMapFromDialog(
      { seed: 7, style: 'islands', landAmount: 0.4, decorate },
      keepExisting,
      { width: 512, height: 512 },
    ),
  ).toBe('applied');
}

function records(store: EditorStore): ShadedSymbol[] {
  return store.project.symbols.map((symbol) => ({ ...symbol }));
}

function stamp(
  store: EditorStore,
  mode: 'single' | 'scatter',
  at: Point,
): ShadedSymbol[] {
  const start = store.project.symbols.length;
  store.setSymbolPlacementMode(mode);
  if (mode === 'single') store.placeSymbol(at);
  else {
    expect(store.beginScatterStroke(at)).toBe(true);
    store.endScatterStroke();
  }
  const added = records(store).slice(start);
  expect(added.length).toBeGreaterThan(0);
  return added;
}

describe('R3 shade controls and editor acceptance', () => {
  let fixture: ComponentFixture<Toolbar>;
  let store: ShadeEditor;
  let root: HTMLElement;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Toolbar],
      providers: [
        EditorStore,
        { provide: SYMBOL_PLACEMENT_SEED_SOURCE, useValue: () => 918273 },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(Toolbar);
    root = fixture.nativeElement as HTMLElement;
    document.body.appendChild(root);
    store = TestBed.inject(EditorStore) as ShadeEditor;
    store.loadProject(createMapProject({ width: 512, height: 512 }));
    store.selectTool('place-symbol');
    await settle();
  });
  afterEach(() => {
    fixture.destroy();
    root.remove();
    TestBed.resetTestingModule();
  });

  async function settle(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  function panel(): HTMLElement {
    const element = root.querySelector<HTMLElement>(
      '[aria-label="Properties"]',
    );
    expect(element, 'the visible Properties panel exists').not.toBeNull();
    return element!;
  }

  function nameOf(input: HTMLInputElement): string {
    const labelled = input.getAttribute('aria-labelledby');
    return (
      input.getAttribute('aria-label') ??
      (labelled
        ? labelled
            .split(/\s+/)
            .map((id) => document.getElementById(id)?.textContent)
            .join(' ')
        : Array.from(input.labels ?? [])
            .map((label) => label.textContent)
            .join(' '))
    )
      .replace(/\s+/g, ' ')
      .trim();
  }

  function control(name: string, type: string): HTMLInputElement {
    const input = Array.from(
      panel().querySelectorAll<HTMLInputElement>(`input[type="${type}"]`),
    ).find((candidate) => nameOf(candidate) === name);
    expect(
      input,
      `Properties exposes the native ${name} ${type} input`,
    ).toBeDefined();
    expect(input!.disabled).toBe(false);
    return input!;
  }

  async function edit(
    name: string,
    type: string,
    text: string,
    event = 'change',
  ): Promise<HTMLInputElement> {
    const input = control(name, type);
    // Native range elements sanitize bad values before dispatch. Supply the actual edit text
    // so the handler's invalid-input contract is exercised rather than jsdom's sanitization.
    Object.defineProperty(input, 'value', {
      configurable: true,
      writable: true,
      value: text,
    });
    input.dispatchEvent(new Event(event, { bubbles: true }));
    await settle();
    const accepted = input.value;
    Reflect.deleteProperty(input, 'value');
    input.value = accepted;
    return input;
  }

  async function toggleRandom(): Promise<void> {
    control('Random shade', 'checkbox').click();
    await settle();
  }

  it('R3 native placement controls validate and retain independent document-neutral shade preferences', async () => {
    expect(control('Random shade', 'checkbox').checked).toBe(false);
    expect(Number(control('Shade', 'range').value)).toBe(0);
    for (const effect of effects) store.setSymbolRandomisation(effect, true);
    store.project.symbols.push({ kind: 'conifer', x: 64, y: 64, scale: 1 });
    const before = serializeProject(store.project);
    const revision = store.documentRevision();
    const undo = store.canUndo(),
      redo = store.canRedo(),
      dirty = store.documentDirty();
    await edit('Shade', 'range', '-0.123456789');
    expect(store.symbolShadePreferences().fixed).toBe(-0.123456789);
    for (const value of [-1, 1, 0.314159265]) {
      await edit('Shade', 'range', String(value));
      expect(store.symbolShadePreferences().fixed).toBe(value);
    }
    for (const invalid of ['', ' ', 'NaN', 'Infinity', '-1.00001', '1.00001']) {
      await edit('Shade', 'range', invalid);
      expect(Number(control('Shade', 'range').value)).toBeCloseTo(
        0.314159265,
        8,
      );
      expect(store.symbolShadePreferences().fixed).toBe(0.314159265);
    }
    await toggleRandom();
    expect(Number(control('Darkest', 'number').value)).toBe(-0.4);
    expect(Number(control('Lightest', 'number').value)).toBe(0.4);
    expect(panel().textContent).toContain('Shade range');
    await edit('Darkest', 'number', '-1');
    await edit('Lightest', 'number', '1');
    await edit('Darkest', 'number', '0.123456789');
    await edit('Lightest', 'number', '0.123456789');
    for (const [name, invalid] of [
      ['Darkest', '0.2'],
      ['Lightest', '0.1'],
      ['Darkest', '-1.01'],
      ['Lightest', '1.01'],
      ['Darkest', ''],
      ['Lightest', 'NaN'],
      ['Darkest', 'Infinity'],
    ]) {
      await edit(name, 'number', invalid);
      expect(Number(control(name, 'number').value)).toBe(0.123456789);
    }
    expect(serializeProject(store.project)).toBe(before);
    expect(store.documentRevision()).toBe(revision);
    expect(store.documentDirty()).toBe(dirty);
    expect(store.canUndo()).toBe(undo);
    expect(store.canRedo()).toBe(redo);
    store.addIcons(store.project, [{ name: 'Arrow', data: iconData }]);
    const asset = store.activeIconId()!;
    // Import itself is a document edit; take a new neutral baseline for subsequent preference edits.
    const imported = serializeProject(store.project),
      importedRevision = store.documentRevision();
    for (const custom of [true, false]) {
      if (custom) store.selectIcon(asset);
      else store.selectSymbolKind('conifer');
      await settle();
      expect(control('Random shade', 'checkbox').checked).toBe(true);
      await toggleRandom();
      expect(Number(control('Shade', 'range').value)).toBeCloseTo(
        0.314159265,
        8,
      );
      await toggleRandom();
      expect(Number(control('Darkest', 'number').value)).toBe(0.123456789);
      expect(Number(control('Lightest', 'number').value)).toBe(0.123456789);
    }
    expect(store.symbolRandomisation()).toEqual({
      size: true,
      rotation: true,
      mirror: true,
      variant: true,
    });
    expect(serializeProject(store.project)).toBe(imported);
    expect(store.documentRevision()).toBe(importedRevision);
    const preferences = { ...store.symbolShadePreferences() };
    store.newProject({ width: 512, height: 512 });
    expect(store.symbolShadePreferences()).toEqual(preferences);
    const opened = parseProjectFile(before);
    if (!opened.ok) throw new Error(opened.error);
    store.loadProject(opened.project);
    expect(store.symbolShadePreferences()).toEqual(preferences);
    await generate(store, true, true);
    expect(store.symbolShadePreferences()).toEqual(preferences);
    expect(
      store.project.symbols.find((symbol) => symbol.kind === 'mountain'),
    ).toEqual({
      kind: 'mountain',
      x: 384,
      y: 384,
      scale: 1,
    });
    expect(editor().symbolShadePreferences()).toEqual(defaults);
    // Verify the pre-import state independently on a fresh document with existing artwork.
    const clean = editor();
    clean.project.symbols.push({ kind: 'conifer', x: 64, y: 64, scale: 1 });
    const cleanFile = serializeProject(clean.project),
      cleanRevision = clean.documentRevision();
    clean.setSymbolShadePreference('fixed', 0.7);
    clean.setRandomSymbolShade(true);
    expect(serializeProject(clean.project)).toBe(cleanFile);
    expect(clean.documentRevision()).toBe(cleanRevision);
    expect(clean.documentDirty()).toBe(dirty);
    expect(clean.canUndo()).toBe(undo);
    expect(clean.canRedo()).toBe(redo);
  });

  it('R3 seeded Single and Scatter shades preserve fixed-mode R2 results stroke snapshots and exact replay', async () => {
    control('Random shade', 'checkbox');
    for (const custom of [false, true]) {
      for (const mode of ['single', 'scatter'] as const) {
        const fixed = editor(mode),
          neutral = editor(mode);
        for (const target of [fixed, neutral]) {
          for (const effect of effects)
            target.setSymbolRandomisation(effect, true);
          if (custom)
            target.addIcons(target.project, [
              { name: 'Arrow', data: iconData },
            ]);
        }
        fixed.setSymbolShadePreference('fixed', -0.32123456789);
        for (const at of [
          { x: 96, y: 96 },
          { x: 224, y: 224 },
          { x: 352, y: 352 },
        ]) {
          const shaded = stamp(fixed, mode, at),
            plain = stamp(neutral, mode, at);
          expect(shaded.map(({ shade: _shade, ...symbol }) => symbol)).toEqual(
            plain,
          );
          shaded.forEach((symbol) => expect(symbol.shade).toBe(-0.32123456789));
        }
        const isolated = editor(mode),
          repeated = editor(mode),
          interleaved = editor(mode);
        for (const target of [isolated, repeated, interleaved]) {
          for (const effect of effects)
            target.setSymbolRandomisation(effect, true);
          if (custom)
            target.addIcons(target.project, [
              { name: 'Arrow', data: iconData },
            ]);
          target.setSymbolShadePreference('fixed', 0.99);
          target.setSymbolShadePreference('darkest', -0.8);
          target.setSymbolShadePreference('lightest', -0.1);
          target.setRandomSymbolShade(true);
        }
        const sampled: number[] = [];
        for (const at of [
          { x: 96, y: 96 },
          { x: 224, y: 224 },
          { x: 352, y: 352 },
        ]) {
          const expected = stamp(isolated, mode, at);
          expect(stamp(repeated, mode, at)).toEqual(expected);
          stamp(interleaved, mode === 'single' ? 'scatter' : 'single', {
            x: at.x,
            y: 32,
          });
          expect(stamp(interleaved, mode, at)).toEqual(expected);
          expected.forEach((symbol) => {
            expect(symbol.shade).toBeGreaterThanOrEqual(-0.8);
            expect(symbol.shade).toBeLessThanOrEqual(-0.1);
            sampled.push(symbol.shade!);
          });
        }
        expect(new Set(sampled).size).toBeGreaterThan(1);
        const before = records(repeated);
        const added = stamp(repeated, mode, { x: 96, y: 352 });
        const after = records(repeated);
        expect(after).toHaveLength(before.length + added.length);
        repeated.undo();
        expect(records(repeated)).toEqual(before);
        repeated.setSymbolShadePreference('fixed', 0.5);
        repeated.setRandomSymbolShade(false);
        repeated.redo();
        expect(records(repeated)).toEqual(after);
      }
    }
    const sparse = editor('scatter'),
      dense = editor('scatter');
    for (const target of [sparse, dense]) {
      target.setScatterRadius(12);
      target.setScatterDensity(4);
      target.setSymbolShadePreference('darkest', -0.7);
      target.setSymbolShadePreference('lightest', 0.8);
      target.setRandomSymbolShade(true);
      expect(target.beginScatterStroke({ x: 64, y: 256 })).toBe(true);
    }
    const expectedSettings = { ...sparse.symbolShadePreferences() };
    dense.setSymbolShadePreference('darkest', 0.8);
    dense.setSymbolShadePreference('lightest', 0.8);
    dense.setRandomSymbolShade(false);
    for (const x of [128, 192, 256, 320, 384])
      dense.extendScatterStroke({ x, y: 256 });
    sparse.extendScatterStroke({ x: 384, y: 256 });
    const live = records(dense);
    sparse.endScatterStroke();
    dense.endScatterStroke();
    expect(records(dense)).toEqual(live);
    expect(records(dense)).toEqual(records(sparse));
    expect(new Set(live.map((symbol) => symbol.shade)).size).toBeGreaterThan(1);
    expect(sparse.symbolShadePreferences()).toEqual(expectedSettings);
    dense.undo();
    expect(dense.project.symbols).toEqual([]);
    dense.redo();
    expect(records(dense)).toEqual(live);
    const equal = editor();
    equal.setSymbolShadePreference('darkest', 0.25);
    equal.setSymbolShadePreference('lightest', 0.25);
    equal.setRandomSymbolShade(true);
    for (const mode of ['single', 'scatter'] as const)
      stamp(equal, mode, { x: mode === 'single' ? 128 : 256, y: 128 }).forEach(
        (symbol) => expect(symbol.shade).toBe(0.25),
      );
  });

  it('R3 selected shade commits once redraws locally and restores exact neutral transitions through history', async () => {
    store.addIcons(store.project, [{ name: 'Arrow', data: iconData }]);
    const asset = store.activeIconId()!;
    for (const custom of [false, true]) {
      const map = createMapProject({ width: 512, height: 512 });
      map.assets = store.project.assets?.map((value) => ({ ...value }));
      const selected: ShadedSymbol = {
        ...(custom
          ? { kind: 'custom' as const, asset }
          : { kind: 'conifer' as const }),
        x: 128,
        y: 128,
        scale: 1.37,
        rotation: 17,
        mirror: true,
        name: 'Keep',
      };
      map.symbols = [selected, { kind: 'tower', x: 384, y: 384, scale: 1 }];
      store.loadProject(map);
      store.selectTool('select-symbol');
      store.selectSymbolAt(selected);
      store.endSymbolDrag();
      await settle();
      expect(Number(control('Shade', 'range').value)).toBe(0);
      const preferences = { ...store.symbolShadePreferences() };
      let redraws = 0;
      const subscription = store.symbolsChanged.subscribe(() => redraws++);
      try {
        const baseline = records(store),
          revision = store.documentRevision();
        await edit('Shade', 'range', '0.37', 'input');
        expect(records(store)).toEqual(baseline);
        expect(store.documentRevision()).toBe(revision);
        expect(store.canUndo()).toBe(false);
        expect(store.documentDirty()).toBe(false);
        await edit('Shade', 'range', '-0.123456789012345');
        expect(records(store)).toEqual([
          { ...selected, shade: -0.123456789012345 },
          baseline[1],
        ]);
        expect(store.selectedSymbolIndex()).toBe(0);
        expect(Number(control('Shade', 'range').value)).toBeCloseTo(
          -0.123456789012345,
          12,
        );
        expect(redraws).toBeGreaterThan(0);
        expect(store.documentDirty()).toBe(true);
        const committedRevision = store.documentRevision();
        for (const value of [
          '-0.123456789012345',
          '',
          'NaN',
          'Infinity',
          '-1.01',
          '1.01',
        ]) {
          await edit('Shade', 'range', value);
          expect(Number(control('Shade', 'range').value)).toBeCloseTo(
            -0.123456789012345,
            12,
          );
        }
        expect(store.documentRevision()).toBe(committedRevision);
        store.undo();
        expect(records(store)).toEqual(baseline);
        expect(store.canUndo()).toBe(false);
        expect(store.selectedSymbolIndex()).toBe(-1);
        store.redo();
        expect((store.project.symbols[0] as ShadedSymbol).shade).toBe(
          -0.123456789012345,
        );
        store.selectSymbolAt(selected);
        store.endSymbolDrag();
        await settle();
        expect(Number(control('Shade', 'range').value)).toBeCloseTo(
          -0.123456789012345,
          12,
        );
        await edit('Shade', 'range', '0');
        expect((store.project.symbols[0] as ShadedSymbol).shade ?? 0).toBe(0);
        store.undo();
        store.selectSymbolAt(selected);
        store.endSymbolDrag();
        await settle();
        expect(Number(control('Shade', 'range').value)).toBeCloseTo(
          -0.123456789012345,
          12,
        );
        store.redo();
        store.selectSymbolAt(selected);
        store.endSymbolDrag();
        await settle();
        expect(Number(control('Shade', 'range').value)).toBe(0);
        expect(store.symbolShadePreferences()).toEqual(preferences);
        for (const guard of ['missing', 'hidden', 'locked'] as const) {
          store.selectSymbolAt(selected);
          store.endSymbolDrag();
          await settle();
          const stale = control('Shade', 'range');
          if (guard === 'hidden') store.setLayerVisible('symbols', false);
          else if (guard === 'locked') store.setLayerLocked('symbols', true);
          else store.selectSymbolAt({ x: 480, y: 480 });
          const guarded = records(store),
            guardedRevision = store.documentRevision();
          stale.value = '0.9';
          stale.dispatchEvent(new Event('change', { bubbles: true }));
          await settle();
          expect(records(store)).toEqual(guarded);
          expect(store.documentRevision()).toBe(guardedRevision);
          store.setLayerVisible('symbols', true);
          store.setLayerLocked('symbols', false);
        }
      } finally {
        subscription.unsubscribe();
      }
    }
  });
});
