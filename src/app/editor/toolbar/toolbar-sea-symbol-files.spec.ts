import { ComponentFixture, TestBed } from '@angular/core/testing';
import { createMapProject } from '../../map/map-project';
import { parseProjectFile, serializeProject } from '../../map/project-file';
import { MAX_SYMBOL_SCALE, MIN_SYMBOL_SCALE } from '../../map/symbols';
import { EditorStore, SYMBOL_PLACEMENT_SEED_SOURCE } from '../editor-store';
import { Toolbar } from './toolbar';
import { revealSymbolCategory } from './symbol-picker-test-helpers';

const sea = [
  ['ship', 'Ship'],
  ['sailing-ship', 'Sailing ship'],
  ['pirate-ship', 'Pirate ship'],
  ['big-fish', 'Big fish'],
  ['whirlpool', 'Whirlpool'],
  ['iso-ship', '3D ship'],
  ['iso-sailing-ship', '3D sailing ship'],
];

const ships = sea.filter(([kind]) => kind.includes('ship'));

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
}

describe('S3 Sea palette and project files', () => {
  let fixture: ComponentFixture<Toolbar>;
  let store: EditorStore;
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
    root = fixture.nativeElement;
    document.body.appendChild(root);
    store = TestBed.inject(EditorStore);
    store.loadProject(createMapProject({ width: 512, height: 512 }));
    store.selectTool('place-symbol');
    await settle(fixture);
  });

  afterEach(() => {
    fixture.destroy();
    root.remove();
    vi.restoreAllMocks();
  });

  function button(label: string): HTMLButtonElement {
    revealSymbolCategory(fixture, label);
    const palette = root.querySelector(
      '[role="group"][aria-label="Symbol palette"]',
    );
    expect(palette, 'Symbol palette exists').not.toBeNull();
    const control = Array.from(
      palette!.querySelectorAll<HTMLButtonElement>('button'),
    ).find(
      (entry) =>
        (entry.getAttribute('aria-label') ?? entry.textContent?.trim()) ===
        label,
    );
    expect(control, `button ${label}`).toBeDefined();
    if (!control) throw new Error(`Missing button ${label}`);
    return control;
  }

  async function click(label: string): Promise<void> {
    button(label).click();
    await settle(fixture);
  }

  async function open(file: unknown): Promise<void> {
    const blob = new Blob([JSON.stringify(file)], { type: 'application/json' });
    Object.defineProperty(blob, 'text', {
      value: async () => JSON.stringify(file),
    });
    await fixture.componentInstance.openFile(blob);
    await settle(fixture);
  }

  it('S3 Sea previews support pointer and keyboard selection and exact all-off Single placement', async () => {
    store.setSymbolScale(1.75);
    for (const effect of ['size', 'rotation', 'mirror', 'variant'] as const)
      store.setSymbolRandomisation(effect, false);
    await click('Ships');
    const radios = Array.from(
      root.querySelectorAll<HTMLButtonElement>('[role="radio"]'),
    );
    expect(radios.map((radio) => radio.getAttribute('aria-label'))).toEqual(
      ships.map(([, label]) => label),
    );
    const drawings: string[] = [];
    for (const [index, [kind, label]] of ships.entries()) {
      const radio = button(label);
      const preview = radio.querySelector('svg');
      expect(preview, `${kind} preview`).not.toBeNull();
      expect(preview!.getAttribute('viewBox')).toBe('0 0 64 64');
      const paths = Array.from(preview!.querySelectorAll('path'));
      expect(paths.length, `${kind} visible paths`).toBeGreaterThan(0);
      expect(
        paths.some((path) => (path.getAttribute('d') ?? '').startsWith('M')),
      ).toBe(true);
      drawings.push(paths.map((path) => path.getAttribute('d')).join('|'));
      await click(label);
      expect(store.activeSymbolKind()).toBe(kind);
      expect(radio.getAttribute('aria-checked')).toBe('true');
      expect(store.project.symbols).toHaveLength(index);
      const point = { x: 80 + index * 70, y: 120 + index * 30 };
      store.placeSymbol(point);
      expect(store.project.symbols).toHaveLength(index + 1);
      expect(store.project.symbols.at(-1)).toEqual({
        kind,
        ...point,
        scale: 1.75,
      });
    }
    expect(new Set(drawings).size).toBe(ships.length);
    const before = serializeProject(store.project);
    button('Ship').focus();
    for (const label of ['Sailing ship', 'Pirate ship', '3D ship', '3D sailing ship', 'Ship']) {
      document.activeElement!.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'ArrowRight',
          bubbles: true,
          cancelable: true,
        }),
      );
      await settle(fixture);
      expect(document.activeElement).toBe(button(label));
      expect(button(label).getAttribute('aria-checked')).toBe('true');
    }
    expect(serializeProject(store.project)).toBe(before);
  });

  it('S3 browsing Trees preserves the active Sea pool in Single and Scatter and variant opt-out preserves kind', async () => {
    const reached = new Set<string>();
    for (const mode of ['single', 'scatter'] as const) {
      store.setSymbolPlacementMode(mode);
      store.setSymbolScale(MIN_SYMBOL_SCALE);
      store.setScatterRadius(4);
      store.setScatterDensity(1);
      store.setScatterOnlyOnLand(false);
      store.selectSymbolKind('ship');
      store.setSymbolRandomisation('variant', true);
      if (fixture.componentInstance.symbolPicker()?.openSymbolCategory() !== null)
        await click('Back to categories');
      const before = serializeProject(store.project);
      await click('Trees');
      const treePalette = root.querySelector(
        '[role="radiogroup"][aria-label="Trees"]',
      );
      expect(treePalette, 'Trees is visibly open').not.toBeNull();
      expect(treePalette!.textContent).toContain('Conifer tree');
      expect(store.activeSymbolKind()).toBe('ship');
      expect(serializeProject(store.project)).toBe(before);
      const kinds = new Set<string>();
      for (let index = 0; index < 48; index++) {
        const point = {
          x: 32 + (index % 8) * 60,
          y: 32 + Math.floor(index / 8) * 80,
        };
        const start = store.project.symbols.length;
        if (mode === 'single') store.placeSymbol(point);
        else {
          expect(store.beginScatterStroke(point)).toBe(true);
          store.endScatterStroke();
        }
        const added = store.project.symbols.slice(start);
        expect(added).toHaveLength(1);
        expect(sea.map(([kind]) => kind)).toContain(added[0].kind);
        kinds.add(added[0].kind);
        reached.add(added[0].kind);
        store.undo();
      }
      expect([...kinds].sort()).toEqual(sea.map(([kind]) => kind).sort());
      store.setSymbolRandomisation('variant', false);
      await click('Back to categories');
      await click('Ships');
      for (const [kind, label] of ships.slice(1)) {
        await click(label);
        if (mode === 'single') store.placeSymbol({ x: 256, y: 256 });
        else {
          expect(store.beginScatterStroke({ x: 256, y: 256 })).toBe(true);
          store.endScatterStroke();
        }
        expect(store.project.symbols.at(-1)?.kind).toBe(kind);
        store.undo();
      }
    }
    expect([...reached].sort()).toEqual(sea.map(([kind]) => kind).sort());
  });

  it('S3 Open and Save preserve Sea records and legacy versions without adding a format or fields', async () => {
    const baseline = JSON.parse(serializeProject(store.project));
    const legacy = [
      { kind: 'village', x: 170.5, y: 190.25, scale: MIN_SYMBOL_SCALE },
      { kind: 'ship', x: 30, y: 40, scale: MAX_SYMBOL_SCALE },
    ];
    for (const version of [1, 2, 3, 4]) {
      const file = { ...baseline, version, symbols: legacy };
      if (version < 3) delete file.regions;
      const parsed = parseProjectFile(JSON.stringify(file));
      expect(parsed.ok, parsed.ok ? '' : parsed.error).toBe(true);
      if (!parsed.ok) throw new Error(parsed.error);
      expect(parsed.project.symbols).toEqual(legacy);
    }
    const records = [
      {
        kind: 'whirlpool',
        x: 200.25,
        y: 190.5,
        scale: MIN_SYMBOL_SCALE,
        rotation: -32.5,
        mirror: true,
        name: 'Deep',
        description: 'First line\nSecond line',
      },
      legacy[0],
      { kind: 'sailing-ship', x: 0, y: 512, scale: MAX_SYMBOL_SCALE },
      {
        kind: 'big-fish',
        x: 300,
        y: 70,
        scale: 1.35,
        rotation: 0,
        mirror: false,
      },
      legacy[1],
    ];
    for (const variant of ['ordinary', 'detail', 'linear'] as const) {
      const file = { ...baseline, symbols: records };
      if (variant === 'detail') {
        file.version = 4;
        file.settings = {
          ...file.settings,
          detailOf: {
            parentTitle: 'Ocean',
            x: 12,
            y: 34,
            width: 256,
            height: 256,
            scale: 2,
          },
          detailSeed: 12345,
        };
      }
      if (variant === 'linear') {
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
      await open(file);
      expect(store.project.symbols).toEqual(records);
      expect(root.querySelector('[role="alert"]')).toBeNull();
      const saved = JSON.parse(serializeProject(store.project));
      expect(saved.version).toBe(variant === 'ordinary' ? 3 : 4);
      expect(Object.keys(saved).sort()).toEqual(Object.keys(baseline).sort());
      expect(saved.symbols).toEqual(records);
      const reopened = parseProjectFile(JSON.stringify(saved));
      expect(reopened.ok, reopened.ok ? '' : reopened.error).toBe(true);
      if (!reopened.ok) throw new Error(reopened.error);
      expect(reopened.project.symbols).toEqual(records);
      expect(serializeProject(reopened.project)).toBe(
        serializeProject(store.project),
      );
    }
  });

  it('S3 invalid Open reports the offending Sea field or unknown kind without replacing the current map', async () => {
    store.placeSymbol({ x: 80, y: 90 });
    const current = store.project;
    const before = serializeProject(current);
    const invalid: [Record<string, unknown>, string][] = [
      [{ kind: 'unregistered-s3-kind' }, '.kind'],
      [{ scale: MIN_SYMBOL_SCALE / 2 }, '.scale'],
      [{ scale: MAX_SYMBOL_SCALE + MIN_SYMBOL_SCALE }, '.scale'],
      [{ mirror: 'true' }, '.mirror'],
      [{ unexpected: true }, 'unexpected'],
    ];
    for (const [kind] of ships.slice(1)) {
      for (const [patch, diagnostic] of invalid) {
        const file = JSON.parse(before);
        file.symbols = [
          { kind: 'ship', x: 10, y: 20, scale: 1 },
          { kind, x: 30, y: 40, scale: 1, ...patch },
        ];
        await open(file);
        const alert = root.querySelector('[role="alert"]');
        expect(alert, `${kind}: ${JSON.stringify(patch)}`).not.toBeNull();
        expect(alert!.textContent).toContain('Could not open file');
        expect(alert!.textContent).toContain('symbols[1]');
        expect(alert!.textContent).toContain(diagnostic);
        expect(store.project).toBe(current);
        expect(serializeProject(store.project)).toBe(before);
      }
    }
  });
});
