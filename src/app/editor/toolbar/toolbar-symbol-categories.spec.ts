import { ComponentFixture, TestBed } from '@angular/core/testing';
import { iconDataUrl } from '../../map/assets';
import { createMapProject } from '../../map/map-project';
import { parseProjectFile, serializeProject } from '../../map/project-file';
import {
  customSymbolBox,
  drawSymbols,
  type SymbolIcon,
} from '../../map/symbol-render';
import { EditorStore } from '../editor-store';
import { FileDownload } from '../file-download';
import { IconDecoder } from '../icon-decoder';
import type { IconFile } from '../icon-import';
import type { IconSource } from '../icon-images';
import { PngEncoder } from '../png-export';
import { SvgEncoder } from '../svg-encoder';
import { ALL_TOOLS } from '../tools';
import { Toolbar } from './toolbar';
import { revealSymbolCategory, rootSymbolCategoryNames, SYMBOL_LIBRARY_ROOT_LABELS } from './symbol-picker-test-helpers';

const labels = SYMBOL_LIBRARY_ROOT_LABELS;
const ready: SymbolIcon = {
  image: document.createElement('img'),
  width: 8,
  height: 8,
};
const svgBytes = new TextEncoder().encode(
  '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><path d="M0 0L8 8"/></svg>',
);
const iconData = iconDataUrl('svg', svgBytes);
const goodFile = (name: string): IconFile => ({
  name,
  type: 'image/svg+xml',
  size: svgBytes.length,
  arrayBuffer: async () => svgBytes.buffer.slice(0),
});
const badFile: IconFile = {
  name: 'rejected.txt',
  type: 'text/plain',
  size: 1,
  arrayBuffer: async () => new ArrayBuffer(1),
};

async function settle(fixture: ComponentFixture<unknown>): Promise<void> {
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
}

describe('S1 category-first symbol palette public contracts', () => {
  let fixture: ComponentFixture<Toolbar>;
  let store: EditorStore;
  let root: HTMLElement;
  let decode: ReturnType<typeof vi.fn>;
  let download: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    decode = vi.fn().mockResolvedValue(ready);
    download = vi.fn();
    await TestBed.configureTestingModule({
      imports: [Toolbar],
      providers: [
        EditorStore,
        { provide: IconDecoder, useValue: { decode } },
        { provide: FileDownload, useValue: { download } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(Toolbar);
    root = fixture.nativeElement as HTMLElement;
    document.body.appendChild(root);
    store = TestBed.inject(EditorStore);
    store.loadProject(createMapProject({ width: 128, height: 128 }));
    store.selectTool('place-symbol');
    await settle(fixture);
  });

  afterEach(() => {
    fixture.destroy();
    root.remove();
    vi.restoreAllMocks();
  });

  function panel(): HTMLElement {
    const found = root.querySelector<HTMLElement>('[aria-label="Properties"]');
    expect(found, 'Properties panel exists').not.toBeNull();
    return found!;
  }
  function palette(): HTMLElement {
    const found = panel().querySelector<HTMLElement>(
      '[role="group"][aria-label="Symbol palette"]',
    );
    expect(found, 'named category-first Symbol palette').not.toBeNull();
    return found!;
  }
  const name = (element: Element): string =>
    element.getAttribute('aria-label') ?? element.textContent?.trim() ?? '';
  function button(
    label: string | RegExp,
    scope: ParentNode = panel(),
  ): HTMLButtonElement {
    revealSymbolCategory(fixture, label);
    const found = Array.from(
      scope.querySelectorAll<HTMLButtonElement>('button'),
    ).filter((element) =>
      typeof label === 'string'
        ? name(element) === label
        : label.test(name(element)),
    );
    expect(found.length, `named button ${String(label)}`).toBe(1);
    return found[0];
  }
  const radios = (): HTMLButtonElement[] =>
    Array.from(palette().querySelectorAll('[role="radio"]'));
  const checked = (): string[] =>
    radios()
      .filter((element) => element.getAttribute('aria-checked') === 'true')
      .map(name);
  const categoryNames = () => rootSymbolCategoryNames(palette());
  async function click(label: string | RegExp): Promise<void> {
    button(label).click();
    await settle(fixture);
  }
  async function back(): Promise<void> {
    await click(/back|categories/i);
  }
  async function choose(category: string, variant: string): Promise<void> {
    await click(category);
    await click(variant);
  }
  async function tool(
    id: Parameters<EditorStore['selectTool']>[0],
  ): Promise<void> {
    store.selectTool(id);
    await settle(fixture);
  }
  async function seedIcons(...names: string[]): Promise<void> {
    store.addIcons(
      store.project,
      names.map((name) => ({ name, data: iconData })),
    );
    await settle(fixture);
  }
  function state() {
    return {
      file: serializeProject(store.project),
      kind: store.activeSymbolKind(),
      icon: store.activeIconId(),
      scale: store.symbolScale(),
      revision: store.documentRevision(),
      dirty: store.documentDirty(),
      undo: store.canUndo(),
      redo: store.canRedo(),
    };
  }
  async function pick(files: IconFile[] | null): Promise<void> {
    const input = panel().querySelector<HTMLInputElement>('input[type="file"]');
    expect(input, 'Import icons file input').not.toBeNull();
    Object.defineProperty(input!, 'files', {
      value: files,
      configurable: true,
    });
    await fixture.componentInstance.onIconsChosen({
      target: input,
    } as unknown as Event);
    await settle(fixture);
  }

  it('S1 shows ordered categories only for Place symbol and Custom only for current icons', async () => {
    expect(categoryNames()).toEqual(labels);
    expect(radios()).toEqual([]);
    button(/import icons/i);
    await seedIcons('Dragon');
    expect(categoryNames()).toEqual([...labels, 'Custom']);
    await click('Custom');
    expect(radios().map(name)).toEqual(['Dragon']);
    for (const other of ALL_TOOLS.filter(
      (entry) => entry.id !== 'place-symbol',
    )) {
      await tool(other.id);
      expect(panel()).toBeTruthy();
      expect(
        panel().querySelector('[aria-label="Symbol palette"]'),
        other.id,
      ).toBeNull();
      // The Resource and Crest tools have their own pickers (resource-properties, crest-properties).
      if (other.id !== 'resource' && other.id !== 'crest') expect(panel().querySelector('[role="radio"]'), other.id).toBeNull();
    }
    await tool('place-symbol');
    expect(categoryNames()).toEqual([...labels, 'Custom']);
    expect(radios()).toEqual([]);
  });

  it('searches built-in and custom symbols and keeps the open branch on clear', async () => {
    await seedIcons('Éowyn’s Blue Ship');
    await click('Trees');
    const before = state();
    const search = palette().querySelector<HTMLInputElement>('input[type="search"]')!;
    const query = async (value: string) => {
      search.value = value;
      search.dispatchEvent(new Event('input', { bubbles: true }));
      await settle(fixture);
    };

    await query('SHiP 3d');
    expect(radios().map(name)).toEqual(['3D ship', '3D sailing ship']);
    expect(state()).toEqual(before);
    search.focus();
    search.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(radios()[0]);
    await click('3D ship');
    expect(store.activeSymbolKind()).toBe('iso-ship');

    await query('eowyn blue');
    expect(radios().map(name)).toEqual(['Éowyn’s Blue Ship']);
    await click('Éowyn’s Blue Ship');
    expect(store.activeIconId()).toBe(store.icons()[0].id);

    await query('sea serpent');
    expect(radios().map(name)).toEqual(['Sea serpent']);
    await query('ice dragon');
    expect(radios().map(name)).toEqual(['Dragon']);
    await query('no matching symbol');
    expect(radios()).toEqual([]);
    expect(palette().querySelector('[role="status"]')?.textContent).toBe('No symbols found.');
    await click('Clear symbol search');
    expect(document.activeElement).toBe(search);
    expect(palette().querySelector('[role="radiogroup"]')?.getAttribute('aria-label')).toBe('Trees');
  });

  it('S1 category browsing preserves saved checkpoint placement preferences and both history stacks', async () => {
    await seedIcons('Dragon');
    store.selectSymbolKind('tower');
    store.setSymbolScale(2.5);
    store.placeSymbol({ x: 30, y: 40 });
    store.placeSymbol({ x: 60, y: 70 });
    store.undo();
    store.selectIcon(store.icons()[0].id);
    store.markDocumentSaved(store.documentRevision());
    await settle(fixture);
    const before = state();
    expect(before.undo && before.redo).toBe(true);
    expect(before.dirty).toBe(false);
    await click('Trees');
    expect(radios().map(name)).toEqual(['Conifer tree', 'Deciduous tree', 'Conifer group', 'Deciduous group', 'Dead tree', 'Jungle tree', 'Palm tree', 'Bush', 'Desert bush', 'Fruit tree', 'Orchard', 'Flat conifer', 'Flat conifer group', 'Flat deciduous tree', 'Flat deciduous group', '3D deciduous tree', '3D deciduous trees', '3D conifer', '3D conifers']);
    expect(checked()).toEqual([]);
    await back();
    await click('Mountains');
    await tool('pan');
    await tool('place-symbol');
    expect(categoryNames()).toEqual([...labels, 'Custom']);
    expect(radios()).toEqual([]);
    expect(state()).toEqual(before);
    store.redo();
    expect(
      store.project.symbols.map((symbol) => [
        symbol.kind,
        symbol.x,
        symbol.y,
        symbol.scale,
      ]),
    ).toEqual([
      ['tower', 30, 40, 2.5],
      ['tower', 60, 70, 2.5],
    ]);
    store.undo();
    store.undo();
    expect(store.project.symbols).toEqual([]);
  });

  it('S1 built-in and Custom swatches reflect the active choice without creating edits', async () => {
    await seedIcons('Dragon', 'Oak');
    store.selectSymbolKind('tower');
    store.markDocumentSaved(store.documentRevision());
    const before = state();
    await choose('Custom', 'Oak');
    expect(checked()).toEqual(['Oak']);
    expect(store.activeIconId()).toBe(store.icons()[1].id);
    expect(store.activeSymbolKind()).toBe('tower');
    expect(store.statusText()).toContain('Oak');
    await back();
    await choose('Settlements', 'Port');
    expect(checked()).toEqual(['Port']);
    expect(store.activeIconId()).toBeNull();
    expect(store.activeSymbolKind()).toBe('port');
    expect(store.statusText()).toContain('Port');
    expect(state()).toEqual({ ...before, kind: 'port', icon: null });
  });

  it('S1 category focus and radio arrow wrap change selection only on variant activation', async () => {
    const launcher = button('Trees');
    launcher.focus();
    launcher.click();
    await settle(fixture);
    expect(document.activeElement).toBe(button(/back|categories/i));
    expect(store.activeSymbolKind()).toBe('mountain');
    expect(checked()).toEqual([]);
    expect(radios().filter((radio) => radio.tabIndex === 0)).toEqual([
      radios()[0],
    ]);
    radios()[0].focus();
    radios()[0].dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'ArrowLeft',
        bubbles: true,
        cancelable: true,
      }),
    );
    await settle(fixture);
    expect(document.activeElement).toBe(radios().at(-1));
    expect(checked()).toEqual(['3D conifers']);
    expect(store.activeSymbolKind()).toBe('iso-conifer-group');
    radios().at(-1)!.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'ArrowRight',
        bubbles: true,
        cancelable: true,
      }),
    );
    await settle(fixture);
    expect(document.activeElement).toBe(radios()[0]);
    expect(checked()).toEqual(['Conifer tree']);
    expect(radios().filter((radio) => radio.tabIndex === 0)).toEqual([
      radios()[0],
    ]);
    for (const [key, index, label] of [
      ['ArrowUp', radios().length - 1, '3D conifers'],
      ['ArrowDown', 0, 'Conifer tree'],
    ] as const) {
      document.activeElement!.dispatchEvent(
        new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
      );
      await settle(fixture);
      expect(document.activeElement).toBe(radios()[index]);
      expect(checked()).toEqual([label]);
    }
    button(/back|categories/i).focus();
    await back();
    expect(document.activeElement).toBe(button('Trees'));
    expect(store.project.symbols).toEqual([]);
    expect(store.canUndo()).toBe(false);
  });

  it('S1 successful and mixed picker imports reveal Custom in project order with first-added selection', async () => {
    await seedIcons('Existing');
    await click('Mountains');
    await pick([goodFile('Dragon.svg'), badFile, goodFile('Oak.svg')]);
    expect(radios().map(name)).toEqual(['Existing', 'Dragon', 'Oak']);
    expect(checked()).toEqual(['Dragon']);
    expect(store.icons().map((icon) => icon.name)).toEqual([
      'Existing',
      'Dragon',
      'Oak',
    ]);
    radios().forEach((radio) =>
      expect(radio.querySelector('img')?.getAttribute('src')).toBe(iconData),
    );
    expect(root.querySelector('[role="alert"]')?.textContent).toContain(
      'rejected.txt',
    );
    button(/import icons/i);
    await pick([goodFile('Ship.svg')]);
    expect(radios().map(name)).toEqual(['Existing', 'Dragon', 'Oak', 'Ship']);
    expect(checked()).toEqual(['Ship']);
    expect(root.querySelector('[role="alert"]')).toBeNull();
    expect(store.project.symbols).toEqual([]);
    expect(store.canUndo()).toBe(false);
  });

  it('S1 cancelling and all-rejected picks preserve the open category and placement selection', async () => {
    await choose('Trees', 'Deciduous tree');
    store.setSymbolScale(1.75);
    const before = state();
    for (const files of [null, [], [badFile]]) {
      await pick(files);
      expect(radios().map(name)).toEqual(['Conifer tree', 'Deciduous tree', 'Conifer group', 'Deciduous group', 'Dead tree', 'Jungle tree', 'Palm tree', 'Bush', 'Desert bush', 'Fruit tree', 'Orchard', 'Flat conifer', 'Flat conifer group', 'Flat deciduous tree', 'Flat deciduous group', '3D deciduous tree', '3D deciduous trees', '3D conifer', '3D conifers']);
      expect(checked()).toEqual(['Deciduous tree']);
      expect(state()).toEqual(before);
    }
    expect(root.querySelector('[role="alert"]')?.textContent).toContain(
      'rejected.txt',
    );
    expect(store.icons()).toEqual([]);
  });

  it('S1 import completion under another tool never switches tools and next entry starts at categories', async () => {
    let release!: (icon: SymbolIcon) => void;
    let entered!: () => void;
    const started = new Promise<void>((resolve) => {
      entered = resolve;
    });
    decode.mockImplementationOnce(() => {
      entered();
      return new Promise<SymbolIcon>((resolve) => {
        release = resolve;
      });
    });
    await click('Trees');
    const pending = pick([goodFile('Late.svg')]);
    await started;
    await tool('pan');
    release(ready);
    await pending;
    expect(store.activeToolId()).toBe('pan');
    expect(store.icons().map((icon) => icon.name)).toEqual(['Late']);
    expect(panel().querySelector('[aria-label="Symbol palette"]')).toBeNull();
    await tool('place-symbol');
    expect(categoryNames()).toEqual([...labels, 'Custom']);
    expect(radios()).toEqual([]);
  });

  it('S1 stale picker completion leaves the replacement palette selection and assets untouched', async () => {
    let release!: (icon: SymbolIcon) => void;
    let entered!: () => void;
    const started = new Promise<void>((resolve) => {
      entered = resolve;
    });
    decode.mockImplementationOnce(() => {
      entered();
      return new Promise<SymbolIcon>((resolve) => {
        release = resolve;
      });
    });
    const pending = pick([goodFile('Old.svg')]);
    await started;
    try {
      store.newProject({ width: 128, height: 128 });
      await settle(fixture);
      await click('Ships');
      const before = state();
      release(ready);
      await pending;
      expect(radios().map(name)).toEqual(['Ship', 'Sailing ship', 'Pirate ship', '3D ship', '3D sailing ship']);
      expect(state()).toEqual(before);
      expect(store.icons()).toEqual([]);
    } finally {
      release(ready);
      await pending;
    }
  });

  it('S1 unused icon removal preserves history and remembered kind with reachable focus and ordered survivors', async () => {
    await seedIcons('Dragon', 'Oak');
    store.selectSymbolKind('tower');
    store.placeSymbol({ x: 20, y: 30 });
    store.placeSymbol({ x: 50, y: 60 });
    store.undo();
    await choose('Custom', 'Dragon');
    const remove = button('Remove icon');
    expect(remove.disabled).toBe(false);
    remove.focus();
    await click('Remove icon');
    expect(radios().map(name)).toEqual(['Oak']);
    expect(checked()).toEqual([]);
    expect(store.activeIconId()).toBeNull();
    expect(store.activeSymbolKind()).toBe('tower');
    expect(store.statusText()).toContain('Tower');
    expect(document.activeElement).toBe(button(/back|categories/i));
    await click('Oak');
    button('Remove icon').focus();
    await click('Remove icon');
    expect(categoryNames()).toEqual(labels);
    expect(radios()).toEqual([]);
    expect(document.activeElement).toBe(button(/import icons/i));
    expect(store.canUndo() && store.canRedo()).toBe(true);
    store.redo();
    expect(store.project.symbols.map((symbol) => symbol.kind)).toEqual([
      'tower',
      'tower',
    ]);
    store.undo();
    store.undo();
    expect(store.project.symbols).toEqual([]);
  });

  it('S1 New and successful file Open reset navigation and custom choice but retain built-in and scale', async () => {
    await seedIcons('Old');
    store.selectSymbolKind('bridge');
    store.setSymbolScale(2.25);
    store.selectIcon(store.icons()[0].id);
    await click('Custom');
    store.newProject({ width: 128, height: 128 });
    await settle(fixture);
    expect(categoryNames()).toEqual(labels);
    expect(radios()).toEqual([]);
    expect(store.activeIconId()).toBeNull();
    expect(store.activeSymbolKind()).toBe('bridge');
    expect(store.symbolScale()).toBe(2.25);
    await click('Trees');
    const replacement = createMapProject({ width: 128, height: 128 });
    replacement.assets = [
      { id: 'opened-icon', name: 'Opened', data: iconData },
    ];
    const file = new Blob(['placeholder']);
    Object.defineProperty(file, 'text', {
      value: async () => serializeProject(replacement),
    });
    await fixture.componentInstance.openFile(file);
    await settle(fixture);
    expect(store.icons().map((icon) => icon.name)).toEqual(['Opened']);
    expect(categoryNames()).toEqual([...labels, 'Custom']);
    expect(radios()).toEqual([]);
    expect(store.activeIconId()).toBeNull();
    expect(store.activeSymbolKind()).toBe('bridge');
    expect(store.symbolScale()).toBe(2.25);
    await click('Custom');
    expect(radios().map(name)).toEqual(['Opened']);
    expect(checked()).toEqual([]);
  });

  it('S1 grouped swatches place unchanged built-in and custom records at requested scale as single undo steps', async () => {
    await seedIcons('Dragon');
    await choose('Landmarks', 'Bridge');
    const scale = panel().querySelector<HTMLInputElement>(
      'input[aria-label="Symbol scale value"]',
    )!;
    scale.value = '2.5';
    scale.dispatchEvent(new Event('change', { bubbles: true }));
    await settle(fixture);
    store.placeSymbol({ x: 40, y: 70 });
    expect(store.project.symbols).toEqual([
      { kind: 'bridge', x: 40, y: 70, scale: 2.5 },
    ]);
    store.undo();
    expect(store.project.symbols).toEqual([]);
    store.redo();
    await back();
    await choose('Custom', 'Dragon');
    store.placeSymbol({ x: 44, y: 50 });
    expect(store.project.symbols[1]).toEqual({
      kind: 'custom',
      asset: store.icons()[0].id,
      x: 44,
      y: 50,
      scale: 2.5,
    });
    store.undo();
    expect(store.project.symbols).toEqual([
      { kind: 'bridge', x: 40, y: 70, scale: 2.5 },
    ]);
    store.redo();
    const before = state();
    store.setLayerLocked('symbols', true);
    store.placeSymbol({ x: 60, y: 60 });
    store.setLayerLocked('symbols', false);
    store.placeSymbol({ x: -1, y: 40 });
    expect(store.project.symbols).toHaveLength(2);
    expect(serializeProject(store.project)).toBe(before.file);
  });

  it('S1 legacy mixed files Save and Open preserve records and reject invalid symbol representations', async () => {
    const legacy = createMapProject({ width: 128, height: 128 });
    legacy.assets = [{ id: 'dragon', name: 'Dragon', data: iconData }];
    legacy.symbols = [
      {
        kind: 'mountain-range',
        x: 40,
        y: 60,
        scale: 0.75,
        name: 'Peaks',
        description: 'Old notes',
      },
      {
        kind: 'custom',
        asset: 'dragon',
        x: 70,
        y: 80,
        scale: 2.25,
        name: 'Lair',
        description: 'Icon notes',
      },
    ];
    const original = serializeProject(legacy);
    const parsed = parseProjectFile(original);
    if (!parsed.ok) throw new Error(parsed.error);
    store.loadProject(parsed.project);
    await settle(fixture);
    await click('Mountains');
    fixture.componentInstance.save();
    const blob = download.mock.calls[0][0] as Blob;
    const saved = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsText(blob);
    });
    expect(JSON.parse(saved)).toEqual(JSON.parse(original));
    const reopened = parseProjectFile(saved);
    if (!reopened.ok) throw new Error(reopened.error);
    expect(reopened.project.symbols).toEqual(legacy.symbols);
    expect(reopened.project.assets).toEqual(legacy.assets);
    const file = new Blob([saved]);
    Object.defineProperty(file, 'text', { value: async () => saved });
    await fixture.componentInstance.openFile(file);
    await settle(fixture);
    expect(store.project.symbols).toEqual(legacy.symbols);
    expect(store.project.assets).toEqual(legacy.assets);
    for (const patch of [{ kind: 'not-a-kind' }, { category: 'mountains' }]) {
      const invalid = JSON.parse(original);
      Object.assign(invalid.symbols[0], patch);
      expect(parseProjectFile(JSON.stringify(invalid)).ok).toBe(false);
    }
    const invalid = JSON.parse(original);
    invalid.symbols[1].asset = 'missing';
    expect(parseProjectFile(JSON.stringify(invalid)).ok).toBe(false);
  });

  it('S1 grouped overlap preserves drawing contracts and browsing leaves PNG and SVG content unchanged', async () => {
    await seedIcons('Dragon');
    await choose('Landmarks', 'Bridge');
    store.setSymbolScale(2);
    store.placeSymbol({ x: 64, y: 80 });
    await back();
    await choose('Custom', 'Dragon');
    store.setSymbolScale(1.5);
    store.placeSymbol({ x: 64, y: 60 });
    const source: IconSource = { load: async () => ready };
    type DrawOp = readonly unknown[];
    const recordings = new Map<HTMLCanvasElement, DrawOp[]>();
    let output: HTMLCanvasElement | undefined;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      function (this: HTMLCanvasElement) {
        const log: DrawOp[] = [];
        recordings.set(this, log);
        return new Proxy(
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
              return (...args: unknown[]) => {
                log.push([String(key), ...args]);
              };
            },
            set: (_target, key, value) => {
              log.push([`set:${String(key)}`, value]);
              return true;
            },
          },
        ) as CanvasRenderingContext2D;
      } as unknown as HTMLCanvasElement['getContext'],
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(
      function (this: HTMLCanvasElement, callback) {
        output = this;
        callback(new Blob(['recorded PNG'], { type: 'image/png' }));
      },
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(
      'data:image/png;base64,AAAA',
    );
    const drawingCanvas = document.createElement('canvas');
    const context = drawingCanvas.getContext('2d')!;
    drawSymbols(context, store.project.symbols, undefined, () => ready);
    const drawing = recordings.get(drawingCanvas)!;
    const builtInBox = customSymbolBox(store.project.symbols[0], ready);
    const iconBox = customSymbolBox(store.project.symbols[1], ready);
    expect(drawing.filter((op) => op[0] === 'translate')).toEqual([
      ['translate', builtInBox.x, builtInBox.y],
    ]);
    expect(drawing.filter((op) => op[0] === 'scale')).toEqual([
      ['scale', 2, 2],
    ]);
    expect(drawing.filter((op) => op[0] === 'drawImage')).toEqual([
      [
        'drawImage',
        ready.image,
        iconBox.x,
        iconBox.y,
        iconBox.width,
        iconBox.height,
      ],
    ]);
    const png = TestBed.inject(PngEncoder);
    const svg = TestBed.inject(SvgEncoder);
    async function exported() {
      await png.encode(store.project, source);
      expect(output, 'PNG output was encoded').toBeDefined();
      const pngOps = recordings.get(output!)!;
      expect(pngOps.length).toBeGreaterThan(0);
      const blob = await svg.encode(store.project, source);
      const svgText = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error);
        reader.readAsText(blob);
      });
      return { pngOps, svgText };
    }
    const before = await exported();
    const imageAt = before.pngOps.findIndex(
      (op) => op[0] === 'drawImage' && op[1] === ready.image,
    );
    expect(imageAt).toBeGreaterThanOrEqual(0);
    const imageOffset = drawing.findIndex(
      (op) => op[0] === 'drawImage' && op[1] === ready.image,
    );
    expect(
      before.pngOps.slice(
        imageAt - imageOffset,
        imageAt - imageOffset + drawing.length,
      ),
    ).toEqual(drawing);
    const lowerAt = before.pngOps.findIndex(
      (op, index) =>
        index > imageAt &&
        op[0] === 'translate' &&
        op[1] === builtInBox.x &&
        op[2] === builtInBox.y,
    );
    expect(lowerAt).toBeGreaterThan(imageAt);
    const exportedDocument = new DOMParser().parseFromString(
      before.svgText,
      'image/svg+xml',
    );
    expect(exportedDocument.querySelector('parsererror')).toBeNull();
    const visible = Array.from(
      exportedDocument.querySelectorAll('image,use,path'),
    ).filter((el) => !el.closest('defs'));
    const iconAt = visible.findIndex(
      (el) => el.localName === 'image' || el.localName === 'use',
    );
    expect(iconAt).toBeGreaterThanOrEqual(0);
    expect(
      visible.slice(iconAt + 1).some((el) => el.localName === 'path'),
    ).toBe(true);
    const beforeState = state();
    await back();
    await click('Mountains');
    await back();
    await click('Ships');
    expect(state()).toEqual(beforeState);
    const after = await exported();
    expect(after.pngOps).toEqual(before.pngOps);
    expect(after.svgText).toBe(before.svgText);
  });
});
